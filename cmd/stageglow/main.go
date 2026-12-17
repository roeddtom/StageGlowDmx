package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"syscall"
	"time"

	"stageglowdmx/internal/audio"
	"stageglowdmx/internal/config"
	"stageglowdmx/internal/engine"
	"stageglowdmx/internal/output"
	"stageglowdmx/internal/server"
	"stageglowdmx/internal/version"
)

func main() {
	if err := run(); err != nil {
		log.Print(err)
		os.Exit(1)
	}
}

func run() error {
	listen := flag.String("listen", ":8080", "HTTP listen address")
	httpListen := flag.String("http-listen", "", "optional additional HTTP address when TLS is enabled (trusted LAN only)")
	data := flag.String("data", "./data", "configuration directory")
	tlsCert := flag.String("tls-cert", "", "optional HTTPS certificate PEM file (requires tls-key)")
	tlsKey := flag.String("tls-key", "", "optional HTTPS private key PEM file (requires tls-cert)")
	openBrowser := flag.Bool("open-local-browser", false, "open http://localhost:8080 after starting the Windows local-only listener")
	showVersion := flag.Bool("version", false, "print the build version and exit")
	flag.Parse()
	if *showVersion {
		fmt.Println(version.Version)
		return nil
	}
	if (*tlsCert == "") != (*tlsKey == "") {
		return fmt.Errorf("tls-cert and tls-key must be supplied together")
	}
	if *httpListen != "" && *tlsCert == "" {
		return fmt.Errorf("http-listen requires tls-cert and tls-key")
	}
	if *openBrowser && (runtime.GOOS != "windows" || *listen != "127.0.0.1:8080" || *tlsCert != "" || *httpListen != "") {
		return fmt.Errorf("open-local-browser requires Windows and the HTTP listener 127.0.0.1:8080")
	}
	store, err := config.Open(*data)
	if err != nil {
		return err
	}
	lighting := engine.New(store.Get(), nil, time.Now().UnixNano())
	controller := output.New(store.Get(), lighting, nil)
	microphone := audio.New(controller.SetTempo, controller.Tempo)
	defer microphone.Stop()
	defer func() {
		if err := controller.Shutdown(); err != nil {
			log.Printf("Output shutdown: %v", err)
		}
	}()
	outputCtx, stopOutput := context.WithCancel(context.Background())
	defer stopOutput()
	go controller.Run(outputCtx)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	var ready func()
	if *openBrowser {
		ready = func() {
			if err := exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", "http://localhost:8080").Start(); err != nil {
				log.Printf("Could not open browser: %v; visit http://localhost:8080", err)
			}
		}
	}
	return serve(ctx, server.NewWithAudio(store, frontendHandler(), controller, microphone), *listen, *httpListen, *tlsCert, *tlsKey, ready)
}

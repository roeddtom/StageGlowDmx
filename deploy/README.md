# Raspberry Pi deployment

This development release supports mood simulation and explicitly enabled
ENTTEC DMX USB PRO and Eurolite USB-DMX512 PRO MK2 output. Art-Net is not implemented. Completing this installation
does not make the system show-ready; physical commissioning remains required.

## Prepare the appliance

Use Raspberry Pi Imager to install a currently supported Raspberry Pi OS Lite
32-bit image compatible with the exact Pi 2 revision. Configure
a unique login and SSH access in Imager, and connect the Pi by Ethernet to the
existing router. No desktop, Wi-Fi adapter, or internet connection at a show is
required.

The supplied bundle specifically requires **32-bit ARMv7** Raspberry Pi OS Lite,
including on newer Pi models. It does not support Pi 1, original Pi Zero/Zero W,
Pico, or a 64-bit OS. On the Pi, `uname -m` should report `armv7l` or `armv8l`.
Use a suitable power supply and microSD card; undervoltage can interrupt USB.
The Pi 2 has no built-in Wi-Fi, so Ethernet to your existing Wi-Fi router is
the simplest setup.

Reserve the Pi's address in the router. Keep a note of that address; local
hostname resolution is not guaranteed on every phone. The app listens on port
80 with the supplied service (no port suffix needed). Do not expose it through
router port forwarding or to an untrusted network.

## Build on Windows

Install Go and Node.js 24 or newer on the Windows development machine, then
from the repository root:

```powershell
.\scripts\build.ps1 -Target pi2
```

If frontend dependencies are already installed, add `-SkipInstall`.

If the build reports that `go` is not recognized, install Go 1.27 or newer from
<https://go.dev/dl/> and open a new PowerShell window. The script also checks
the standard `C:\Program Files\Go\bin\go.exe` location. For a portable Go install:

```powershell
.\scripts\build.ps1 -Target pi2 -SkipInstall -GoPath C:\Tools\Go\bin\go.exe
```

An existing `build\stageglow-pi2.tar.gz` can be installed directly without Go or
Node.js; rebuilding is only necessary to include new source changes.

The script installs locked frontend dependencies, checks both applications,
bundles the UI, and cross-compiles a Linux ARMv7 binary with no C runtime
dependency. Internet is needed on the development machine for initial dependency
installation, not on the Pi at show time.

The script also creates **`build\stageglow-pi2.tar.gz`** containing the binary,
installer, service, this guide and SHA-256 checksums. No rig configuration,
Windows COM port settings, certificates, or keys are included.
The Pi does not need Go, Node.js, npm, or a separate web server.

## Quick first installation

First download a configuration backup from your working Windows app. This
preserves the profiles, fixture patch, groups, moods and Show grid you already
configured. Do not copy the Windows `data` directory to the Pi: USB settings
are machine-local.

Copy the bundle using your SSH client's file-transfer feature, or run this in
Windows PowerShell (replace `youruser` and the example address):

```powershell
scp .\build\stageglow-pi2.tar.gz youruser@192.168.1.50:stageglow-pi2.tar.gz
ssh youruser@192.168.1.50
```

Then run these commands **on the Linux Pi**:

```sh
mkdir -p ~/stageglow-install
tar -xzf ~/stageglow-pi2.tar.gz -C ~/stageglow-install
cd ~/stageglow-install
sudo sh ./install.sh
curl --fail http://localhost/api/health
```

The installer verifies checksums, creates the service account if needed, grants
serial and audio-group access and enables startup at boot. It also works for updates: **black
out and disable USB, and export a backup first**. It stops the old service,
keeps its binary as `/opt/stageglow/stageglow.previous`, and preserves state and
any HTTPS service override. Only the immediately preceding binary is retained.
Installation/restart never enables physical output.

Open `http://<pi-address>` from your controlling device. Import the downloaded
backup using the app's settings import, and verify your patch, moods and Show
layout before proceeding. Under **Inventory > Output & backup**, select **Eurolite
USB-DMX512 PRO MK2** for that interface, not ENTTEC, and choose the Pi's serial
device. Your Windows `COM5` is intentionally not restored.

Start with simulation only. Then follow **USB setup and commissioning** below
with a dim fixture and master lowered. For microphone testing from a phone,
tablet, or another computer, finish the **Local HTTPS** setup first; plain HTTP
at the Pi address cannot normally access the browser microphone.

Reboot once and confirm saved configuration survives but USB is disabled,
blackout is on, and no mood is selected. Finally disconnect the router's
internet uplink and repeat a sustained test over the local Wi-Fi.

## Manual installation (alternative to the bundle installer)

The following commands run **on the Linux Pi**, assuming the transferred files
are in your login user's home directory:

```sh
sudo useradd --system --user-group --home-dir /var/lib/stageglow --shell /usr/sbin/nologin stageglow
sudo usermod -a -G dialout,audio stageglow
sudo install -d -o root -g root -m 755 /opt/stageglow
sudo install -o root -g root -m 755 ~/stageglow-linux-armv7 /opt/stageglow/stageglow
sudo install -o root -g root -m 644 ~/stageglow.service /etc/systemd/system/stageglow.service
sudo systemctl daemon-reload
sudo systemctl enable --now stageglow
sudo systemctl status stageglow --no-pager
```

Create the service user only on the first installation. systemd creates and owns
the writable state directory `/var/lib/stageglow`; the application directory
remains read-only to the service.

Open `http://<pi-address>` from a phone or tablet on the same router. The
page must report USB output disabled at startup. Verify it
works after reboot and without the router's internet uplink.

For diagnosis:

```sh
journalctl -u stageglow -n 100 --no-pager
curl http://localhost/api/health
```

If a host firewall is enabled, allow TCP 80 only from the trusted show subnet.
The service grants only `CAP_NET_BIND_SERVICE` to bind port 80 without running
as root. Direct command-line runs still default to port 8080.
Art-Net UDP firewall rules are not needed for this release.

## Local HTTPS for browser microphone

HTTP on `localhost` supports microphone capture for a browser on the same
computer as StageGlow. Phones/tablets visiting the Pi's HTTP address generally
cannot grant microphone access: browsers require a secure context.

StageGlow can serve HTTPS directly:

```powershell
.\build\stageglow.exe -listen :8443 -data .\data -tls-cert C:\StageGlowTLS\stageglow.pem -tls-key C:\StageGlowTLS\stageglow-key.pem
```

Both TLS flags are required together. Without them the existing HTTP behavior
is unchanged. Use a certificate covering the actual hostname/IP you visit,
trusted on every controlling device. For example, with the external `mkcert`
tool installed on your development computer, generate certificates **outside
the repository** (replace the sample IP with your Pi's reserved address):

```powershell
New-Item -ItemType Directory -Force C:\StageGlowTLS
Set-Location C:\StageGlowTLS
mkcert -install
mkcert -cert-file stageglow.pem -key-file stageglow-key.pem stageglow.local 192.168.1.50 localhost 127.0.0.1
mkcert -CAROOT
```

Install the resulting CA's **root certificate** (`rootCA.pem` in the printed
CA directory) as a trusted CA on each phone/tablet according to its OS instructions;
iOS also requires enabling full trust. Never copy or share `rootCA-key.pem`.
Copy only the server certificate and server key to the Pi. Keep all private
keys out of Git/backups and restrict the server key to the service account.
For example, store the pair in `/etc/stageglow/tls`, with the key owned by
root, group `stageglow`, mode `640` and the directory mode `750`.

After transferring `stageglow.pem` and `stageglow-key.pem` to your Pi user's home
directory, install them **on the Pi**:

```sh
sudo install -d -o root -g stageglow -m 750 /etc/stageglow/tls
sudo install -o root -g stageglow -m 644 ~/stageglow.pem /etc/stageglow/tls/stageglow.pem
sudo install -o root -g stageglow -m 640 ~/stageglow-key.pem /etc/stageglow/tls/stageglow-key.pem
rm ~/stageglow-key.pem
sudo systemctl edit stageglow
```

In the editor, add the following override for `ExecStart`:

```ini
[Service]
ExecStart=
ExecStart=/opt/stageglow/stageglow -listen :8443 -http-listen :80 -data /var/lib/stageglow -tls-cert /etc/stageglow/tls/stageglow.pem -tls-key /etc/stageglow/tls/stageglow-key.pem
```

Save, then run `sudo systemctl restart stageglow` and visit
`https://<pi-address>:8443`, allowing TCP 8443 on
the trusted show subnet if needed. Verify the browser shows a trusted connection
and lets Mic request permission before rehearsal. A certificate-warning bypass
is not a reliable microphone setup. No internet is required once certificates
and trust are installed. HTTPS here enables microphone access; it does not add
operator authentication or make the application suitable for public exposure.

In browser mode the browser analyses its own microphone, not a microphone
plugged into the Pi. To use a Pi-connected input instead, select **StageGlow
host** and its input under **Inventory > Output & backup > Audio input**; host
capture does not require HTTPS and continues if the browser disconnects.
The installer adds `stageglow` to the `audio` group when present; check device
permissions and restart the service after any group change. Host input is
exclusive and must support mono or stereo at 44.1 or 48 kHz.
Mic is opt-in in Show; browser capture turns off on exit, page hiding or
connection loss, while host capture stops on explicit Mic OFF or Exit show.
Last BPM remains active when detection stops.
The Signal light indicates microphone level; Beat flashes for detected
attacks, not a generated metronome. The Pi does not need an audio input in browser mode.
With `-http-listen :80`, HTTP and HTTPS run simultaneously using one lighting
engine and configuration. HTTP is not redirected: devices without certificate
trust can use normal controls at `http://<pi-address>`, without microphone access.
Omit `-http-listen` for HTTPS only; the flag requires both TLS flags.
Both addresses allow control without authentication on the trusted LAN.
Use only one browser for configuration edits; runtime commands from either
address affect the same lights. Microphone follow should be enabled on one device
only to avoid competing BPM updates.
Use `curl --cacert <path-to-rootCA.pem> https://<pi-address>:8443/api/health`
from a computer holding the public root certificate for HTTPS health checks.

## Install StageGlow on the home screen

Open the **trusted HTTPS** address, then use Chrome/Edge's browser menu
**Install app** or **Add to home screen**. On iPhone/iPad, use Safari's Share
menu > **Add to Home Screen**. Names and installation availability vary by
browser. The app includes its own home-screen icons and requests fullscreen on
launch, including automatic Show startup. This applies to the whole installed
app, including editing. Unsupported platforms fall back to a standalone window
or browser; normal browser tabs still use the Show Fullscreen button. After an
update, an existing installation may need reinstalling to adopt the new display
mode. HTTP on the Pi is for ordinary browser controls; use
HTTPS for installation and microphone access.

The installed app still connects to the Pi: it is not a separate lighting
engine and cannot operate when disconnected. There is deliberately no service
worker caching configuration or commands, so reconnecting never replays stale
actions. Launch opens Show when at least one saved mood exists, otherwise the
setup page. Use Exit show to edit. Opening Show does not select a mood, release
blackout or start the microphone. It automatically enables a configured USB
interface once in blackout, unless already enabled or faulted. No automatic
retry occurs after failure; exit Show and retry explicitly under **Inventory > Output & backup**.
Simulation-only settings stay simulated. Existing trusted certificates continue
to work after installing the updated binary.

When upgrading an already-HTTPS Pi, the installer preserves its override.
Edit it with `sudo systemctl edit stageglow` and add `-http-listen :80` to its
`ExecStart` line, then restart the service. The updated base service provides
the capability needed for port 80.

## USB setup and commissioning

Connect the original **ENTTEC DMX USB PRO** or **Eurolite USB-DMX512 PRO MK2** to the Pi, not the phone. The normal
Raspberry Pi OS FTDI virtual COM driver should provide `/dev/ttyUSB0` and a stable
`/dev/serial/by-id/` symlink. Install the appropriate FTDI virtual COM driver if
testing on Windows and no COM port appears. Open DMX USB is a different product
and is unsupported; ENTTEC DMX USB PRO Mk2 and RDM operation are not targeted
(the separately supported Eurolite MK2 is a different product).

Inspect the Pi devices:

```sh
ls -l /dev/serial/by-id/
ls -l /dev/ttyUSB0
id stageglow
```

The service user needs read/write access to the serial device. On Raspberry Pi
OS that normally means membership of `dialout`, added above. Restart the service
after changing group membership. If the device has another owning group, grant
only that group to the service; do not make devices world-writable or run the
service as root. The unit intentionally does not use `PrivateDevices=true`,
which would hide the USB device. Close other lighting apps using the same port.

Under **Inventory > Output & backup**, choose the exact interface model, refresh ports, select the stable
`/dev/serial/by-id/` entry, apply, and wait for Saved. Device listing does not
identify the model; check the physical label. The read-only USB PRO handshake
checks protocol compatibility, not brand identity. USB settings are stored only
on this appliance and are stripped from downloaded/imported backups.

Eurolite MK2 uses 250,000 baud and output framing without the ENTTEC read-only
handshake. Its generic FTDI USB identity is not enough to auto-detect it; select
Eurolite MK2 explicitly from the physical model label. ENTTEC mode times out on
this device. Do not replace the virtual COM driver with a libusb driver: this
application uses the normal serial device for both models.

Commission with a representative fixture at low brightness and UV off:

1. Verify channel modes and all shutter/strobe/macro safe values from manuals.
   Simulate static colours and an evolving mood before enabling hardware.
2. Enable USB and verify darkness before releasing blackout. Select a mood,
   reduce master, and confirm the explicit physical blackout release.
3. Compare RGB/white/amber, intensity, UV (only with suitable precautions),
   palette drift, tempo changes, and crossfades against the software values.
   USB PRO repeats at its configured refresh rate; host updates are 30 Hz.
   The app does not change persistent break/MAB/refresh parameters.
4. Verify USB enablement starts blacked out, and Moods-editor selections retain
   blackout. In Show, verify Mood/Base/Pause buttons immediately resume lighting
   from blackout without a second tap.
   Verify disable and normal service stop send profile-safe blackout, including
   fixtures that need nonzero fixed-channel blackout values.
5. While a safe dim mood runs, close the browser and reconnect: output should
   continue. Unplug USB: the app should show a fault, never auto-reconnect, and
   require explicit enablement after cleanup and reconnection.
6. Test application crash, Pi power loss, USB removal, and fixture DMX-loss
   behavior with a physical means to stop light output ready. A buffered
   interface can keep repeating its last frame; do not assume port closure
   extinguishes lights.
7. Restart the service and Pi: the app must return disabled and blacked out,
   with no mood selected. Restore a backup and confirm output returns to
   simulation with a blank port.
8. Run several moods for a sustained session on the Pi 2 and check smoothness,
   USB errors, temperature, and responsiveness with and without a browser open.
9. Configure the Show grid and low-light Pause mood. Rehearse the fixed
   Blackout/Pause/Tap Tempo controls, deliberate blackout release, master level,
   screen rotation, and reconnects from your actual phone/tablet. Verify the
   Pause mood is suitably dim on physical fixtures; its default 10% is only
   a starting point, not calibrated stage brightness.

If a write or open times out, output disarms and cleanup blocks new connections.
Wait for cleanup before retrying. A stuck driver or failed close can require
service restart and cable/driver inspection. Frames-written counters confirm only
host writes, not fixture delivery. Full fixture and loss-behavior commissioning
remains required; successful host writes alone do not complete these checks.

## Backup, restore, and update

### One-command upload and update from Windows

With your SSH key installed on the Pi, run from the repository root:

```powershell
.\scripts\update-pi.ps1 -PiAddress 192.168.1.145
```

It uses the existing `build\stageglow-pi2.tar.gz` and the key
`$env:USERPROFILE\.ssh\stageglow_pi`, with login `stageglow`.
For other setups, pass `-User`, `-IdentityFile` or `-Bundle`.
Rebuild first after source changes:

```powershell
.\scripts\build.ps1 -Target pi2 -SkipInstall
.\scripts\update-pi.ps1 -PiAddress 192.168.1.145
```

Black out and disable USB, export a backup, then type **UPDATE** when asked.
SSH/sudo passwords are entered directly in your terminal, never saved by the
script. The bundle is uploaded to a unique directory and checksums are verified
before installation. The installer stops the service, backs up configuration
and service files in `/var/backups/stageglow`, keeps the previous executable,
and starts the new version. Existing settings, certificates and HTTPS overrides
are preserved; USB remains disabled at startup. Backups are not automatically
pruned, so check SD-card space during repeated updates.

Use `-UploadOnly` to upload/verify without restarting; it prints the later
installation command. After updating, refresh or reopen the browser/PWA.
This helper does not change listener settings in an existing HTTPS override:
add `-http-listen :80` there once if it still serves HTTPS only.

Use the app's configuration export and store a copy away from the Pi. Imports
are validated before replacing configuration. Keep a backup before updating the
application; a future release may add configuration schema migrations.

For a complete filesystem backup, stop the service before copying its state
directory, then start it again:

```sh
sudo systemctl stop stageglow
# Copy /var/lib/stageglow to your chosen backup destination.
sudo systemctl start stageglow
```

If configuration is corrupt, the service refuses to start rather than silently
replacing your rig. Preserve the affected files, inspect the logs, and restore
a known-good backup while the service is stopped.

To update the binary, stop the service, install the replacement binary as above,
and start it again. Keep the previous binary for rollback.

## Before venue Art-Net output

Identify the Art-Net controller, configure its destination address and universe
mapping, and check every fixture's manual for safe channel defaults. Physically
test node-side DMX-loss behavior. Neither service restart nor browser controls
can guarantee blackout after power or network loss.

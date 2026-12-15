import { useEffect, useRef, useState } from 'react'
import { normalizeTempo, signalStrength, SpectralFlux, TempoDetector, type TempoFocus } from '../tempo'
import type { RuntimeState } from '../model'

type Props = {
  bpm: number
  available: boolean
  manualVersion: number
  onTempo: (bpm: number) => void
  source: 'browser' | 'host'
  hostStatus?: RuntimeState['audio']
}

export function MicrophoneTempo(props: Props) {
  return props.source === 'host' ? <HostMicrophone available={props.available} status={props.hostStatus} /> : <BrowserMicrophone {...props} />
}

function HostMicrophone({ available, status }: { available: boolean; status?: RuntimeState['audio'] }) {
  const [focus, setFocus] = useState<TempoFocus>('kick')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const enabled = status?.state === 'opening' || status?.state === 'listening' || status?.state === 'following'
  const toggle = async () => {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/audio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !enabled, focus }) })
      if (!response.ok) {
        const body = await response.json() as { error?: string }
        throw new Error(body.error ?? 'Could not change host microphone state.')
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not change host microphone state.')
    } finally { setBusy(false) }
  }
  return <div className="show-microphone">
    <button className={`button ${enabled ? 'mic-enabled' : ''}`} aria-pressed={enabled} disabled={(!available && !enabled) || busy || status?.state === 'stopping'} onClick={() => void toggle()} title="Host microphone tempo. Tap tempo turns it off.">Mic {enabled ? 'ON' : 'OFF'}</button>
    <select aria-label="Microphone rhythm focus" value={enabled ? status?.focus : focus} disabled={!available || enabled || busy || status?.state === 'stopping'} onChange={(event) => setFocus(event.target.value as TempoFocus)}>
      <option value="kick">Kick</option><option value="snare">Snare</option><option value="full">Full band</option>
    </select>
    <span className="mic-indicator" title="Host microphone input level."><i className="mic-signal-light" role="meter" aria-label="Microphone signal strength" aria-valuemin={0} aria-valuemax={100} aria-valuenow={status?.level ?? 0} style={{ opacity: enabled && status?.level ? 0.2 + status.level * 0.008 : 0.15 }} />Signal</span>
    <span className="mic-indicator" title="Flashes for detected rhythmic attacks."><i className={`mic-beat-light ${enabled && status?.beat ? 'is-lit' : ''}`} role="img" aria-label={enabled && status?.beat ? 'Beat detected' : 'No beat detected'} />Beat</span>
    {status && status.state !== 'off' && status.state !== 'fault' && <span role="status">{status.state}</span>}
    {(error || status?.error) && <span className="mic-error" role="alert">{error || status?.error}</span>}
  </div>
}

function BrowserMicrophone({ bpm, available, manualVersion, onTempo }: Props) {
  const [enabled, setEnabled] = useState(false)
  const [focus, setFocus] = useState<TempoFocus>('kick')
  const [status, setStatus] = useState('Off')
  const [error, setError] = useState('')
  const [indicators, setIndicators] = useState({ level: 0, beat: false })
  const latest = useRef({ bpm, available, onTempo })
  latest.current = { bpm, available, onTempo }
  useEffect(() => { setEnabled(false) }, [manualVersion])
  useEffect(() => { if (!available) setEnabled(false) }, [available])

  useEffect(() => {
    setIndicators({ level: 0, beat: false })
    if (!enabled) return
    let cancelled = false
    let stream: MediaStream | undefined
    let context: AudioContext | undefined
    let source: MediaStreamAudioSourceNode | undefined
    let timer: number | undefined
    const release = () => {
      window.clearInterval(timer)
      source?.disconnect()
      stream?.getTracks().forEach((track) => track.stop())
      if (context && context.state !== 'closed') void context.close().catch(() => {})
    }
    const fail = (message: string) => {
      if (cancelled) return
      setError(message)
      setEnabled(false)
      release()
    }
    const visibility = () => {
      if (document.hidden) fail('Microphone stopped while Show was hidden. Tap Mic to resume.')
    }
    document.addEventListener('visibilitychange', visibility)
    const start = async () => {
      try {
        setError('')
        setStatus('Permission...')
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          throw new Error('Microphone requires HTTPS (trusted certificate) or localhost. HTTP on a Pi/LAN address cannot access it.')
        }
        context = new AudioContext()
        await context.resume()
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false,
        })
        if (cancelled) { release(); return }
        const analyser = context.createAnalyser()
        analyser.fftSize = 2048
        analyser.smoothingTimeConstant = 0
        source = context.createMediaStreamSource(stream)
        source.connect(analyser) // Never connect microphone audio to the speakers.
        const spectrum = new Float32Array(analyser.frequencyBinCount)
        const waveform = new Float32Array(analyser.fftSize)
        const detector = new TempoDetector()
        const flux = new SpectralFlux()
        let lastUpdate = -Infinity
        let lastBeat = performance.now()
        let lastMeterUpdate = -Infinity
        setStatus('Listening')
        stream.getAudioTracks().forEach((track) => track.addEventListener('ended', () => fail('Microphone disconnected. Tap Mic to retry.'), { once: true }))
        timer = window.setInterval(() => {
          if (cancelled || !latest.current.available) return
          const now = performance.now()
          if (context?.state !== 'running') {
            fail('Microphone audio was suspended by the browser. Keep Show visible and tap Mic to retry.')
            return
          }
          analyser.getFloatFrequencyData(spectrum)
          const detected = detector.sample(now, flux.sample(spectrum, context.sampleRate, analyser.fftSize, focus), latest.current.bpm)
          if (now - lastMeterUpdate >= 80) {
            analyser.getFloatTimeDomainData(waveform)
            setIndicators({ level: signalStrength(waveform), beat: now - detector.lastBeatTime < 150 })
            lastMeterUpdate = now
          }
          if (detected !== undefined) {
            lastBeat = now
            setStatus('Following beat')
            if (now - lastUpdate >= 5000 && Math.abs(detected - latest.current.bpm) >= 2) {
              const next = Math.abs(detected - latest.current.bpm) <= 10
                ? Math.round(latest.current.bpm * 0.6 + detected * 0.4) : detected
              latest.current.onTempo(normalizeTempo(next)!)
              lastUpdate = now
            }
          } else if (now - lastBeat > 4000) {
            setStatus('Listening / holding')
          }
        }, 20)
      } catch (error) {
        fail(error instanceof Error ? error.message : 'Microphone could not start. Check browser permissions.')
      }
    }
    void start()
    return () => { cancelled = true; document.removeEventListener('visibilitychange', visibility); release() }
  }, [enabled, focus])

  return <div className="show-microphone">
    <button className={`button ${enabled ? 'mic-enabled' : ''}`} aria-pressed={enabled} disabled={!available && !enabled} onClick={() => { setError(''); setEnabled(!enabled); setStatus('Off') }} title="Local microphone tempo, 50-180 BPM; slower/faster estimates are doubled/halved. Tap tempo turns it off.">
      Mic {enabled ? 'ON' : 'OFF'}
    </button>
    <select aria-label="Microphone rhythm focus" value={focus} disabled={!available} onChange={(event) => setFocus(event.target.value as TempoFocus)}>
      <option value="kick">Kick</option><option value="snare">Snare</option><option value="full">Full band</option>
    </select>
    <span className="mic-indicator" title="Microphone input level, from quiet to strong (-60 to -12 dBFS).">
      <i className="mic-signal-light" role="meter" aria-label="Microphone signal strength" aria-valuemin={0} aria-valuemax={100} aria-valuenow={enabled ? indicators.level : 0} style={{ opacity: enabled && indicators.level ? 0.2 + indicators.level * 0.008 : 0.15 }} />Signal
    </span>
    <span className="mic-indicator" title="Flashes for each detected rhythmic attack, even before tempo locks. Not a generated metronome.">
      <i className={`mic-beat-light ${enabled && indicators.beat ? 'is-lit' : ''}`} role="img" aria-label={enabled && indicators.beat ? 'Beat detected' : 'No beat detected'} />Beat
    </span>
    {enabled && <span role="status">{status}</span>}
    {error && <span className="mic-error" role="alert">{error}</span>}
  </div>
}

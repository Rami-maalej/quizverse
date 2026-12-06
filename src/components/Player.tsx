import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Check, Clock, Crown, X } from 'lucide-react'
import { clearSession, hostFromLocation, hostFromQr, loadAvatar, pinFromQr, saveAvatar, saveHost, saveSession, socket, useCountdown, useGame } from '../lib'
import { AVATARS, PixelAvatar } from '../avatars'
import { Btn, Leaderboard, PlayerAnswerButton, Podium, Shell, TimerBar } from './ui'
import type { GameState } from '../types'

export function Join() {
  const { state, online } = useGame('player')
  const [pin, setPin] = useState(new URLSearchParams(location.search).get('pin') ?? '')
  useEffect(() => {
    const h = new URLSearchParams(location.search).get('host')
    if (h) saveHost(h)
    else {
      const fromPage = hostFromLocation(location.origin, location.hostname)
      if (fromPage) saveHost(fromPage)
    }
  }, [])
  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState(loadAvatar)
  const [err, setErr] = useState('')
  const [scanning, setScanning] = useState(false)
  const [scanError, setScanError] = useState('')
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const detectTimer = useRef<number | undefined>(undefined)

  const join = () => socket.emit('player:join', { pin, name, avatar }, (r: { error?: string; pin?: string; token?: string }) => {
    if (r.error) return setErr(r.error)
    if (r.pin && r.token) saveSession({ role: 'player', pin: r.pin, token: r.token })
  })

  const stopScan = () => {
    window.clearInterval(detectTimer.current)
    streamRef.current?.getTracks().forEach(t => t.stop())
    streamRef.current = null
    setScanning(false)
  }

  const startScan = async () => {
    setScanError('')
    const BD = window.BarcodeDetector
    if (!BD || !navigator.mediaDevices?.getUserMedia) return setScanError("QR scanning isn't supported here — enter the PIN.")
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      streamRef.current = stream
      setScanning(true)
      const video = videoRef.current
      if (video) {
        video.srcObject = stream
        video.setAttribute('playsinline', 'true')
        await video.play().catch(() => {})
      }
      const detector = new BD({ formats: ['qr_code'] })
      detectTimer.current = window.setInterval(async () => {
        if (!videoRef.current) return
        try {
          const codes = await detector.detect(videoRef.current)
          for (const code of codes) {
            const found = pinFromQr(code.rawValue)
            const host = hostFromQr(code.rawValue)
            if (host) saveHost(host)
            if (found) { setPin(found); setErr(''); stopScan(); return }
          }
        } catch { /* keep scanning */ }
      }, 250)
    } catch {
      setScanError('Camera unavailable. Check permission and try again.')
      stopScan()
    }
  }

  useEffect(() => () => stopScan(), [])

  if (state?.role === 'player') return <Play s={state} online={online} />

  return (
    <Shell>
      <div className="mx-auto w-full max-w-md">
        <h1 className="mb-6 text-center text-4xl font-black">Join a game</h1>
        <div className="qv-card space-y-5">
          <div>
            <label className="qv-label" htmlFor="pin">Game PIN</label>
            <input id="pin" className="qv-input !text-center !text-3xl !tracking-[0.3em]" inputMode="numeric" maxLength={6} placeholder="000000"
              value={pin} onChange={e => { setPin(e.target.value.replace(/\D/g, '')); setErr('') }} />
          </div>
          <div>
            <label className="qv-label" htmlFor="name">Nickname</label>
            <input id="name" className="qv-input" maxLength={20} placeholder="Your name"
              value={name} onChange={e => { setName(e.target.value); setErr('') }} />
          </div>
          <button type="button" onClick={scanning ? stopScan : startScan}
            className="qv-btn qv-btn-white w-full" aria-label={scanning ? 'Stop scanning' : 'Scan QR code'}>
            {scanning ? 'Stop scanning' : 'Scan QR'}
          </button>
          {scanError && <p role="alert" className="rounded-xl bg-triangle/10 p-3 font-bold text-triangle">{scanError}</p>}
          {scanning && (
            <div className="space-y-3" aria-live="polite">
              <span className="qv-label">SCAN THE HOST'S QR CODE</span>
              <div className="overflow-hidden rounded-2xl border-[3px] border-silver bg-ink">
                <video ref={videoRef} className="block h-64 w-full object-cover" muted playsInline />
              </div>
              <p className="text-center font-semibold text-ink/55">Scanning…</p>
              <button type="button" onClick={stopScan} className="qv-btn qv-btn-ghost w-full text-ink">Cancel</button>
            </div>
          )}
          <div>
            <label className="qv-label">Pick your avatar</label>
            <div className="grid grid-cols-5 gap-2">
              {AVATARS.map(a => (
                <button key={a.id} type="button" aria-label={`Avatar ${a.name}`} aria-pressed={avatar === a.id}
                  onClick={() => { setAvatar(a.id); saveAvatar(a.id) }}
                  className={`grid place-items-center rounded-xl border-[3px] p-1 ${avatar === a.id ? 'border-square bg-square/10' : 'border-silver'}`}>
                  <PixelAvatar id={a.id} size={36} />
                </button>
              ))}
            </div>
          </div>
          {err && <p role="alert" className="rounded-xl bg-triangle/10 p-3 font-bold text-triangle">{err}</p>}
          {!online && <p className="font-bold text-triangle">Can't reach the host. Check you're on the same Wi-Fi.</p>}
          <Btn className="w-full" disabled={pin.length !== 6 || !name.trim() || !online} onClick={join}>Enter game <ArrowRight size={22} /></Btn>
        </div>
      </div>
    </Shell>
  )
}

function Play({ s, online }: { s: GameState; online: boolean }) {
  const offset = useRef(s.now - Date.now())
  const left = useCountdown(s.q?.endsAt, offset)
  const [typed, setTyped] = useState('')
  useEffect(() => { setTyped('') }, [s.phase, s.q?.index])
  const me = s.me
  const card = (c: ReactNode) => (
    <Shell>
      <div className="mx-auto w-full max-w-lg">
        {c}
        {!online && <p className="mt-5 text-center font-bold text-white">Reconnecting…</p>}
      </div>
    </Shell>
  )

  if (s.phase === 'lobby') return card(
    <div className="qv-card text-center">
      <PixelAvatar id={me?.avatar} size={72} />
      <h1 className="mt-5 text-4xl font-black">You're in!</h1>
      <p className="mt-1 text-2xl font-bold text-stage">{me?.name}</p>
      <p className="mt-5 font-semibold text-ink/55">Waiting for the host to start.</p>
    </div>
  )

  if (s.phase === 'final') return card(
    <div className="space-y-5">
      <div className="qv-card text-center">
        <Crown size={44} className="mx-auto text-circle" fill="currentColor" />
        <h2 className="my-3 text-3xl font-black">Final results</h2>
        <p className="mb-6 text-lg font-bold">You finished #{me?.rank} with {me?.score.toLocaleString()} points</p>
        <Podium players={s.players} />
      </div>
      <div className="qv-card"><h3 className="mb-3 text-lg font-black">Final standings</h3><Leaderboard players={s.players} highlight={me?.name} /></div>
      <button onClick={() => { clearSession(); location.href = '/join' }} className="w-full text-center font-bold text-white/80 hover:text-white">Leave game</button>
    </div>
  )

  if (s.phase === 'reveal' && s.questionType === 'poll') return card(
    <div className="qv-card text-center">
      <div className="flex justify-center"><PixelAvatar id={me?.avatar} size={56} /></div>
      <h2 className="mt-4 text-4xl font-black">Answer recorded</h2>
      <p className="mt-2 font-semibold text-ink/55">Rank #{me?.rank} · {me?.score.toLocaleString()} points</p>
      {s.reveal && (
        <div className="mt-5 space-y-2">
          {s.reveal.counts.map((n, i) => (
            <div key={i} className="flex items-center gap-3 rounded-xl bg-ink/5 px-4 py-2 text-left font-bold">
              <span className="flex-1">{s.q?.options[i] || `Option ${i + 1}`}</span><span>{n}</span>
            </div>
          ))}
        </div>
      )}
      <div className="mt-5"><Leaderboard players={s.players} highlight={me?.name} limit={5} /></div>
    </div>
  )

  if (s.phase === 'reveal') {
    const correct = me?.correct
    const timedOut = me?.answered === null
    return card(
      <div className="space-y-5">
        <div className="qv-card text-center">
          <div className={`mx-auto grid h-16 w-16 place-items-center rounded-full text-white ${correct ? 'bg-square' : timedOut ? 'bg-ink/40' : 'bg-triangle'}`}>
            {correct ? <Check size={36} /> : timedOut ? <Clock size={36} /> : <X size={36} />}
          </div>
          <div className="mt-3 flex justify-center"><PixelAvatar id={me?.avatar} size={48} win={!!correct} /></div>
          <h2 className="mt-4 text-4xl font-black">{timedOut ? "Time's up" : correct ? 'Correct!' : 'Not this time'}</h2>
          {correct && <p className="text-2xl font-black text-square">+{me?.gained}</p>}
          <p className="mt-3 text-lg font-bold">Rank #{me?.rank} · {me?.score.toLocaleString()} points</p>
          {(me?.streak ?? 0) > 1 && <p className="mt-1 font-bold text-circle">{me?.streak} in a row</p>}
        </div>
        <div className="qv-card"><h3 className="mb-3 text-lg font-black">Leaderboard</h3><Leaderboard players={s.players} highlight={me?.name} limit={5} /></div>
      </div>
    )
  }

  if (me?.answered !== null && me?.answered !== undefined) return card(
    <div className="qv-card text-center">
      <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-square text-white"><Check size={36} /></div>
      <h2 className="mt-5 text-3xl font-black">Answer sent!</h2>
      <p className="mt-2 font-semibold text-ink/55">Waiting for everyone else.</p>
    </div>
  )

  const q = s.q
  if (!q) return card(<div className="qv-card text-center font-bold">Loading question…</div>)
  return (
    <Shell>
      <div className="mx-auto w-full max-w-xl">
        <div className="mb-3 flex items-center justify-between text-xl font-black text-white"><span>{q.index + 1}/{q.total}</span><span>{q.timed ? `${left}s` : 'Untimed'}</span></div>
        {q.timed && <TimerBar left={left} limit={q.limit} />}
        {s.questionType === 'type' ? (
          <form className="mt-5 space-y-3" onSubmit={e => {
            e.preventDefault()
            if (typed.trim()) socket.emit('player:answer', { typed: typed.trim() })
          }}>
            <input className="qv-input !text-center !text-2xl" maxLength={80} placeholder="Type your answer" value={typed}
              onChange={e => setTyped(e.target.value)} autoFocus />
            <Btn type="submit" className="w-full" disabled={!typed.trim()}>Send answer</Btn>
          </form>
        ) : (
          <div className="mt-5 grid grid-cols-2 gap-3">
            {q.options.map((_, i) => (
              <PlayerAnswerButton key={i} index={i}
                label={s.questionType === 'truefalse' ? (i === 0 ? 'True' : 'False') : undefined}
                onClick={() => socket.emit('player:answer', s.questionType === 'poll' ? {} : { choice: i })} />
            ))}
          </div>
        )}
      </div>
    </Shell>
  )
}

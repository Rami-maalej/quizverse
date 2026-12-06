import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { QRCodeSVG } from 'qrcode.react'
import { Crown, Pencil, Play as PlayIcon, Plus, SkipForward, Trash2, Trophy, Users, Wifi, WifiOff } from 'lucide-react'
import { api, apiBase, clearSession, loadProfessor, saveProfessor, saveSession, socket, useCountdown, useGame } from '../lib'
import { ensureLocalServer } from '../nativeServer'
import { AnswerCard, Btn, Leaderboard, Podium, Shell, TimerBar } from './ui'
import { QuizEditor } from './QuizEditor'
import { Reports } from './Reports'
import { PixelAvatar } from '../avatars'
import type { QuizSummary } from '../types'

export function Host() {
  const { state: s, online, offset, setState } = useGame('host')
  const [quizzes, setQuizzes] = useState<QuizSummary[]>([])
  const [ips, setIps] = useState<string[]>([])
  const [up, setUp] = useState(true)
  const [editing, setEditing] = useState<number | null | undefined>(undefined)
  const [showResults, setShowResults] = useState(false)
  const [professor, setProfessor] = useState(loadProfessor)
  const left = useCountdown(s?.q?.endsAt, offset)

  const refresh = () => api<QuizSummary[]>('/api/quizzes').then(setQuizzes).catch(() => setUp(false))
  useEffect(() => {
    void ensureLocalServer()
    refresh()
    api<{ addresses: string[] }>('/api/info').then(i => { setIps(i.addresses); setUp(true) }).catch(() => setUp(false))
  }, [])

  const port = location.port ? `:${location.port}` : ''
  const base = ((): string => {
    try {
      const b = apiBase().replace(/\/+$/, '') || location.origin
      const u = new URL(b)
      if (['localhost', '127.0.0.1'].includes(u.hostname) && ips.length) return `http://${ips[0]}${port || u.port?.replace(/^/, ':') || ''}`
      return b
    } catch { return location.origin }
  })()
  const create = (quizId: number) => socket.emit('host:create', { quizId }, (r: { error?: string; pin?: string; token?: string }) => {
    if (!r.error && r.pin && r.token) saveSession({ role: 'host', pin: r.pin, token: r.token })
  })
  const status = (
    <div className={`flex items-center gap-2 text-sm font-bold ${online && up ? 'text-white/70' : 'text-triangle'}`}>
      {online && up ? <Wifi size={18} /> : <WifiOff size={18} />}
      {online && up ? 'Server running' : 'Server unreachable'}
    </div>
  )

  if (editing !== undefined) return <QuizEditor id={editing} professor={professor} onDone={() => { setEditing(undefined); refresh() }} />

  if (showResults) return <Reports onDone={() => setShowResults(false)} />

  const visibleQuizzes = quizzes.filter(q => !q.professor || q.professor === professor)

  if (!s) return (
    <Shell>
      <div className="mx-auto w-full max-w-3xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">{status}
          <button onClick={() => setShowResults(true)} className="inline-flex items-center gap-2 font-bold text-white/80 hover:text-white"><Trophy size={20} /> Reports</button>
        </div>
        <div className="qv-card mb-6 flex flex-wrap items-center gap-3">
          <label htmlFor="professor" className="text-sm font-extrabold uppercase tracking-widest text-ink/55">Professor</label>
          <input id="professor" className="qv-input max-w-xs" maxLength={60} placeholder="Your name" value={professor}
            onChange={e => { setProfessor(e.target.value); saveProfessor(e.target.value) }} />
          <span className="text-sm font-semibold text-ink/50"> quizzes are tagged with this name</span>
        </div>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-4xl font-black sm:text-5xl">Your quizzes</h1>
          <Btn onClick={() => setEditing(null)}><Plus size={22} /> New quiz</Btn>
        </div>
        <div className="space-y-3">
          {visibleQuizzes.map(q => (
            <div key={q.id} className="qv-card !p-5 flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <b className="block truncate text-xl">{q.title}</b>
                <span className="text-sm font-semibold text-ink/50">{q.count} questions · {q.mode === 'speed' ? 'Classic' : 'Accuracy'}{q.professor ? ` · ${q.professor}` : ' · Unassigned'}</span>
              </div>
              <button aria-label="Edit quiz" onClick={() => setEditing(q.id)} className="rounded-full p-2 text-ink/40 hover:bg-stage/10 hover:text-stage"><Pencil size={20} /></button>
              <button aria-label="Delete quiz" onClick={() => { if (confirm(`Delete "${q.title}"?`)) api(`/api/quizzes/${q.id}`, { method: 'DELETE' }).then(refresh) }}
                className="rounded-full p-2 text-ink/40 hover:bg-triangle/10 hover:text-triangle"><Trash2 size={20} /></button>
              <Btn className="!px-6" onClick={() => create(q.id)}><PlayIcon size={20} /> Play</Btn>
            </div>
          ))}
          {!visibleQuizzes.length && <div className="qv-card text-center"><p className="text-xl font-bold text-ink/60">No quizzes for this professor.</p><p className="mt-1 font-semibold text-ink/45">Create one to get started.</p></div>}
        </div>
      </div>
    </Shell>
  )

  const q = s.q
  return (
    <Shell>
      <AnimatePresence mode="wait">
        <motion.div key={s.phase + (q?.index ?? '')} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
          className="mx-auto w-full max-w-4xl">
          {s.phase === 'lobby' && (
            <div className="grid gap-6 md:grid-cols-2">
              <div className="qv-card text-center">
                <span className="text-sm font-extrabold uppercase tracking-widest text-ink/50">Join at</span>
                <p className="break-all text-lg font-black text-stage">{base}/join</p>
                <p className="text-xs font-semibold text-ink/50">Same Wi-Fi required — keep this app open while hosting.</p>
                <span className="mt-7 block text-sm font-extrabold uppercase tracking-widest text-ink/50">Game PIN</span>
                <p className="my-2 text-6xl font-black tracking-[0.18em] sm:text-7xl">{s.pin}</p>
                <div className="mx-auto mt-4 inline-block rounded-2xl bg-white p-3 ring-2 ring-silver"><QRCodeSVG value={`${base}/join?pin=${s.pin}&host=${encodeURIComponent(base)}`} size={180} /></div>
                {!ips.length && <p className="mt-3 text-sm font-bold text-triangle">No Wi-Fi address found. Connect to a network and reload.</p>}
                {ips.length > 1 && <p className="mt-3 text-xs text-ink/50">Other addresses: {ips.slice(1).join(', ')}</p>}
              </div>
              <div className="qv-card">
                <div className="flex items-center gap-2 text-2xl font-black"><Users /> {s.players.length} joined</div>
                <div className="mt-4 flex min-h-24 flex-wrap gap-2">
                  {s.players.map(p => <motion.span layout initial={{ scale: 0 }} animate={{ scale: 1 }} key={p.name}
                    className={`inline-flex items-center gap-2 rounded-full bg-stage/10 px-4 py-2 font-bold ${p.online ? '' : 'opacity-40'}`}><PixelAvatar id={p.avatar} size={24} />{p.name}</motion.span>)}
                </div>
                <Btn className="mt-6 w-full" disabled={!s.players.length} onClick={() => socket.emit('host:next')}><PlayIcon /> Start quiz</Btn>
              </div>
            </div>
          )}

          {(s.phase === 'question' || s.phase === 'reveal') && q && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 text-lg font-black text-white">
                <span>Question {q.index + 1} of {q.total}</span>
                <span>{s.answered}/{s.players.length} answered</span>
                {s.phase === 'question' && <span className="text-3xl">{left}s</span>}
              </div>
              {s.phase === 'question' && <TimerBar left={left} limit={q.limit} />}
              <div className="qv-card text-center"><h2 className="text-3xl font-black sm:text-5xl">{q.text}</h2></div>
              <div className="grid gap-3 sm:grid-cols-2">
                {q.options.map((o, i) => <AnswerCard key={i} text={o} index={i} revealed={s.phase === 'reveal'}
                  correct={s.reveal?.correct === i} count={s.reveal?.counts[i] ?? 0} />)}
              </div>
              <div className="flex justify-end">
                {s.phase === 'question'
                  ? <Btn onClick={() => socket.emit('host:skip')}><SkipForward /> End question</Btn>
                  : <Btn onClick={() => socket.emit('host:next')}>{q.index + 1 === q.total ? 'Show results' : 'Next question'}</Btn>}
              </div>
              {s.phase === 'reveal' && <div className="qv-card"><h3 className="mb-3 text-lg font-black">Leaderboard</h3><Leaderboard players={s.players} /></div>}
            </div>
          )}

          {s.phase === 'final' && (
            <div className="space-y-6">
              <div className="qv-card text-center">
                <Crown size={48} className="mx-auto text-circle" fill="currentColor" />
                <h2 className="my-3 text-4xl font-black">Final results</h2>
                <Podium players={s.players} />
              </div>
              <div className="qv-card"><h3 className="mb-3 text-lg font-black">Final standings</h3><Leaderboard players={s.players} /></div>
              <div className="text-center"><Btn onClick={() => { clearSession(); setState(null); location.reload() }}>New game</Btn></div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </Shell>
  )
}

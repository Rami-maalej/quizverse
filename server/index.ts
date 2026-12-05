import express from 'express'
import http from 'http'
import os from 'os'
import path from 'path'
import fs from 'fs'
import { Server, Socket } from 'socket.io'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { customAlphabet, nanoid } from 'nanoid'
import { normalizeQuestion, parseQuizCsv, serializeQuizCsv, scoreAnswer } from './lib.ts'

const PORT = Number(process.env.PORT ?? 3000)
const pinGen = customAlphabet('0123456789', 6)

// ---------- database ----------
const db = new DatabaseSync(process.env.DB_PATH ?? 'quizverse.db')
db.exec(`create table if not exists quizzes(id integer primary key autoincrement,title text not null,questions text not null,created_at text default current_timestamp);
create table if not exists results(id integer primary key autoincrement,pin text,quiz_id integer,name text,score integer,created_at text default current_timestamp);
create table if not exists question_bank(id integer primary key autoincrement,professor text not null default '',question text not null,created_at text default current_timestamp);
create table if not exists answers(id integer primary key autoincrement,pin text,question_index integer,question text not null default '',name text,choice integer,typed text,correct integer,points integer,created_at text default current_timestamp);`)
const quizColumns = db.prepare('pragma table_info(quizzes)').all() as { name: string }[]
if (!quizColumns.some(c => c.name === 'mode')) db.exec("alter table quizzes add column mode text not null default 'speed'")
if (!quizColumns.some(c => c.name === 'professor')) db.exec("alter table quizzes add column professor text not null default ''")
const Question = z.object({
  text: z.string().min(1).max(200),
  options: z.array(z.string().max(80)).min(2).max(4),
  correct: z.number().int().min(0).max(3).nullable().default(0),
  limit: z.number().int().min(5).max(60).default(20),
  type: z.enum(['quiz', 'truefalse', 'poll', 'type']).default('quiz'),
  points: z.union([z.literal(0), z.literal(1000), z.literal(2000)]).default(1000),
  timer: z.boolean().default(true),
  typedAnswer: z.string().max(80).optional(),
}).refine(q => q.correct === null ? (q.type === 'poll' || q.type === 'type') : q.correct < q.options.length)
const Quiz = z.object({
  title: z.string().min(1).max(80),
  mode: z.enum(['speed', 'accuracy']).default('speed'),
  professor: z.string().max(60).default(''),
  questions: z.array(Question).min(1).max(50),
})
type Q = z.infer<typeof Question>
type Mode = 'speed' | 'accuracy'
const insertQuiz = db.prepare('insert into quizzes(title,mode,professor,questions) values(?,?,?,?)')
const updateQuiz = db.prepare('update quizzes set title=?,mode=?,professor=?,questions=? where id=?')
const deleteQuiz = db.prepare('delete from quizzes where id=?')
const getQuiz = db.prepare('select id,title,mode,professor,questions from quizzes where id=?')
if ((db.prepare('select count(*) c from quizzes').get() as { c: number }).c === 0) {
  insertQuiz.run('Warm-up: General Knowledge', 'speed', '', JSON.stringify([
    { text: 'Which planet has the most moons?', options: ['Mars', 'Saturn', 'Venus', 'Mercury'], correct: 1, limit: 15 },
    { text: 'What is 12 × 12?', options: ['124', '132', '144', '156'], correct: 2, limit: 10 },
    { text: 'Which ocean is the largest?', options: ['Atlantic', 'Indian', 'Arctic', 'Pacific'], correct: 3, limit: 15 },
    { text: 'HTML stands for…', options: ['HyperText Markup Language', 'High Transfer Mail Link', 'Home Tool Markup Logic', 'Hyper Tab Mode Language'], correct: 0, limit: 20 },
  ]))
}

// ---------- LAN addresses ----------
function lanAddresses(): string[] {
  const out: string[] = []
  try {
    for (const list of Object.values(os.networkInterfaces()))
      for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal) out.push(i.address)
  } catch { /* no interfaces */ }
  const rank = (a: string) => (a.startsWith('192.168.') ? 0 : a.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a) ? 2 : 3)
  return out.sort((a, b) => rank(a) - rank(b))
}

// ---------- game engine ----------
type Player = { token: string; name: string; avatar: number; sid: string; online: boolean; score: number; streak: number; answer?: { choice: number; typed?: string; pts: number; correct: boolean }; gained: number; correct?: boolean }
type Game = { pin: string; quizId: number; title: string; mode: Mode; qs: Q[]; hostToken: string; hostSid: string; players: Map<string, Player>; phase: 'lobby' | 'question' | 'reveal' | 'final'; qi: number; endsAt: number; timer?: NodeJS.Timeout }
const games = new Map<string, Game>()

const app = express()
// LAN clients (browser tabs and the Capacitor WebView at localhost) call this
// server from a different origin, so allow them explicitly.
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})
app.use(express.json({ limit: '1mb' }))
const server = http.createServer(app)
const io = new Server(server, { cors: { origin: true }, pingInterval: 5000, pingTimeout: 8000 })

app.get('/api/info', (_req, res) => res.json({ running: true, port: PORT, addresses: lanAddresses() }))
app.get('/api/quizzes', (_req, res) =>
  res.json((db.prepare('select id,title,mode,professor,questions from quizzes order by id desc').all() as any[]).map(r => ({ id: r.id, title: r.title, mode: r.mode ?? 'speed', professor: r.professor ?? '', count: JSON.parse(r.questions).length }))))
app.get('/api/quizzes/:id', (req, res) => {
  const r = getQuiz.get(Number(req.params.id)) as any
  if (!r) return res.status(404).json({ error: 'Quiz not found' })
  res.json({ id: r.id, title: r.title, mode: (r.mode ?? 'speed') as Mode, professor: r.professor ?? '', questions: JSON.parse(r.questions) })
})
app.get('/api/question-bank', (_req, res) =>
  res.json((db.prepare('select id,professor,question from question_bank order by id desc').all() as any[])
    .map(r => ({ id: r.id, professor: r.professor ?? '', question: normalizeQuestion(JSON.parse(r.question)) }))))
app.post('/api/question-bank', (req, res) => {
  const p = z.object({ professor: z.string().max(60).default(''), question: z.unknown() }).safeParse(req.body)
  if (!p.success) return res.status(400).json({ error: p.error.flatten() })
  const q = normalizeQuestion(p.data.question)
  const needsOptions = q.type !== 'type'
  if (!q.text.trim() || (needsOptions && q.options.filter(o => o.trim()).length < 2) || (!needsOptions && !q.typedAnswer?.trim()))
    return res.status(400).json({ error: needsOptions ? 'Question needs text and two answers' : 'Typed question needs text and an expected answer' })
  const r = db.prepare('insert into question_bank(professor,question) values(?,?)').run(p.data.professor, JSON.stringify(q))
  res.json({ id: r.lastInsertRowid })
})
app.delete('/api/question-bank/:id', (req, res) => {
  const r = db.prepare('delete from question_bank where id=?').run(Number(req.params.id))
  if (!r.changes) return res.status(404).json({ error: 'Question not found' })
  res.json({ ok: true })
})
app.post('/api/quizzes/import', (req, res) => {
  const p = z.object({ csv: z.string().min(1) }).safeParse(req.body)
  if (!p.success) return res.status(400).json({ error: 'CSV is required' })
  try {
    const parsed = parseQuizCsv(p.data.csv)
    const quiz = Quiz.safeParse({ title: parsed.title, mode: 'speed', questions: parsed.questions })
    if (!quiz.success) return res.status(400).json({ error: quiz.error.flatten() })
    res.json({ quiz: quiz.data })
  } catch (e) { res.status(400).json({ error: (e as Error).message }) }
})
app.get('/api/quizzes/:id/export.csv', (req, res) => {
  const r = getQuiz.get(Number(req.params.id)) as any
  if (!r) return res.status(404).json({ error: 'Quiz not found' })
  const quiz = { title: r.title, questions: (JSON.parse(r.questions) as unknown[]).map(normalizeQuestion) }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${String(r.title).replace(/[^a-z0-9_-]+/gi, '-').toLowerCase() || 'quiz'}.csv"`)
  res.send(serializeQuizCsv(quiz))
})
app.post('/api/quizzes', (req, res) => {
  const p = Quiz.safeParse(req.body)
  if (!p.success) return res.status(400).json({ error: p.error.flatten() })
  const r = insertQuiz.run(p.data.title, p.data.mode, p.data.professor, JSON.stringify(p.data.questions))
  res.json({ id: r.lastInsertRowid })
})
app.put('/api/quizzes/:id', (req, res) => {
  const p = Quiz.safeParse(req.body)
  if (!p.success) return res.status(400).json({ error: p.error.flatten() })
  if (!getQuiz.get(Number(req.params.id))) return res.status(404).json({ error: 'Quiz not found' })
  updateQuiz.run(p.data.title, p.data.mode, p.data.professor, JSON.stringify(p.data.questions), Number(req.params.id))
  res.json({ ok: true })
})
app.delete('/api/quizzes/:id', (req, res) => {
  const r = deleteQuiz.run(Number(req.params.id))
  if (!r.changes) return res.status(404).json({ error: 'Quiz not found' })
  res.json({ ok: true })
})
app.get('/api/results', (_req, res) => res.json(db.prepare(`select r.id,r.pin,r.quiz_id,q.title,q.professor,r.name,r.score,r.created_at
  from results r left join quizzes q on q.id=r.quiz_id order by r.id desc limit 500`).all()))
app.get('/api/reports/:pin', (req, res) => {
  const pin = String(req.params.pin)
  const meta = db.prepare('select q.title,q.professor from results r left join quizzes q on q.id=r.quiz_id where r.pin=? limit 1').get(pin) as any
  const rows = db.prepare('select id,pin,question_index,name,choice,typed,correct,points from answers where pin=? order by id').all(pin) as any[]
  res.json({
    pin,
    title: meta?.title ?? '',
    professor: meta?.professor ?? '',
    rows: rows.map(r => ({
      id: r.id, pin: r.pin, question_index: r.question_index, name: r.name,
      choice: r.choice, typed: r.typed, correct: !!r.correct, points: r.points,
    })),
  })
})
app.get('/api/reports.csv', (req, res) => {
  const pin = String(req.query.pin ?? '')
  const rows = db.prepare('select pin,question,name,choice,typed,correct,points from answers where pin=? order by id').all(pin) as any[]
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v)
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = ['pin,question,player,choice,typed,correct,points']
  for (const r of rows) lines.push([r.pin, r.question, r.name, r.choice, r.typed, r.correct ? 'yes' : 'no', r.points].map(cell).join(','))
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="report-${pin}.csv"`)
  res.send(lines.join('\n') + '\n')
})

const view = (g: Game) => {
  const ps = [...g.players.values()]
  const q = g.qs[g.qi]
  const showQ = g.phase === 'question' || g.phase === 'reveal'
  return {
    pin: g.pin, phase: g.phase, now: Date.now(), title: g.title, mode: g.mode,
    questionType: showQ ? normalizeQuestion(q).type : 'quiz',
    pointsAllowed: showQ ? normalizeQuestion(q).points : 1000,
    players: ps.map(p => ({ name: p.name, avatar: p.avatar ?? 0, score: p.score, online: p.online })).sort((a, b) => b.score - a.score),
    answered: ps.filter(p => p.answer).length,
    q: showQ ? { index: g.qi, total: g.qs.length, text: q.text, options: q.options, limit: q.limit, endsAt: g.endsAt, timed: normalizeQuestion(q).timer } : null,
    reveal: g.phase === 'reveal' ? { correct: normalizeQuestion(q).correct, counts: q.options.map((_, i) => ps.filter(p => p.answer?.choice === i).length) } : null,
  }
}
function push(g: Game) {
  const b = view(g)
  io.to(g.hostSid).emit('state', { ...b, role: 'host' })
  for (const p of g.players.values()) {
    const rank = b.players.findIndex(x => x.name === p.name) + 1
    io.to(p.sid).emit('state', { ...b, role: 'player', me: { name: p.name, avatar: p.avatar ?? 0, score: p.score, rank, answered: p.answer?.choice ?? null, correct: p.correct, gained: p.gained, streak: p.streak } })
  }
}
function reveal(g: Game) {
  if (g.phase !== 'question') return
  clearTimeout(g.timer)
  g.phase = 'reveal'
  const q = g.qs[g.qi]
  const ins = db.prepare('insert into answers(pin,question_index,question,name,choice,typed,correct,points) values(?,?,?,?,?,?,?,?)')
  for (const p of g.players.values()) {
    p.correct = p.answer ? p.answer.correct : false
    p.gained = p.answer?.pts ?? 0
    p.streak = p.correct ? p.streak + 1 : 0
    p.score += p.gained
    ins.run(g.pin, g.qi, q.text, p.name, p.answer?.choice ?? null, p.answer?.typed ?? null, p.correct ? 1 : 0, p.gained)
  }
  push(g)
}
function next(g: Game) {
  if (g.phase !== 'lobby' && g.phase !== 'reveal') return
  g.qi++
  if (g.qi >= g.qs.length) {
    g.phase = 'final'
    const ins = db.prepare('insert into results(pin,quiz_id,name,score) values(?,?,?,?)')
    for (const p of g.players.values()) ins.run(g.pin, g.quizId, p.name, p.score)
    return push(g)
  }
  for (const p of g.players.values()) { p.answer = undefined; p.correct = undefined; p.gained = 0 }
  g.phase = 'question'
  const q = normalizeQuestion(g.qs[g.qi])
  g.endsAt = q.timer ? Date.now() + q.limit * 1000 : 0
  if (q.timer) g.timer = setTimeout(() => reveal(g), q.limit * 1000 + 100)
  else g.timer = undefined
  push(g)
}
const hostGame = (s: Socket) => [...games.values()].find(g => g.hostSid === s.id)
const playerOf = (s: Socket) => { for (const g of games.values()) for (const p of g.players.values()) if (p.sid === s.id) return { g, p } }

function viewFor(g: Game, role: 'host' | 'player', p?: Player) {
  const b = view(g)
  if (role === 'host') return { ...b, role: 'host' as const }
  const rank = b.players.findIndex(x => x.name === p!.name) + 1
  return { ...b, role: 'player' as const, me: { name: p!.name, avatar: p!.avatar ?? 0, score: p!.score, rank, answered: p!.answer?.choice ?? null, correct: p!.correct, gained: p!.gained, streak: p!.streak } }
}
function createGame(quizId: number, sid: string): { g: Game } | { error: string } {
  const row = db.prepare('select id,title,mode,questions from quizzes where id=?').get(quizId) as any
  if (!row) return { error: 'Quiz not found' }
  let pin = pinGen(); while (games.has(pin)) pin = pinGen()
  const g: Game = { pin, quizId: row.id, title: row.title, mode: (row.mode ?? 'speed') as Mode, qs: JSON.parse(row.questions), hostToken: nanoid(16), hostSid: sid, players: new Map(), phase: 'lobby', qi: -1, endsAt: 0 }
  games.set(pin, g); push(g)
  return { g }
}
function joinGame(data: { pin: string; name: string; avatar: number }, sid: string): { g: Game; p: Player } | { error: string } {
  const g = games.get(data.pin)
  if (!g) return { error: 'No game with that PIN.' }
  if (g.phase !== 'lobby') return { error: 'That game has already started.' }
  if ([...g.players.values()].some(p => p.name.toLowerCase() === data.name.toLowerCase())) return { error: 'That name is taken. Pick another.' }
  const p: Player = { token: nanoid(16), name: data.name, avatar: data.avatar, sid, online: true, score: 0, streak: 0, gained: 0 }
  g.players.set(p.token, p); push(g)
  return { g, p }
}
function resumeGame(role: 'host' | 'player', pin: string, token: string, sid: string): { g: Game; p?: Player } | { error: 'gone' } {
  const g = games.get(pin)
  if (!g) return { error: 'gone' }
  if (role === 'host') { if (g.hostToken !== token) return { error: 'gone' }; g.hostSid = sid }
  else { const p = g.players.get(token); if (!p) return { error: 'gone' }; p.sid = sid; p.online = true; push(g); return { g, p } }
  push(g)
  return { g }
}
function answerGame(g: Game, p: Player, choice?: number, typed?: string): void {
  if (g.phase !== 'question' || p.answer || (g.endsAt !== 0 && Date.now() > g.endsAt + 300)) return
  const q = normalizeQuestion(g.qs[g.qi])
  if (choice != null && choice >= q.options.length) return
  if (q.type === 'type' && !typed?.trim()) return
  if (q.type !== 'type' && q.type !== 'poll' && choice == null) return
  const left = g.endsAt === 0 ? 1 : Math.max(0, g.endsAt - Date.now()) / (q.limit * 1000)
  const correct = q.type === 'poll' ? false
    : q.type === 'type' ? (typed ?? '').trim().toLowerCase() === (q.typedAnswer ?? '').trim().toLowerCase()
    : choice === q.correct
  const pts = scoreAnswer(q, correct, left, p.streak, g.mode)
  p.answer = { choice: choice ?? -1, typed, pts, correct }
  push(g)
  if ([...g.players.values()].every(x => x.answer)) reveal(g)
}
const AnswerPayload = z.object({ choice: z.number().int().min(0).max(3).optional(), typed: z.string().max(80).optional() })
const JoinPayload = z.object({ pin: z.string().length(6), name: z.string().trim().min(1).max(20), avatar: z.number().int().min(0).max(19).default(0) })

// Polling transport (used by the phone-hosted embedded server and LAN clients).
app.get('/api/poll', (req, res) => {
  const role = String(req.query.role ?? ''), pin = String(req.query.pin ?? ''), token = String(req.query.token ?? '')
  const g = games.get(pin)
  if (!g) return res.status(404).json({ error: 'gone' })
  if (role === 'host') { if (g.hostToken !== token) return res.status(404).json({ error: 'gone' }); return res.json(viewFor(g, 'host')) }
  const p = g.players.get(token)
  if (!p) return res.status(404).json({ error: 'gone' })
  p.online = true
  return res.json(viewFor(g, 'player', p))
})
app.post('/api/action', (req, res) => {
  const { event, payload, token } = (req.body ?? {}) as { event?: string; payload?: any; token?: string }
  const data = payload ?? {}
  if (event === 'host:create') {
    const r = z.object({ quizId: z.number().int() }).safeParse(data)
    if (!r.success) return res.json({ error: 'Quiz not found' })
    const created = createGame(r.data.quizId, `poll:${nanoid(8)}`)
    if ('error' in created) return res.json({ error: created.error })
    return res.json({ pin: created.g.pin, token: created.g.hostToken })
  }
  if (event === 'player:join') {
    const r = JoinPayload.safeParse(data)
    if (!r.success) return res.json({ error: 'Enter a 6-digit PIN, a name up to 20 characters, and an avatar from 0 to 19.' })
    const joined = joinGame(r.data, `poll:${nanoid(8)}`)
    if ('error' in joined) return res.json({ error: joined.error })
    return res.json({ pin: joined.g.pin, token: joined.p.token })
  }
  if (event === 'resume') {
    const r = z.object({ role: z.enum(['host', 'player']), pin: z.string(), token: z.string() }).safeParse(data)
    if (!r.success) return res.json({ error: 'gone' })
    const x = resumeGame(r.data.role, r.data.pin, r.data.token, `poll:${nanoid(8)}`)
    if ('error' in x) return res.json({ error: 'gone' })
    return res.json({ ok: true })
  }
  if (event === 'host:next' || event === 'host:skip') {
    const g = [...games.values()].find(x => x.hostToken === token)
    if (g) event === 'host:next' ? next(g) : reveal(g)
    return res.json({ ok: true })
  }
  if (event === 'player:answer') {
    const r = AnswerPayload.safeParse(data)
    if (r.success && token) {
      for (const g of games.values()) { const p = g.players.get(token); if (p) { answerGame(g, p, r.data.choice, r.data.typed); break } }
    }
    return res.json({ ok: true })
  }
  return res.status(400).json({ error: 'Unknown event' })
})

io.on('connection', socket => {
  socket.on('host:create', (raw, ack) => {
    const r = z.object({ quizId: z.number().int() }).safeParse(raw)
    if (!r.success) return ack?.({ error: 'Quiz not found' })
    const created = createGame(r.data.quizId, socket.id)
    if ('error' in created) return ack?.({ error: created.error })
    ack?.({ pin: created.g.pin, token: created.g.hostToken })
  })
  socket.on('player:join', (raw, ack) => {
    const r = JoinPayload.safeParse(raw)
    if (!r.success) return ack?.({ error: 'Enter a 6-digit PIN, a name up to 20 characters, and an avatar from 0 to 19.' })
    const joined = joinGame(r.data, socket.id)
    if ('error' in joined) return ack?.({ error: joined.error })
    ack?.({ pin: joined.g.pin, token: joined.p.token })
  })
  socket.on('resume', (raw, ack) => {
    const r = z.object({ role: z.enum(['host', 'player']), pin: z.string(), token: z.string() }).safeParse(raw)
    if (!r.success) return ack?.({ error: 'gone' })
    const x = resumeGame(r.data.role, r.data.pin, r.data.token, socket.id)
    if ('error' in x) return ack?.({ error: 'gone' })
    ack?.({ ok: true })
  })
  socket.on('host:next', () => { const g = hostGame(socket); if (g) next(g) })
  socket.on('host:skip', () => { const g = hostGame(socket); if (g) reveal(g) })
  socket.on('player:answer', raw => {
    const r = AnswerPayload.safeParse(raw)
    const x = playerOf(socket)
    if (!r.success || !x) return
    answerGame(x.g, x.p, r.data.choice, r.data.typed)
  })
  socket.on('disconnect', () => { const x = playerOf(socket); if (x) { x.p.online = false; push(x.g) } })
})

// ---------- static frontend (production) ----------
const dist = path.resolve('dist')
if (fs.existsSync(dist)) {
  app.use(express.static(dist))
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')))
}
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  QUIZVERSE is running on port ${PORT}\n  Host:    http://localhost:${PORT}/host`)
  const ips = lanAddresses()
  if (!ips.length) console.log('  No LAN interface found. Connect to Wi-Fi and restart.')
  for (const ip of ips) console.log(`  Players: http://${ip}:${PORT}/join`)
  if (!fs.existsSync(dist)) console.log('  (dev mode: open the Vite URL, port 5173, instead)\n')
})

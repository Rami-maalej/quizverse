import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { io, type Socket } from 'socket.io-client'
import type { GameState } from '../src/types.ts'

const PORT = 4314
const BASE = `http://127.0.0.1:${PORT}`
const dir = mkdtempSync(join(tmpdir(), 'qv-types-'))
const DB = join(dir, 'quizverse.db')
let child: ChildProcess
const sockets: Socket[] = []
const get = (p: string) => fetch(BASE + p)
const post = (p: string, body: unknown) => fetch(BASE + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})
const ack = <T>(s: Socket, event: string, payload: unknown) => new Promise<T>((resolve, reject) => {
  s.emit(event, payload, (r: T & { error?: string }) => r?.error ? reject(new Error(r.error)) : resolve(r))
})
const waitPhase = (s: Socket, phase: GameState['phase']) => new Promise<void>((resolve, reject) => {
  const t = setTimeout(() => { s.off('state', on); reject(new Error(`no ${phase}`)) }, 5000)
  const on = (x: GameState) => { if (x.phase === phase) { clearTimeout(t); s.off('state', on); resolve() } }
  s.on('state', on)
})

after(() => { for (const s of sockets) s.close(); child?.kill(); rmSync(dir, { recursive: true, force: true }) })

test('quiz, poll, typed and untimed questions all play through', async () => {
  child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(PORT), DB_PATH: DB }, stdio: 'ignore',
  })
  for (let i = 0; i < 100; i++) {
    try { if ((await get('/api/info')).ok) break } catch { /* waiting */ }
    await new Promise(r => setTimeout(r, 100))
  }
  const created = await post('/api/quizzes', {
    title: 'Mixed types', mode: 'speed', professor: 'Dr. A',
    questions: [
      { text: 'Q1', options: ['a', 'b'], correct: 0, limit: 10, type: 'quiz', points: 2000, timer: true },
      { text: 'Q2', options: ['yes', 'no'], correct: null, limit: 10, type: 'poll', points: 0, timer: true },
      { text: 'Q3', options: ['', ''], correct: null, limit: 10, type: 'type', points: 1000, timer: false, typedAnswer: 'Paris' },
      { text: 'Q4', options: ['x', 'y'], correct: 1, limit: 10, type: 'quiz', points: 1000, timer: false },
    ],
  })
  assert.equal(created.status, 200)
  const { id } = await created.json() as { id: number }

  const host = io(BASE, { transports: ['websocket'] })
  const player = io(BASE, { transports: ['websocket'] })
  sockets.push(host, player)
  await Promise.all([new Promise<void>(r => host.on('connect', r)), new Promise<void>(r => player.on('connect', r))])
  const game = await ack<{ pin: string }>(host, 'host:create', { quizId: id })
  await ack(player, 'player:join', { pin: game.pin, name: 'Tester' })

  const answers = [{ choice: 0 }, {}, { typed: 'paris' }, { choice: 1 }] // poll needs no answer payload
  for (const answer of answers) {
    const q = waitPhase(player, 'question')
    host.emit('host:next')
    await q
    const revealed = waitPhase(player, 'reveal')
    player.emit('player:answer', answer)
    await revealed
  }
  const final = waitPhase(host, 'final')
  host.emit('host:next')
  await final

  const report = await (await get(`/api/reports/${game.pin}`)).json() as {
    rows: Array<{ question_index: number; correct: boolean; points: number }>
  }
  assert.equal(report.rows.length, 4)
  assert.deepEqual(report.rows.map(r => r.correct), [true, false, true, true])
  assert.ok(report.rows[0].points > 1000)
  assert.equal(report.rows[1].points, 0)
  assert.equal(report.rows[2].points, 1000)
  assert.equal(report.rows[3].points, 1050) // 1000 + streak bonus from Q3
})

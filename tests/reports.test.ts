import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { io, type Socket } from 'socket.io-client'
import type { GameState } from '../src/types.ts'

const PORT = 4313
const BASE = `http://127.0.0.1:${PORT}`
const dir = mkdtempSync(join(tmpdir(), 'qv-report-'))
const DB = join(dir, 'quizverse.db')
let child: ChildProcess
const sockets: Socket[] = []

const get = (p: string) => fetch(BASE + p)
const start = async () => {
  child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(PORT), DB_PATH: DB }, stdio: 'ignore',
  })
  for (let i = 0; i < 100; i++) {
    try { if ((await get('/api/info')).ok) return } catch { /* waiting */ }
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error('test server did not start')
}
const ack = <T>(socket: Socket, event: string, payload: unknown) =>
  new Promise<T>((resolve, reject) => {
    socket.emit(event, payload, (r: T & { error?: string }) => r?.error ? reject(new Error(r.error)) : resolve(r))
  })
const waitPhase = (socket: Socket, phase: GameState['phase']) =>
  new Promise<GameState>((resolve, reject) => {
    const timer = setTimeout(() => { socket.off('state', on); reject(new Error(`no ${phase}`)) }, 5000)
    const on = (s: GameState) => { if (s.phase === phase) { clearTimeout(timer); socket.off('state', on); resolve(s) } }
    socket.on('state', on)
  })

after(() => {
  for (const s of sockets) s.close()
  child?.kill()
  rmSync(dir, { recursive: true, force: true })
})

test('answers are persisted and reports survive a server restart', async () => {
  await start()
  const host = io(BASE, { transports: ['websocket'] })
  const player = io(BASE, { transports: ['websocket'] })
  sockets.push(host, player)
  await Promise.all([new Promise<void>(r => host.on('connect', r)), new Promise<void>(r => player.on('connect', r))])

  const created = await ack<{ pin: string; token: string }>(host, 'host:create', { quizId: 1 })
  await ack(player, 'player:join', { pin: created.pin, name: 'Alice' })
  const question = waitPhase(player, 'question')
  host.emit('host:next')
  await question
  const reveal = waitPhase(player, 'reveal')
  player.emit('player:answer', { choice: 1 }) // seeded first answer: Saturn
  await reveal
  const final = waitPhase(host, 'final')
  for (let i = 0; i < 3; i++) { // seeded quiz has 4 questions
    const nextQuestion = waitPhase(player, 'question')
    host.emit('host:next')
    await nextQuestion
    const nextReveal = waitPhase(player, 'reveal')
    host.emit('host:skip')
    await nextReveal
  }
  host.emit('host:next')
  await final

  const report = await (await get(`/api/reports/${created.pin}`)).json() as {
    title: string; professor: string
    rows: Array<{ name: string; choice: number; correct: boolean; points: number }>
  }
  assert.equal(report.title, 'Warm-up: General Knowledge')
  assert.ok(report.rows.length >= 1)
  assert.equal(report.rows[0].name, 'Alice')
  assert.equal(report.rows[0].correct, true)
  assert.ok(report.rows[0].points > 0)

  const empty = await (await get('/api/reports/999999')).json() as { rows: unknown[] }
  assert.deepEqual(empty.rows, [])

  const csv = await (await get(`/api/reports.csv?pin=${created.pin}`)).text()
  assert.match(csv, /^pin,question,player,choice,typed,correct,points/)

  child.kill()
  await new Promise(r => setTimeout(r, 500))
  await start()
  const again = await (await get(`/api/reports/${created.pin}`)).json() as { rows: unknown[] }
  assert.ok(again.rows.length >= 1)
})

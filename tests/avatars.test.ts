import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { io, type Socket } from 'socket.io-client'
import type { GameState } from '../src/types.ts'

const PORT = 4315
const BASE = `http://127.0.0.1:${PORT}`
const dir = mkdtempSync(join(tmpdir(), 'qv-avatar-'))
const DB = join(dir, 'quizverse.db')
let child: ChildProcess
const sockets: Socket[] = []
const get = (p: string) => fetch(BASE + p)
const ack = <T>(s: Socket, event: string, payload: unknown) => new Promise<T>((resolve, reject) => {
  s.emit(event, payload, (r: T & { error?: string }) => r?.error ? reject(new Error(r.error)) : resolve(r))
})

after(() => { for (const s of sockets) s.close(); child?.kill(); rmSync(dir, { recursive: true, force: true }) })

test('players choose an avatar and it reaches every view', async () => {
  child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(PORT), DB_PATH: DB }, stdio: 'ignore',
  })
  for (let i = 0; i < 100; i++) {
    try { if ((await get('/api/info')).ok) break } catch { /* waiting */ }
    await new Promise(r => setTimeout(r, 100))
  }
  const host = io(BASE, { transports: ['websocket'] })
  const player = io(BASE, { transports: ['websocket'] })
  sockets.push(host, player)
  await Promise.all([new Promise<void>(r => host.on('connect', r)), new Promise<void>(r => player.on('connect', r))])
  const game = await ack<{ pin: string }>(host, 'host:create', { quizId: 1 })

  const state = new Promise<GameState>((resolve, reject) => {
    const t = setTimeout(() => { host.off('state', on); reject(new Error('no state')) }, 5000)
    const on = (s: GameState) => { if (s.players.length) { clearTimeout(t); host.off('state', on); resolve(s) } }
    host.on('state', on)
  })
  await ack(player, 'player:join', { pin: game.pin, name: 'Avatar Kid', avatar: 7 })
  const hostView = await state
  assert.equal(hostView.players[0].avatar, 7)

  const playerState = new Promise<GameState>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('no state')), 5000)
    player.on('state', s => { if (s.role === 'player' && s.me) { clearTimeout(t); resolve(s) } })
  })
  player.emit('resume', { role: 'player', pin: game.pin, token: 'bad' })
  // trigger a fresh state through a host action instead of relying on resume ack
  host.emit('host:next')
  const pv = await playerState
  assert.equal(pv.me?.avatar, 7)
  assert.equal(pv.players[0].avatar, 7)
})

test('out-of-range avatar ids are rejected', async () => {
  const player = io(BASE, { transports: ['websocket'] })
  sockets.push(player)
  await new Promise<void>(r => player.on('connect', r))
  const quizzes = await (await get('/api/quizzes')).json() as Array<{ id: number }>
  const host = io(BASE, { transports: ['websocket'] })
  sockets.push(host)
  await new Promise<void>(r => host.on('connect', r))
  const game = await ack<{ pin: string }>(host, 'host:create', { quizId: quizzes[0].id })
  await assert.rejects(() => ack(player, 'player:join', { pin: game.pin, name: 'Bad', avatar: 99 }), /avatar/)
})

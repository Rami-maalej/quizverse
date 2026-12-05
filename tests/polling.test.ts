import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 4316
const BASE = `http://127.0.0.1:${PORT}`
const dir = mkdtempSync(join(tmpdir(), 'qv-poll-'))
const DB = join(dir, 'quizverse.db')
let child: ChildProcess
const get = (p: string) => fetch(BASE + p)
const post = (p: string, body: unknown) => fetch(BASE + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})
const action = async (event: string, payload: unknown, token = '') =>
  post('/api/action', { event, payload, token })

after(() => { child?.kill(); rmSync(dir, { recursive: true, force: true }) })

test('polling transport plays a full game without websockets', async () => {
  child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(PORT), DB_PATH: DB }, stdio: 'ignore',
  })
  for (let i = 0; i < 100; i++) {
    try { if ((await get('/api/info')).ok) break } catch { /* waiting */ }
    await new Promise(r => setTimeout(r, 100))
  }

  const created = await (await action('host:create', { quizId: 1 })).json() as { pin: string; token: string }
  assert.ok(created.pin && created.token)
  const joined = await (await action('player:join', { pin: created.pin, name: 'Poller', avatar: 3 })).json() as { pin: string; token: string }
  assert.ok(joined.token)

  const poll = async (role: string, token: string) =>
    (await get(`/api/poll?role=${role}&pin=${created.pin}&token=${token}`)).json() as any

  let state = await poll('host', created.token)
  assert.equal(state.phase, 'lobby')
  assert.equal(state.players[0].avatar, 3)

  await action('host:next', {}, created.token)
  state = await poll('player', joined.token)
  assert.equal(state.phase, 'question')
  assert.equal(state.me.name, 'Poller')
  assert.equal(state.me.avatar, 3)

  await action('player:answer', { choice: 1 }, joined.token)
  state = await poll('player', joined.token)
  assert.equal(state.phase, 'reveal')
  assert.equal(state.me.correct, true)
  assert.ok(state.me.gained > 0)

  const bad = await get(`/api/poll?role=host&pin=${created.pin}&token=wrong`)
  assert.equal(bad.status, 404)
})

import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 4311
const BASE = `http://127.0.0.1:${PORT}`
const dir = mkdtempSync(join(tmpdir(), 'qv-test-'))
const DB = join(dir, 'quizverse.db')
let child: ChildProcess

const post = (path: string, body: unknown) =>
  fetch(BASE + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const get = (path: string) => fetch(BASE + path)

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await get('/api/info')
      if (r.ok) return
    } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error('test server did not start')
}

before(async () => {
  child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(PORT), DB_PATH: DB },
    stdio: 'ignore',
  })
  await waitForServer()
})

after(async () => {
  child?.kill()
  rmSync(dir, { recursive: true, force: true })
})

test('quizzes carry professor metadata and legacy quizzes remain visible', async () => {
  const quiz = {
    title: 'Dr A quiz', mode: 'speed', professor: 'Dr. A',
    questions: [{ text: 'Q?', options: ['a', 'b'], correct: 0, limit: 20 }],
  }
  const r = await post('/api/quizzes', quiz)
  assert.equal(r.status, 200)
  const other = await post('/api/quizzes', { ...quiz, title: 'Unassigned quiz', professor: '' })
  assert.equal(other.status, 200)
  const list = await (await get('/api/quizzes')).json() as Array<{ title: string; professor: string }>
  assert.equal(list.find(q => q.title === 'Dr A quiz')?.professor, 'Dr. A')
  assert.equal(list.find(q => q.title === 'Unassigned quiz')?.professor, '')
  assert.ok(list.some(q => q.title === 'Warm-up: General Knowledge' && q.professor === ''))
})

test('question bank accepts typed-answer questions without options', async () => {
  const r = await post('/api/question-bank', {
    professor: 'Dr. A',
    question: { text: 'Capital?', options: [], correct: null, limit: 20, type: 'type', points: 1000, timer: true, typedAnswer: 'Paris' },
  })
  assert.equal(r.status, 200)
  const list = await (await get('/api/question-bank')).json() as Array<{ question: { typedAnswer?: string; correct: number | null } }>
  const entry = list.find(x => x.question.typedAnswer === 'Paris')
  assert.ok(entry)
  assert.equal(entry.question.correct, null)
})

test('question bank CRUD is professor tagged', async () => {
  const q = { text: 'Bank Q', options: ['a', 'b'], correct: 0, limit: 15 }
  const r = await post('/api/question-bank', { professor: 'Dr. A', question: q })
  assert.equal(r.status, 200)
  const { id } = await r.json() as { id: number }
  const list = await (await get('/api/question-bank')).json() as Array<{ professor: string; question: { text: string } }>
  assert.ok(list.some(x => x.id === id && x.professor === 'Dr. A' && x.question.text === 'Bank Q'))
  const del = await fetch(`${BASE}/api/question-bank/${id}`, { method: 'DELETE' })
  assert.equal(del.status, 200)
  const after = await (await get('/api/question-bank')).json() as Array<{ id: number }>
  assert.ok(!after.some(x => x.id === id))
})

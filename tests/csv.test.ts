import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PORT = 4312
const BASE = `http://127.0.0.1:${PORT}`
const dir = mkdtempSync(join(tmpdir(), 'qv-csv-'))
const DB = join(dir, 'quizverse.db')
let child: ChildProcess

const get = (p: string) => fetch(BASE + p)
const post = (p: string, body: unknown) => fetch(BASE + p, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})

test('CSV import previews quoted options and export emits the pinned header', async (t) => {
  child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    cwd: process.cwd(), env: { ...process.env, PORT: String(PORT), DB_PATH: DB }, stdio: 'ignore',
  })
  t.after(async () => { child?.kill(); rmSync(dir, { recursive: true, force: true }) })
  for (let i = 0; i < 100; i++) {
    try { if ((await get('/api/info')).ok) break } catch { /* waiting */ }
    await new Promise(r => setTimeout(r, 100))
  }

  const csv = 'question,option1,option2,correct,seconds,points\n"Pick ""A"", please","hello, world",other,0,20,1000'
  const r = await post('/api/quizzes/import', { csv })
  assert.equal(r.status, 200)
  const body = await r.json() as { quiz: { title: string; questions: Array<{ text: string; options: string[]; points: number }> } }
  assert.equal(body.quiz.questions[0].text, 'Pick "A", please')
  assert.equal(body.quiz.questions[0].options[0], 'hello, world')
  assert.equal(body.quiz.questions[0].points, 1000)

  const bad = await post('/api/quizzes/import', { csv: 'foo,bar\na,b' })
  assert.equal(bad.status, 400)
  const err = await bad.json() as { error: string }
  assert.match(err.error, /question/)

  const exported = await get('/api/quizzes/1/export.csv')
  assert.equal(exported.status, 200)
  const text = await exported.text()
  assert.equal(text.split('\n')[0], 'question,option1,option2,option3,option4,correct,seconds,points,type,typedAnswer')
})

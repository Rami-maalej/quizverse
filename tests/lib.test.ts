import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeQuestion, parseQuizCsv, serializeQuizCsv, scoreAnswer } from '../server/lib.ts'

test('normalizeQuestion fills legacy defaults', () => {
  const q = normalizeQuestion({ text: 'x', options: ['a', 'b'], correct: 0, limit: 20 })
  assert.equal(q.type, 'quiz')
  assert.equal(q.points, 1000)
  assert.equal(q.timer, true)
  assert.equal(q.correct, 0)
})

test('normalizeQuestion keeps poll with no correct answer', () => {
  const q = normalizeQuestion({ text: 'Poll?', options: ['yes', 'no'], correct: null, limit: 15, type: 'poll', points: 0 })
  assert.equal(q.type, 'poll')
  assert.equal(q.correct, null)
  assert.equal(q.points, 0)
})

test('normalizeQuestion preserves null correct for typed answers', () => {
  const q = normalizeQuestion({ text: 'Capital of France?', options: [], correct: null, limit: 20, type: 'type', points: 1000, typedAnswer: 'Paris' })
  assert.equal(q.correct, null)
  assert.equal(q.typedAnswer, 'Paris')
  const csv = serializeQuizCsv({ title: 'x', questions: [q] })
  const line = csv.split('\n')[1]
  assert.equal(line.split(',')[4], '') // correct column blank
})

test('CSV round-trips quoted commas and newlines', () => {
  const quiz = {
    title: 'Sample',
    questions: [normalizeQuestion({
      text: 'Pick "A", please',
      options: ['hello, world', 'line one\nline two', 'c', 'd'],
      correct: 0,
      limit: 20,
      type: 'quiz',
      points: 1000,
      timer: true,
    })],
  }
  const csv = serializeQuizCsv(quiz)
  const parsed = parseQuizCsv(csv)
  assert.equal(parsed.title, 'Imported quiz') // the pinned header has no title column
  assert.equal(parseQuizCsv(`title,question,option1,option2\nSample,Q,a,b`).title, 'Sample')
  assert.equal(parsed.questions[0].text, 'Pick "A", please')
  assert.equal(parsed.questions[0].options[0], 'hello, world')
  assert.equal(parsed.questions[0].options[1], 'line one\nline two')
})

test('Kahoot spreadsheet headers import with answers and 1-based correct positions', () => {
  const csv = [
    'Question,Answer 1,Answer 2,Answer 3,Answer 4,Time limit (sec),Correct answer(s)',
    'What is the capital of France?,Paris,Rome,Madrid,Berlin,20,1',
    'How many legs does a spider have?,6,10,8,4,20,3',
  ].join('\n')
  const parsed = parseQuizCsv(csv)
  assert.equal(parsed.questions.length, 2)
  assert.deepEqual(parsed.questions[0].options, ['Paris', 'Rome', 'Madrid', 'Berlin'])
  assert.equal(parsed.questions[0].correct, 0)
  assert.equal(parsed.questions[0].limit, 20)
  assert.deepEqual(parsed.questions[1].options, ['6', '10', '8', '4'])
  assert.equal(parsed.questions[1].correct, 2)
})

test('headerless Kahoot rows import seconds and correct position', () => {
  const parsed = parseQuizCsv('How many legs does a spider have?,6,10,8,4,20,3')
  assert.deepEqual(parsed.questions[0].options, ['6', '10', '8', '4'])
  assert.equal(parsed.questions[0].correct, 2)
  assert.equal(parsed.questions[0].limit, 20)
})

test('CSV rejects a missing question column', () => {
  assert.throws(() => parseQuizCsv('foo,bar\na,b'), /question/)
})

test('scoreAnswer keeps the legacy speed and accuracy values', () => {
  const q = normalizeQuestion({ text: 'x', options: ['a', 'b'], correct: 0, limit: 20 })
  assert.equal(scoreAnswer(q, true, 1, 0, 'speed'), 1000)
  assert.equal(scoreAnswer(q, true, 0.5, 2, 'speed'), 750 + 100)
  assert.equal(scoreAnswer(q, true, 0, 0, 'accuracy'), 1000)
  assert.equal(scoreAnswer(q, false, 1, 0, 'speed'), 0)
})

test('scoreAnswer gives zero for polls and zero-point questions', () => {
  const poll = normalizeQuestion({ text: 'p', options: ['a', 'b'], correct: null, limit: 20, type: 'poll', points: 0 })
  const zero = normalizeQuestion({ text: 'z', options: ['a', 'b'], correct: 0, limit: 20, points: 0 })
  assert.equal(scoreAnswer(poll, true, 1, 5, 'speed'), 0)
  assert.equal(scoreAnswer(zero, true, 1, 5, 'speed'), 0)
})

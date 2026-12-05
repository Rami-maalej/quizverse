import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCsvPreviewLocal } from '../src/localCsv.ts'

test('Kahoot CSV parses into questions entirely in the browser engine logic', () => {
  const csv = [
    'Question,Answer 1,Answer 2,Answer 3,Answer 4,Time limit (sec),Correct answer(s)',
    'What is the capital of France?,Paris,Rome,Madrid,Berlin,20,1',
    'How many legs does a spider have?,6,10,8,4,20,3',
  ].join('\n')
  const quiz = parseCsvPreviewLocal(csv)
  assert.equal(quiz.questions.length, 2)
  assert.deepEqual(quiz.questions[0].options, ['Paris', 'Rome', 'Madrid', 'Berlin'])
  assert.equal(quiz.questions[0].correct, 0)
  assert.equal(quiz.questions[1].correct, 2)
})

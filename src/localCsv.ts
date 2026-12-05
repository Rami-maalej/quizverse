import { parseQuizCsv } from './quizTypes.ts'
import type { Mode, Question } from './quizTypes.ts'

/** Parse a Kahoot/Quizverse CSV entirely in the browser (no server round-trip). */
export function parseCsvPreviewLocal(csv: string): { title: string; mode: Mode; questions: Question[] } {
  const parsed = parseQuizCsv(csv)
  return { title: parsed.title, mode: 'speed', questions: parsed.questions }
}

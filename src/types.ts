export type Mode = 'speed' | 'accuracy'
export type QuestionType = 'quiz' | 'truefalse' | 'poll' | 'type'

export type Question = {
  text: string
  options: string[]
  correct: number | null
  limit: number
  type: QuestionType
  points: 0 | 1000 | 2000
  timer: boolean
  typedAnswer?: string
}
export type Quiz = { id: number; title: string; mode: Mode; professor: string; questions: Question[] }
export type QuizSummary = { id: number; title: string; mode: Mode; professor: string; count: number }
export type ResultRow = { id: number; pin: string; quiz_id: number; title: string | null; professor: string | null; name: string; score: number; created_at: string }
export type AnswerRow = {
  id: number; pin: string; question_index: number; name: string
  choice: number | null; typed: string | null; correct: boolean; points: number
}

export type PlayerView = { name: string; avatar: number; score: number; online: boolean }
export type GameState = {
  role: 'host' | 'player'
  pin: string
  phase: 'lobby' | 'question' | 'reveal' | 'final'
  now: number
  title: string
  mode: Mode
  questionType: QuestionType
  pointsAllowed: 0 | 1000 | 2000
  players: PlayerView[]
  answered: number
  q: { index: number; total: number; text: string; options: string[]; limit: number; endsAt: number; timed: boolean } | null
  reveal: { correct: number | null; counts: number[] } | null
  me?: { name: string; avatar: number; score: number; rank: number; answered: number | null; correct: boolean; gained: number; streak: number }
}

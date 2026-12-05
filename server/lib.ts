export type QuestionType = 'quiz' | 'truefalse' | 'poll' | 'type'
export type Mode = 'speed' | 'accuracy'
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

const TYPES: QuestionType[] = ['quiz', 'truefalse', 'poll', 'type']
const POINTS: number[] = [0, 1000, 2000]

const asObject = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}

/** Fill defaults so questions authored before the professor-workspace update keep working. */
export function normalizeQuestion(raw: unknown): Question {
  const r = asObject(raw)
  const type: QuestionType = TYPES.includes(r.type as QuestionType) ? (r.type as QuestionType) : 'quiz'
  const points = POINTS.includes(Number(r.points)) ? (Number(r.points) as 0 | 1000 | 2000) : 1000
  const options = Array.isArray(r.options)
    ? r.options.slice(0, 4).map(o => String(o ?? ''))
    : ['', '']
  const limit = Number.isFinite(Number(r.limit)) ? Math.min(60, Math.max(5, Number(r.limit))) : 20
  return {
    text: String(r.text ?? '').slice(0, 200),
    options,
    correct: type === 'poll' || type === 'type' ? null : typeof r.correct === 'number' ? r.correct : 0,
    limit,
    type,
    points,
    timer: r.timer !== false,
    ...(typeof r.typedAnswer === 'string' ? { typedAnswer: r.typedAnswer } : {}),
  }
}

/** RFC4180-style field parser: quoted commas, quotes and newlines. */
function parseCsvRows(csv: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i]
    if (quoted) {
      if (c === '"' && csv[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
      continue
    }
    if (c === '"') quoted = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (c !== '\r') field += c
  }
  if (field.length || row.length) { row.push(field); rows.push(row) }
  return rows.filter(r => r.some(cell => cell.trim() !== ''))
}

const CSV_HEADER = 'question,option1,option2,option3,option4,correct,seconds,points,type,typedAnswer'

/** Resolve a correct answer given as a 0/1-based index or as answer text. */
function resolveCorrect(raw: string, options: string[], oneBased: boolean): number | null {
  const value = raw.trim()
  if (!value) return null
  const n = Number(value)
  if (Number.isInteger(n)) {
    const i = oneBased ? n - 1 : n
    return i >= 0 && i < options.length ? i : 0
  }
  const found = options.findIndex(o => o.trim().toLowerCase() === value.toLowerCase())
  return found >= 0 ? found : 0
}

export function parseQuizCsv(csv: string): { title: string; questions: Question[] } {
  const rows = parseCsvRows(csv)
  if (!rows.length) throw new Error('CSV is empty')
  const head = rows[0].map(h => h.trim().toLowerCase().replace(/\s+/g, ' '))
  const hasHeader = head.some(h => /^(question|prompt|answer\s*\d+|option\s*\d+|correct|time|seconds|points|type)/.test(h))
  const find = (...needles: string[]) => head.findIndex(h => needles.some(n => h.includes(n)))
  const get = (row: string[], ...needles: string[]) => {
    const i = find(...needles)
    return i >= 0 ? (row[i] ?? '').trim() : ''
  }
  const answerCol = (n: number) => head.findIndex(h => {
    const compact = h.replace(/\s/g, '')
    return compact.startsWith(`answer${n}`) || compact.startsWith(`option${n}`)
  })
  const title = hasHeader ? (get(rows[1] ?? [], 'title') || 'Imported quiz') : 'Imported quiz'
  const data = hasHeader ? rows.slice(1) : rows

  const questions = data.map(row => {
    const typeRaw = get(row, 'type')
    const type: QuestionType = TYPES.includes(typeRaw as QuestionType) ? (typeRaw as QuestionType) : 'quiz'
    let text: string
    let options: string[]
    let correct: number | null
    let limit: number | string
    let points: number | string

    if (hasHeader) {
      text = get(row, 'question', 'prompt')
      options = [1, 2, 3, 4].map(n => {
        const i = answerCol(n)
        return i >= 0 ? (row[i] ?? '').trim() : ''
      }).filter(o => o !== '')
      const correctRaw = get(row, 'correct')
      const kahootStyle = find('correct answer') >= 0
      correct = type === 'poll' || correctRaw === '' ? null : resolveCorrect(correctRaw, options, kahootStyle)
      limit = get(row, 'seconds', 'time') || 20
      points = get(row, 'points') || 1000
    } else {
      // Kahoot-style headerless row: question, answer1..answerN, seconds, correct (1-based index or answer text)
      text = (row[0] ?? '').trim()
      const last = (row[row.length - 1] ?? '').trim()
      const second = (row[row.length - 2] ?? '').trim()
      const hasSeconds = Number.isFinite(Number(second)) && Number(second) > 0
      options = row.slice(1, hasSeconds ? -2 : -1).map(o => o.trim()).filter(Boolean).slice(0, 4)
      correct = resolveCorrect(last, options, true)
      limit = hasSeconds ? Number(second) : 20
      points = 1000
    }

    if (!text || options.length < 2) throw new Error('Each CSV row needs a question and at least two answers')
    return normalizeQuestion({
      text, options, correct, limit, points, type,
      timer: true,
      typedAnswer: get(row, 'typedanswer', 'typed answer'),
    })
  })
  if (!questions.length) throw new Error('CSV has no questions')
  return { title, questions }
}

const csvCell = (value: string | number | null | undefined): string => {
  const s = value == null ? '' : String(value)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function serializeQuizCsv(quiz: { title: string; questions: Question[] }): string {
  const lines = [CSV_HEADER]
  for (const q of quiz.questions) {
    const options = [0, 1, 2, 3].map(i => csvCell(q.options[i] ?? ''))
    lines.push([
      csvCell(q.text), ...options,
      csvCell(q.correct), csvCell(q.limit), csvCell(q.points),
      csvCell(q.type), csvCell(q.typedAnswer),
    ].join(','))
  }
  return lines.join('\n') + '\n'
}

export function scoreAnswer(
  q: Question,
  correct: boolean,
  remainingFraction: number,
  streak: number,
  mode: Mode,
): number {
  if (!correct || q.type === 'poll' || q.points === 0) return 0
  if (mode === 'accuracy') return q.points
  const left = Math.min(1, Math.max(0, remainingFraction))
  return Math.round(q.points * (0.5 + 0.5 * left)) + Math.min(Math.max(0, streak), 5) * 50
}

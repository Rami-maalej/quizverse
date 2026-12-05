import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, Download, FileText, Plus, Trash2 } from 'lucide-react'
import { api, downloadCsv, parseCsvPreview } from '../lib'
import { serializeQuizCsv } from '../../server/lib.ts'
import { Btn, Label, SHAPES, Shell } from './ui'
import type { Mode, Question, QuestionType, Quiz } from '../types'

const emptyQuestion = (): Question => ({
  text: '', options: ['', '', '', ''], correct: 0, limit: 20,
  type: 'quiz', points: 1000, timer: true,
})
const emptyQuiz = (): Quiz => ({ id: 0, title: '', mode: 'speed', professor: '', questions: [emptyQuestion()] })
const TYPES: { value: QuestionType; label: string }[] = [
  { value: 'quiz', label: 'Quiz' },
  { value: 'truefalse', label: 'True / false' },
  { value: 'poll', label: 'Poll' },
  { value: 'type', label: 'Type answer' },
]

type BankItem = { id: number; professor: string; question: Question }

export function QuizEditor({ id, professor, onDone }: { id: number | null; professor: string; onDone: () => void }) {
  const [quiz, setQuiz] = useState<Quiz>(emptyQuiz)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [bank, setBank] = useState<BankItem[]>([])
  const [bankChoice, setBankChoice] = useState('')
  const [importedCount, setImportedCount] = useState<number | null>(null)
  const [importError, setImportError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const loadBank = () => api<BankItem[]>('/api/question-bank').then(setBank).catch(() => {})
  useEffect(() => {
    setImportedCount(null)
    if (id === null) setQuiz({ ...emptyQuiz(), professor })
    else api<Quiz>(`/api/quizzes/${id}`).then(setQuiz).catch(e => setError(e.message))
    loadBank()
  }, [id, professor])

  const patch = (fn: (q: Quiz) => Quiz) => setQuiz(q => fn(q))
  const setQuestion = (qi: number, fn: (q: Question) => Question) =>
    patch(q => ({ ...q, questions: q.questions.map((x, i) => (i === qi ? fn(x) : x)) }))
  const removeQuestion = (qi: number) => patch(q => ({ ...q, questions: q.questions.filter((_, i) => i !== qi) }))
  const removeOption = (qi: number, oi: number) => setQuestion(qi, q => ({
    ...q,
    options: q.options.filter((_, i) => i !== oi),
    correct: oi === q.correct ? 0 : oi < (q.correct ?? 0) ? (q.correct ?? 0) - 1 : (q.correct ?? 0),
  }))
  const changeType = (qi: number, type: QuestionType) => setQuestion(qi, q => ({
    ...q,
    type,
    options: type === 'truefalse' ? ['True', 'False'] : q.options.length >= 2 ? q.options : ['', ''],
    correct: type === 'poll' || type === 'type' ? null : Math.min(q.correct ?? 0, 1),
    points: type === 'poll' ? 0 : (q.points || 1000),
  }))

  const payload = () => ({
    title: quiz.title.trim(), mode: quiz.mode, professor: id === null ? professor : quiz.professor,
    questions: quiz.questions.map(q => ({
      ...q,
      text: q.text.trim(),
      options: q.type === 'type' ? ['Typed answer', ''] : q.options.map(o => o.trim()),
      correct: q.type === 'poll' || q.type === 'type' ? null : q.correct,
      points: q.type === 'poll' ? 0 : q.points,
      typedAnswer: q.type === 'type' ? q.typedAnswer?.trim() : undefined,
    })),
  })

  const save = async () => {
    if (!quiz.title.trim()) return setError('Give the quiz a name.')
    if (!quiz.questions.length) return setError('Add at least one question.')
    if (quiz.questions.some(q => !q.text.trim())) return setError('Every question needs text.')
    if (quiz.questions.some(q => q.type !== 'type' && (q.options.length < 2 || q.options.some(o => !o.trim()))))
      return setError('Fill in at least two answers for every question.')
    if (quiz.questions.some(q => q.type === 'type' && !q.typedAnswer?.trim()))
      return setError('Type the expected answer for every typed question.')
    if (quiz.questions.some(q => (q.type === 'quiz' || q.type === 'truefalse') && (q.correct ?? -1) >= q.options.length))
      return setError('Mark a correct answer for every question.')
    setError(''); setSaving(true)
    try {
      await api(id === null ? '/api/quizzes' : `/api/quizzes/${id}`, {
        method: id === null ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload()),
      })
      onDone()
    } catch (e) { setError((e as Error).message); setSaving(false) }
  }

  const saveToBank = async (q: Question) => {
    try {
      await api('/api/question-bank', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ professor: quiz.professor || professor, question: q }),
      })
      loadBank()
    } catch (e) { setError((e as Error).message) }
  }
  const addFromBank = () => {
    const item = bank.find(b => String(b.id) === bankChoice)
    if (item) { patch(q => ({ ...q, questions: [...q.questions, { ...item.question }] })); setBankChoice('') }
  }
  const doImport = async (text: string) => {
    setImportError('')
    setError('')
    try {
      const parsed = await parseCsvPreview(text)
      patch(q => ({ ...q, title: parsed.title, questions: parsed.questions }))
      setImportedCount(parsed.questions.length)
    } catch (e) { setImportError((e as Error).message) }
  }
  const exportCsv = async () => {
    const name = `${quiz.title.trim() || 'quiz'}.csv`
    if (id === null) {
      downloadCsv(name, serializeQuizCsv({ title: quiz.title.trim() || 'quiz', questions: quiz.questions }))
      return
    }
    const r = await fetch(`/api/quizzes/${id}/export.csv`)
    if (r.ok) downloadCsv(name, await r.text())
    else setImportError('Export failed')
  }

  return (
    <Shell>
      <div className="mx-auto w-full max-w-3xl">
        <button onClick={onDone} className="mb-5 inline-flex items-center gap-2 font-bold text-white/80 hover:text-white"><ArrowLeft size={20} /> All quizzes</button>
        <h1 className="mb-6 text-4xl font-black text-white sm:text-5xl">{id === null ? 'New quiz' : 'Edit quiz'}</h1>
        <div className="qv-card space-y-8">
          <div>
            <Label>Quiz name</Label>
            <input className="qv-input" maxLength={80} placeholder="e.g. Solar system" value={quiz.title} onChange={e => patch(q => ({ ...q, title: e.target.value }))} />
          </div>

          <div>
            <Label>Scoring</Label>
            <div className="flex flex-col gap-3 sm:flex-row">
              {(['speed', 'accuracy'] as Mode[]).map(m => (
                <button key={m} onClick={() => patch(q => ({ ...q, mode: m }))}
                  className={`flex-1 rounded-2xl border-[3px] p-4 text-left ${quiz.mode === m ? 'border-stage bg-stage/5' : 'border-silver'}`}>
                  <b className="block text-lg">{m === 'speed' ? 'Classic' : 'Accuracy'}</b>
                  <span className="text-sm font-semibold text-ink/60">{m === 'speed' ? 'Faster correct answers earn more points.' : 'Every correct answer earns full points.'}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-5">
            {quiz.questions.map((q, qi) => (
              <div key={qi} className="rounded-2xl border-[3px] border-silver p-4 sm:p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <b className="text-lg">Question {qi + 1}</b>
                  <div className="flex gap-2">
                    <button onClick={() => saveToBank(q)} className="text-sm font-extrabold text-stage">Save to bank</button>
                    <button aria-label="Remove question" onClick={() => removeQuestion(qi)}
                      className="rounded-full p-2 text-ink/40 hover:bg-triangle/10 hover:text-triangle"><Trash2 size={20} /></button>
                  </div>
                </div>
                <Label>Question type</Label>
                <div className="mb-4 flex flex-wrap gap-2">
                  {TYPES.map(t => (
                    <button key={t.value} onClick={() => changeType(qi, t.value)}
                      className={`rounded-xl border-2 px-3 py-2 text-sm font-bold ${q.type === t.value ? 'border-stage bg-stage/10 text-stage' : 'border-silver text-ink/60'}`}>{t.label}</button>
                  ))}
                </div>
                <Label>Question</Label>
                <input className="qv-input" maxLength={200} placeholder="Type your question" value={q.text}
                  onChange={e => setQuestion(qi, x => ({ ...x, text: e.target.value }))} />
                {q.type === 'type' ? (
                  <div className="mt-5">
                    <Label>Expected answer</Label>
                    <input className="qv-input" maxLength={80} placeholder="Exact answer (case-insensitive)" value={q.typedAnswer ?? ''}
                      onChange={e => setQuestion(qi, x => ({ ...x, typedAnswer: e.target.value }))} />
                  </div>
                ) : (
                  <div className="mt-5">
                    <Label>Answers</Label>
                    <p className="mb-2 text-xs font-semibold text-ink/50">{q.type === 'poll' ? 'Poll: no correct answer.' : 'Tap the check to choose the correct answer.'}</p>
                    <div className="space-y-2">
                      {q.options.map((o, oi) => {
                        const { bg, Icon } = SHAPES[oi]
                        return (
                          <div key={oi} className={`flex items-center gap-2 rounded-xl border-2 p-2 sm:gap-3 ${q.correct === oi ? 'border-square bg-square/5' : 'border-silver'}`}>
                            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${bg} text-white`}><Icon size={22} fill="currentColor" /></span>
                            <input aria-label={`Answer ${oi + 1}`} className="min-w-0 flex-1 bg-transparent text-base font-bold text-ink outline-none placeholder:text-ink/30" maxLength={80} placeholder={`Answer ${oi + 1}`}
                              value={o} onChange={e => setQuestion(qi, x => ({ ...x, options: x.options.map((v, i) => (i === oi ? e.target.value : v)) }))} />
                            {q.type !== 'poll' && <button aria-label="Mark as correct" onClick={() => setQuestion(qi, x => ({ ...x, correct: oi }))}
                              className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${q.correct === oi ? 'bg-square text-white' : 'bg-ink/10 text-ink/30'}`}><Check size={20} /></button>}
                            {q.options.length > 2 && <button aria-label="Remove answer" onClick={() => removeOption(qi, oi)}
                              className="p-1 text-ink/30 hover:text-triangle"><Trash2 size={18} /></button>}
                          </div>
                        )
                      })}
                    </div>
                    {q.options.length < 4 && <button onClick={() => setQuestion(qi, x => ({ ...x, options: [...x.options, ''] }))}
                      className="mt-2 inline-flex items-center gap-1 text-sm font-extrabold text-stage"><Plus size={18} /> Add answer</button>}
                  </div>
                )}
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <span className="text-sm font-extrabold uppercase tracking-widest text-ink/55">Points</span>
                  <select aria-label="Points" className="rounded-xl border-[3px] border-silver bg-paper px-4 py-2 font-bold text-ink" value={q.points}
                    disabled={q.type === 'poll'}
                    onChange={e => setQuestion(qi, x => ({ ...x, points: Number(e.target.value) as 0 | 1000 | 2000 }))}>
                    {[0, 1000, 2000].map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                  <label className="ml-auto inline-flex items-center gap-2 text-sm font-bold text-ink">
                    <input type="checkbox" checked={q.timer} onChange={e => setQuestion(qi, x => ({ ...x, timer: e.target.checked }))} /> Timer
                  </label>
                  {q.timer && (
                    <select aria-label="Time limit" className="rounded-xl border-[3px] border-silver bg-paper px-4 py-2 font-bold text-ink" value={q.limit}
                      onChange={e => setQuestion(qi, x => ({ ...x, limit: Number(e.target.value) }))}>
                      {[10, 15, 20, 30, 45, 60].map(n => <option key={n} value={n}>{n} seconds</option>)}
                    </select>
                  )}
                </div>
              </div>
            ))}
            {importedCount !== null && <p className="rounded-xl bg-square/10 p-3 font-bold text-square">{importedCount} questions imported — edit them below.</p>}
            {!quiz.questions.length && <p className="rounded-xl bg-ink/5 p-4 text-center font-semibold text-ink/55">No questions yet — add one or import a CSV.</p>}
            <div className="flex flex-wrap gap-3">
              <button onClick={() => patch(q => ({ ...q, questions: [...q.questions, emptyQuestion()] }))}
                className="inline-flex items-center gap-2 text-lg font-extrabold text-stage"><Plus size={22} /> Add question</button>
              <select aria-label="From question bank" className="rounded-xl border-[3px] border-silver bg-paper px-3 py-2 font-bold text-ink" value={bankChoice} onChange={e => setBankChoice(e.target.value)}>
                <option value="">From bank…</option>
                {bank.filter(b => !b.professor || b.professor === professor).map(b =>
                  <option key={b.id} value={b.id}>{b.question.text.slice(0, 60)}{b.professor ? ` · ${b.professor}` : ''}</option>)}
              </select>
              {bankChoice && <button onClick={addFromBank} className="inline-flex items-center gap-1 rounded-xl bg-stage px-4 py-2 text-sm font-extrabold text-white">Add</button>}
            </div>
          </div>

          <div className="space-y-3">
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden"
              onChange={async e => {
                const file = e.target.files?.[0]
                if (!file) return
                await doImport(await file.text())
                e.target.value = ''
              }} />
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-2 text-sm font-extrabold text-stage"><FileText size={18} /> Choose .csv file</button>
              <button type="button" onClick={exportCsv} className="inline-flex items-center gap-2 text-sm font-extrabold text-stage"><Download size={18} /> Export CSV</button>
            </div>
          </div>

          {error && <p role="alert" className="rounded-xl bg-triangle/10 p-3 font-bold text-triangle">{error}</p>}
          {importError && <p role="alert" className="rounded-xl bg-triangle/10 p-3 font-bold text-triangle">{importError}</p>}
          <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
            <Btn variant="ghost" className="text-ink" onClick={onDone}>Cancel</Btn>
            <Btn disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save quiz'}</Btn>
          </div>
        </div>
      </div>
    </Shell>
  )
}

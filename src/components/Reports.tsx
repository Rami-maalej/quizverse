import { useEffect, useState } from 'react'
import { ArrowLeft, Download } from 'lucide-react'
import { api, downloadCsv } from '../lib'
import { Btn, Shell } from './ui'
import type { AnswerRow, ResultRow } from '../types'

type Report = { pin: string; title: string; professor: string; rows: AnswerRow[] }

export function Reports({ onDone }: { onDone: () => void }) {
  const [results, setResults] = useState<ResultRow[]>([])
  const [pin, setPin] = useState('')
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState('')

  useEffect(() => { api<ResultRow[]>('/api/results').then(setResults).catch(e => setError(e.message)) }, [])
  useEffect(() => {
    if (pin) api<Report>(`/api/reports/${pin}`).then(setReport).catch(e => setError(e.message))
  }, [pin])

  const download = async (path: string, filename: string) => {
    try {
      const r = await fetch(path)
      if (!r.ok) throw new Error('Download failed')
      downloadCsv(filename, await r.text())
    } catch (e) { setError((e as Error).message) }
  }

  const pins = [...new Set(results.map(r => r.pin))]

  return (
    <Shell>
      <div className="mx-auto w-full max-w-4xl">
        <button onClick={onDone} className="mb-5 inline-flex items-center gap-2 font-bold text-white/80 hover:text-white"><ArrowLeft size={20} /> All quizzes</button>
        <h1 className="mb-6 text-4xl font-black">Game reports</h1>
        {error && <p role="alert" className="mb-4 rounded-xl bg-triangle/10 p-3 font-bold text-triangle">{error}</p>}
        <div className="qv-card">
          {pins.length ? (
            <div className="flex flex-wrap gap-2">
              {pins.map(p => (
                <button key={p} onClick={() => { setPin(p); setError('') }}
                  className={`rounded-xl px-4 py-3 font-extrabold ${pin === p ? 'bg-stage text-white' : 'bg-stage/10 text-stage'}`}>
                  PIN {p}
                </button>
              ))}
            </div>
          ) : <p className="py-6 text-center font-semibold text-ink/50">No finished games yet.</p>}
        </div>
        {report && (
          <div className="qv-card mt-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <b className="block text-xl">{report.title || 'Finished game'}</b>
                <span className="text-sm font-semibold text-ink/50">PIN {report.pin}{report.professor ? ` · ${report.professor}` : ''} · {report.rows.length} answers</span>
              </div>
              <button onClick={() => download(`/api/reports.csv?pin=${report.pin}`, `report-${report.pin}.csv`)}
                className="inline-flex items-center gap-2 rounded-xl bg-stage px-4 py-2 font-bold text-white"><Download size={18} /> Download CSV</button>
            </div>
            {report.rows.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm font-semibold">
                  <thead className="text-ink/50"><tr><th className="py-2">#</th><th>Player</th><th>Answer</th><th>Correct</th><th>Points</th></tr></thead>
                  <tbody>
                    {report.rows.map(r => (
                      <tr key={r.id} className="border-t border-silver/50">
                        <td className="py-2">{r.question_index + 1}</td>
                        <td>{r.name}</td>
                        <td>{r.typed ?? (r.choice == null ? '—' : String.fromCharCode(65 + r.choice))}</td>
                        <td className={r.correct ? 'text-square' : 'text-triangle'}>{r.correct ? 'Yes' : 'No'}</td>
                        <td>{r.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="py-4 text-center font-semibold text-ink/50">No answers recorded for this game.</p>}
          </div>
        )}
        <div className="mt-6 text-right"><Btn variant="ghost" className="text-ink" onClick={onDone}>Back</Btn></div>
      </div>
    </Shell>
  )
}

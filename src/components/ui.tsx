import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { motion } from 'framer-motion'
import { Circle, Crown, Diamond, Square, Triangle } from 'lucide-react'
import type { PlayerView } from '../types'
import { PixelAvatar } from '../avatars'

export const SHAPES = [
  { bg: 'bg-triangle', text: 'text-triangle', Icon: Triangle },
  { bg: 'bg-diamond', text: 'text-diamond', Icon: Diamond },
  { bg: 'bg-circle', text: 'text-circle', Icon: Circle },
  { bg: 'bg-square', text: 'text-square', Icon: Square },
]

export function Brand() {
  return (
    <a href="/" className="inline-flex items-center gap-3 text-white no-underline">
      <span className="flex items-center gap-1">
        {SHAPES.map(({ Icon, text }, i) => <Icon key={i} size={15} fill="currentColor" className={text} />)}
      </span>
      <span className="text-xl font-black tracking-tight">Quizverse</span>
    </a>
  )
}

export function Shell({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`flex min-h-full flex-col px-4 pb-8 pt-5 sm:px-8 ${className}`} style={{ paddingTop: 'max(1.25rem, env(safe-area-inset-top))' }}>
      <header className="mb-6 flex w-full max-w-6xl items-center justify-between self-center gap-4"><Brand /></header>
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  )
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'white' | 'ghost' }
export function Btn({ variant = 'primary', className = '', ...p }: BtnProps) {
  const v = variant === 'white' ? 'qv-btn-white' : variant === 'ghost' ? 'qv-btn-ghost' : ''
  return <button {...p} className={`qv-btn ${v} ${className}`} />
}

export function Label({ children }: { children: ReactNode }) {
  return <span className="qv-label">{children}</span>
}

export function AnswerCard({ text, index, revealed = false, correct = false, count = 0 }: {
  text: string; index: number; revealed?: boolean; correct?: boolean; count?: number
}) {
  const { bg, Icon } = SHAPES[index]
  return (
    <div className={`flex items-center gap-4 rounded-2xl p-4 text-lg font-extrabold sm:text-xl ${revealed ? (correct ? 'bg-square text-white' : 'bg-ink/10 text-ink/40') : 'bg-ink/5 text-ink'}`}>
      <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${bg} text-white ${revealed && !correct ? 'opacity-30' : ''}`}>
        <Icon size={28} fill="currentColor" />
      </span>
      <span className="min-w-0 flex-1">{text}</span>
      {revealed && <span className="text-2xl">{count}</span>}
    </div>
  )
}

export function PlayerAnswerButton({ index, onClick, label }: { index: number; onClick: () => void; label?: string }) {
  const { bg, Icon } = SHAPES[index]
  return (
    <motion.button whileTap={{ scale: 0.95 }} onClick={onClick} aria-label={label ?? `Answer ${index + 1}`}
      className={`${bg} grid min-h-[22vh] place-items-center rounded-3xl text-white shadow-[0_8px_0_rgba(0,0,0,.25)]`}>
      <span className="flex flex-col items-center gap-1">
        <Icon size={64} fill="currentColor" />
        {label && <span className="text-xl font-black">{label}</span>}
      </span>
    </motion.button>
  )
}

export function Leaderboard({ players, highlight, limit }: { players: PlayerView[]; highlight?: string; limit?: number }) {
  const list = limit ? players.slice(0, limit) : players
  return (
    <div className="space-y-2">
      {list.map((p, i) => (
        <div key={p.name} className={`flex items-center gap-3 rounded-2xl px-4 py-2 ${i === 0 ? 'bg-circle/20' : 'bg-ink/5'} ${highlight === p.name ? 'ring-2 ring-stage' : ''} ${p.online ? '' : 'opacity-50'}`}>
          <span className="w-8 text-center font-black text-ink/50">{i + 1}</span>
          <PixelAvatar id={p.avatar} size={28} />
          <span className="min-w-0 flex-1 truncate font-bold">{p.name}</span>
          <span className="font-black">{p.score.toLocaleString()}</span>
        </div>
      ))}
      {!list.length && <p className="py-4 text-center font-semibold text-ink/50">No players yet.</p>}
    </div>
  )
}

const PODIUM_SLOTS = [
  { i: 1, h: 'h-28', color: 'bg-silver' },
  { i: 0, h: 'h-40', color: 'bg-circle' },
  { i: 2, h: 'h-20', color: 'bg-[#cd7f32]' },
]

export function Podium({ players }: { players: PlayerView[] }) {
  return (
    <div className="flex items-end justify-center gap-2">
      {PODIUM_SLOTS.map(slot => {
        const p = players[slot.i]
        if (!p) return null
        return (
          <div key={slot.i} className="flex w-1/3 max-w-36 flex-col items-center">
            {slot.i === 0 && <Crown size={30} className="mb-1 text-circle" fill="currentColor" />}
            <PixelAvatar id={p.avatar} size={40} />
            <span className="w-full truncate text-center font-bold">{p.name}</span>
            <span className="text-sm font-black text-ink/60">{p.score.toLocaleString()}</span>
            <div className={`mt-2 flex w-full items-start justify-center rounded-t-2xl pt-3 text-2xl font-black text-ink ${slot.h} ${slot.color}`}>{slot.i + 1}</div>
          </div>
        )
      })}
    </div>
  )
}

export function TimerBar({ left, limit }: { left: number; limit: number }) {
  const pct = limit ? Math.max(0, Math.min(1, left / limit)) : 0
  return (
    <div className="h-3 w-full overflow-hidden rounded-full bg-ink/10">
      <div className="h-full rounded-full bg-stage transition-[width] duration-200" style={{ width: `${pct * 100}%` }} />
    </div>
  )
}

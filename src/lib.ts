import { useEffect, useRef, useState } from 'react'
import type { GameState, Mode, Question } from './types'

const HOST_KEY = 'qv_host'
const DEFAULT_HOST = 'http://192.168.0.143:4000'

/** Loopback, LAN and mDNS names are machines that can serve the game themselves. */
function isLocalHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  return h === 'localhost' || h === '::1' || h === '0.0.0.0'
    || /^127\./.test(h)
    || /^10\./.test(h)
    || /^192\.168\./.test(h)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    || /\.local$/.test(h)
}

/**
 * If the page itself was served by a local game server (PC on localhost, or a phone
 * on the LAN), that origin IS the game server — no hardcoded address needed.
 * Static hosting (Vercel, GitHub Pages) is not local, so a saved/QR host is used instead.
 */
export function hostFromLocation(origin: string, hostname: string): string | null {
  try {
    const u = new URL(origin)
    if (!/^https?:$/.test(u.protocol)) return null
    if (!isLocalHostname(hostname)) return null
    return u.origin
  } catch { return null }
}

export function loadHost(): string {
  if (typeof window !== 'undefined') {
    const fromPage = hostFromLocation(window.location.origin, window.location.hostname)
    if (fromPage) return fromPage
  }
  try {
    const saved = localStorage.getItem(HOST_KEY)?.trim()
    if (saved) return saved
  } catch { /* storage disabled */ }
  return DEFAULT_HOST
}
export function saveHost(value: string): void {
  try { localStorage.setItem(HOST_KEY, value.trim()) } catch { /* storage disabled */ }
}
export function hostFromUrl(url: string): string {
  try {
    const u = new URL(url, 'http://localhost')
    return `${u.protocol}//${u.host}`
  } catch { return DEFAULT_HOST }
}
export function apiBase(): string {
  return loadHost().replace(/\/+$/, '')
}

type Handler = (arg?: any) => void
type Credentials = { role: 'host' | 'player'; pin: string; token: string }

/**
 * Minimal socket-compatible transport over HTTP polling.
 * Works against the PC server and the phone-embedded server alike:
 * actions are POSTed to /api/action, state is polled from /api/poll.
 */
class PollingSocket {
  connected = false
  private handlers = new Map<string, Set<Handler>>()
  private credentials: Credentials | null = null
  private ticking = false
  private lastStateJson = ''

  constructor() {
    if (typeof window !== 'undefined') {
      setInterval(() => void this.tick(), 600)
      void this.tick()
    }
  }

  on(event: string, cb: Handler): this {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set())
    this.handlers.get(event)!.add(cb)
    return this
  }
  off(event: string, cb?: Handler): this {
    const set = this.handlers.get(event)
    if (set) { if (cb) set.delete(cb); else set.clear() }
    return this
  }
  private fire(event: string, arg?: any): void {
    this.handlers.get(event)?.forEach(cb => { try { cb(arg) } catch { /* handler error */ } })
  }

  private async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      const info = await fetch(apiBase() + '/api/info', { signal: AbortSignal.timeout(2500) }).catch(() => null)
      const ok = !!info?.ok
      if (ok && !this.connected) { this.connected = true; this.fire('connect') }
      if (!ok && this.connected) { this.connected = false; this.fire('disconnect') }
      if (this.connected && this.credentials) await this.pollOnce()
    } catch { /* keep retrying */ } finally { this.ticking = false }
  }

  private async pollOnce(): Promise<void> {
    const c = this.credentials
    if (!c) return
    try {
      const sep = `/api/poll?role=${encodeURIComponent(c.role)}&pin=${encodeURIComponent(c.pin)}&token=${encodeURIComponent(c.token)}`
      const r = await fetch(apiBase() + sep, { signal: AbortSignal.timeout(2500) })
      if (!r.ok) return
      const text = await r.text()
      if (text !== this.lastStateJson) { this.lastStateJson = text; this.fire('state', JSON.parse(text)) }
    } catch { /* transient */ }
  }

  async emit(event: string, payload?: unknown, ack?: (r: any) => void): Promise<void> {
    const body: Record<string, unknown> = { event, payload: payload ?? {} }
    if (this.credentials) { body.token = this.credentials.token; body.pin = this.credentials.pin; body.role = this.credentials.role }
    let data: any = { ok: true }
    try {
      const r = await fetch(apiBase() + '/api/action', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
      })
      data = await r.json().catch(() => ({ ok: true }))
    } catch { data = { error: 'unreachable' } }

    if (event === 'host:create' && data?.pin && data?.token) this.credentials = { role: 'host', pin: data.pin, token: data.token }
    if (event === 'player:join' && data?.pin && data?.token) this.credentials = { role: 'player', pin: data.pin, token: data.token }
    if (event === 'resume' && payload && typeof payload === 'object') {
      const p = payload as Credentials
      if (!data?.error) this.credentials = { role: p.role, pin: p.pin, token: p.token }
    }
    if (data?.error === 'gone') this.credentials = null
    ack?.(data)
    if (this.credentials) { this.lastStateJson = ''; void this.pollOnce() }
  }
}

export const socket: PollingSocket = new PollingSocket()
const KEY = 'qv_session'
const PROF_KEY = 'qv_professor'
const AVATAR_KEY = 'qv_avatar'

export function loadAvatar(): number {
  if (typeof localStorage === 'undefined') return 0
  try {
    const n = Number(localStorage.getItem(AVATAR_KEY))
    return Number.isInteger(n) && n >= 0 && n < 20 ? n : 0
  } catch { return 0 }
}
export function saveAvatar(id: number): void {
  if (typeof localStorage === 'undefined') return
  try { localStorage.setItem(AVATAR_KEY, String(id)) } catch { /* storage disabled */ }
}

export function loadProfessor(): string {
  if (typeof localStorage === 'undefined') return ''
  try { return localStorage.getItem(PROF_KEY) ?? '' } catch { return '' }
}
export function saveProfessor(name: string): void {
  if (typeof localStorage === 'undefined') return
  try { localStorage.setItem(PROF_KEY, name) } catch { /* storage disabled */ }
}
export function downloadCsv(filename: string, text: string): void {
  if (typeof document === 'undefined') return
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function pinFromQr(text: string): string | null {
  const url = text.match(/[?&]pin=(\d{6})\b/)
  if (url) return url[1]
  const bare = text.match(/\b(\d{6})\b/)
  return bare ? bare[1] : null
}

export function hostFromQr(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s"'?]+:\d+/)
  return m ? m[0] : null
}

export async function parseCsvPreview(csv: string): Promise<{ title: string; mode: Mode; questions: Question[] }> {
  try {
    const r = await api<{ quiz: { title: string; mode: Mode; questions: Question[] } }>('/api/quizzes/import', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv }),
    })
    return r.quiz
  } catch {
    const { parseCsvPreviewLocal } = await import('./localCsv.ts')
    return parseCsvPreviewLocal(csv)
  }
}

type Session = { role: 'host' | 'player'; pin: string; token: string }
export const loadSession = (): Session | null => {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null') } catch { return null }
}
export const saveSession = (s: Session) => localStorage.setItem(KEY, JSON.stringify(s))
export const clearSession = () => localStorage.removeItem(KEY)

export function useGame(role: 'host' | 'player') {
  const [state, setState] = useState<GameState | null>(null)
  const [online, setOnline] = useState(socket.connected)
  const offset = useRef(0)
  useEffect(() => {
    const resume = () => {
      setOnline(true)
      const s = loadSession()
      if (s?.role === role) socket.emit('resume', s, (r: { error?: string } | undefined) => {
        if (r?.error) { clearSession(); setState(null) }
      })
    }
    const onState = (s: GameState) => { offset.current = s.now - Date.now(); setState(s) }
    const onDisconnect = () => setOnline(false)
    socket.on('connect', resume)
    socket.on('disconnect', onDisconnect)
    socket.on('state', onState)
    if (socket.connected) resume()
    return () => {
      socket.off('connect', resume)
      socket.off('disconnect', onDisconnect)
      socket.off('state', onState)
    }
  }, [role])
  return { state, online, offset, setState }
}

export function useCountdown(endsAt: number | undefined, offset: React.MutableRefObject<number>) {
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!endsAt) { setT(0); return }
    const tick = () => setT(Math.max(0, Math.ceil((endsAt - (Date.now() + offset.current)) / 1000)))
    tick()
    const id = setInterval(tick, 250)
    return () => clearInterval(id)
  }, [endsAt, offset])
  return t
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(apiBase() + url, init)
  if (!r.ok) {
    const body = await r.json().catch(() => ({}))
    const error = (body as { error?: unknown }).error
    const message = typeof error === 'string' ? error
      : error && typeof error === 'object' ? JSON.stringify(error)
      : `Request failed (${r.status})`
    throw new Error(message)
  }
  return r.json() as Promise<T>
}

import type { ReactNode } from 'react'

/** 20 deterministic 8×8 pixel sprites: 4 palettes × 5 hair styles. */
const PALETTES = [
  { bg: '#F4E7D3', skin: '#F1C27D', hair: '#3B2412', shirt: '#1368CE', accent: '#E21B3C' },
  { bg: '#E8E4F5', skin: '#C68642', hair: '#1A1A1A', shirt: '#26890C', accent: '#D89E00' },
  { bg: '#DFF3E4', skin: '#FFDBAC', hair: '#A0522D', shirt: '#E21B3C', accent: '#1368CE' },
  { bg: '#FDE2E4', skin: '#8D5524', hair: '#2F1B0B', shirt: '#D89E00', accent: '#6AAA64' },
] as const

const HAIR_STYLES = [
  ['........', '.hhhhhh.', 'hhhhhhhh', 'hssssssh'],
  ['.h.h.h.h', 'hhhhhhhh', 'hssssssh', 'hssssssh'],
  ['hhhhhhhh', 'hhhhhhhh', 'hssssssh', 'hssssssh'],
  ['..aaaa..', '.aaaaaa.', 'hssssssh', 'hssssssh'],
  ['.hhhhhh.', 'hhhhhhhh', 'hssssssh', 'hssssssh'],
] as const

const FACE = ['hsweewsh', 'hssssssh', '.smmmms.', '.caaacc.'] as const

const COLORS: Record<string, string> = {
  h: 'hair', s: 'skin', w: '#FFFFFF', e: '#1A1A1A', m: '#8B3A3A', c: 'shirt', a: 'accent',
}

const NAMES = [
  'Astra', 'Bolt', 'Nova', 'Pixel', 'Comet',
  'Mango', 'Ziggy', 'Echo', 'Rio', 'Poppy',
  'Cosmo', 'Juno', 'Tango', 'Vega', 'Mimo',
  'Sora', 'Kibo', 'Luno', 'Nori', 'Yuzu',
] as const

export type Avatar = { id: number; name: string; rows: readonly string[]; palette: (typeof PALETTES)[number] }

export const AVATARS: Avatar[] = Array.from({ length: 20 }, (_, i) => {
  const style = HAIR_STYLES[i % 5]
  return {
    id: i,
    name: NAMES[i],
    rows: [...style, ...FACE],
    palette: PALETTES[Math.floor(i / 5)],
  }
})

export function avatarById(id: number | null | undefined): Avatar {
  return AVATARS[typeof id === 'number' && id >= 0 && id < AVATARS.length ? id : 0]
}

export function PixelAvatar({ id, size = 48, win = false, className = '' }: {
  id: number | null | undefined; size?: number; win?: boolean; className?: string
}): ReactNode {
  const a = avatarById(id)
  return (
    <span className={`qv-avatar ${win ? 'qv-avatar--win' : 'qv-avatar--idle'} ${className}`} aria-label={a.name}>
      <svg width={size} height={size} viewBox="0 0 8 8" shapeRendering="crispEdges" role="img">
        {a.rows.flatMap((row, y) => [...row].map((code, x) => {
          if (code === '.') return null
          const color = COLORS[code] === 'hair' ? a.palette.hair
            : COLORS[code] === 'skin' ? a.palette.skin
            : COLORS[code] === 'shirt' ? a.palette.shirt
            : COLORS[code] === 'accent' ? a.palette.accent
            : COLORS[code]
          return <rect key={`${y}-${x}`} x={x} y={y} width="1" height="1" fill={color}
            className={code === 'e' || code === 'w' ? 'qv-avatar-eye' : undefined} />
        }))}
      </svg>
    </span>
  )
}

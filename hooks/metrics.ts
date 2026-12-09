import type { KeepwarmView, Turn } from '../types'

export type { KeepwarmView, Turn }

export const CACHE_TTL_MS = 3_600_000
export const WARN_MS = 1_200_000
export const ALERT_MS = 600_000

const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const BAR_CELLS = 6
const SPEED_COLUMNS = 90
const TURN_COST_COLUMNS = 70

export type Parts = { speed: boolean; turnCost: boolean }

export const KEEPWARM_CHOICES: ReadonlyArray<{ value: string; label: string; args: string }> = [
  { value: 'off', label: 'Désactivé (toutes les sessions)', args: 'off' },
  { value: '1h', label: '1 h', args: '1h' },
  { value: '3h', label: '3 h', args: '3h' },
  { value: '6h', label: '6 h', args: '6h' },
  { value: 'always', label: 'Toujours (toutes les sessions)', args: 'always' },
]

export function emptyTurn(): Turn {
  return { count: 0, lastAnswerAt: null, tokensPerSecond: null, turnUsd: null, lastCostUsd: null }
}

// A fresh conversation: the session total so far is the first turn's starting point.
export function startTurn(costUsd: number | null): Turn {
  return { ...emptyTurn(), lastCostUsd: costUsd }
}

function speed(durationMs: number, outputTokens: number | null): number | null {
  if (durationMs <= 0 || outputTokens === null) {
    return null
  }
  return Math.round(outputTokens / (durationMs / 1000))
}

export function afterTurn(
  turn: Turn,
  done: { durationMs: number; outputTokens: number | null; costUsd: number | null; at: number },
): Turn {
  const delta = done.costUsd !== null && turn.lastCostUsd !== null ? done.costUsd - turn.lastCostUsd : null
  // A negative delta means the host total restarted.
  const turnUsd = delta !== null && delta >= 0 ? delta : null
  const lastCostUsd = done.costUsd ?? turn.lastCostUsd
  // No usage (aborted, error): no answer reached the cache, the speed is unknown.
  if (done.outputTokens === null) {
    return { ...turn, count: turn.count + 1, turnUsd, lastCostUsd }
  }
  return {
    count: turn.count + 1,
    lastAnswerAt: done.at,
    tokensPerSecond: speed(done.durationMs, done.outputTokens),
    turnUsd,
    lastCostUsd,
  }
}

export function cacheLeftMs(lastAnswerAt: number | null, now: number): number | null {
  if (lastAnswerAt === null) {
    return null
  }
  return Math.max(0, lastAnswerAt + CACHE_TTL_MS - now)
}

export function cacheText(leftMs: number | null, isKeptWarm: boolean): string | null {
  if (leftMs === null) {
    return null
  }
  // Kept warm: the keep-warm picto says it, no countdown.
  if (isKeptWarm) {
    return null
  }
  if (leftMs <= 0) {
    return '❄ froid'
  }
  if (leftMs < MINUTE_MS) {
    return `⏳ ${Math.ceil(leftMs / 1000)} s`
  }
  return `⏳ ${Math.floor(leftMs / MINUTE_MS)} min`
}

export function cacheTone(leftMs: number | null, isKeptWarm: boolean): 'normal' | 'warning' | 'error' {
  if (leftMs === null || isKeptWarm || leftMs > WARN_MS) {
    return 'normal'
  }
  return leftMs > ALERT_MS ? 'warning' : 'error'
}

export function fmtUsd(usd: number): string {
  return usd.toFixed(2)
}

export function contextBar(percent: number): string {
  const filled = Math.min(BAR_CELLS, Math.max(0, Math.round((percent / 100) * BAR_CELLS)))
  return '▰'.repeat(filled) + '▱'.repeat(BAR_CELLS - filled)
}

function duration(leftMs: number): string {
  const hours = Math.floor(leftMs / HOUR_MS)
  const minutes = Math.floor((leftMs % HOUR_MS) / MINUTE_MS)
  if (hours === 0) {
    return `${minutes} min`
  }
  return `${hours} h ${String(minutes).padStart(2, '0')}`
}

export function keepwarmText(view: KeepwarmView): string {
  if (view.keepwarm === 'stopped') {
    return '⚠ arrêté'
  }
  if (view.keepwarm === 'off' || (!view.always && view.leftMs <= 0)) {
    return '❄ keep-warm'
  }
  if (view.pingSkipped) {
    return '⏸ en pause'
  }
  return view.always ? '🔥 toujours' : `🔥 ${duration(view.leftMs)}`
}

export function visibleParts(columns: number): Parts {
  return { speed: columns >= SPEED_COLUMNS, turnCost: columns >= TURN_COST_COLUMNS }
}

// The keep-warm view as the band shows it: equal views draw the same band.
export function sameKeepwarm(a: KeepwarmView | null, b: KeepwarmView | null): boolean {
  if (a === null || b === null) {
    return a === b
  }
  return keepwarmText(a) === keepwarmText(b) && a.keepwarm === b.keepwarm && a.cold === b.cold && a.stopped === b.stopped
}

export function isKeptWarm(view: KeepwarmView | null): boolean {
  return view?.keepwarm === 'on' && view.cold === false
}

export function isKeepwarmDue(readAt: number, now: number): boolean {
  return now - readAt >= MINUTE_MS
}

export function shouldAdvance(drawnAt: number, now: number, lastAnswerAt: number | null, keptWarm: boolean): boolean {
  const elapsed = now - drawnAt
  if (elapsed >= MINUTE_MS) {
    return true
  }
  // Kept warm, the cache is not shown: nothing to count down.
  if (keptWarm) {
    return false
  }
  // The cache left when last drawn: the last-minute countdown, and its turn to cold.
  const left = cacheLeftMs(lastAnswerAt, drawnAt)
  return left !== null && left > 0 && left <= MINUTE_MS && elapsed >= 1_000
}

// The context fill turns orange, then red, before the automatic compaction.
export const CONTEXT_WARN = 70
export const CONTEXT_ALERT = 85

export function contextTone(percent: number): 'normal' | 'warning' | 'error' {
  return percent >= CONTEXT_ALERT ? 'error' : percent >= CONTEXT_WARN ? 'warning' : 'normal'
}

type TranscriptRow = { role: string; text: string; toolResults?: ReadonlyArray<unknown> }

// The main turns already in the conversation: the person's prompts (a user row with text and no tool result).
export function countTurns(rows: ReadonlyArray<TranscriptRow>): number {
  return rows.filter(row => row.role === 'user' && row.text.trim() !== '' && (row.toolResults?.length ?? 0) === 0).length
}

import { expect, test } from 'claude-code/testing'

import {
  CACHE_TTL_MS,
  contextTone,
  countTurns,
  KEEPWARM_CHOICES,
  afterTurn,
  cacheLeftMs,
  cacheText,
  cacheTone,
  contextBar,
  emptyTurn,
  fmtUsd,
  isKeepwarmDue,
  isKeptWarm,
  keepwarmText,
  sameKeepwarm,
  shouldAdvance,
  startTurn,
  visibleParts,
} from '../hooks/metrics'

test('afterTurn counts the turn, its speed and its cost', () => {
  const one = afterTurn(emptyTurn(), { durationMs: 2_000, outputTokens: 300, costUsd: 1.5, at: 10_000 })
  expect(one).toEqual({ count: 1, lastAnswerAt: 10_000, tokensPerSecond: 150, turnUsd: null, lastCostUsd: 1.5 })
  const two = afterTurn(one, { durationMs: 4_000, outputTokens: 100, costUsd: 2.15, at: 20_000 })
  expect(two.count).toBe(2); expect(two.tokensPerSecond).toBe(25); expect(Math.abs((two.turnUsd ?? Number.NaN) - 0.65)).toBeLessThan(0.005)
  expect(afterTurn(two, { durationMs: 0, outputTokens: 50, costUsd: null, at: 30_000 })).toMatchObject({ tokensPerSecond: null, turnUsd: null, lastCostUsd: 2.15 })
  // Host total restarted: no negative turn cost.
  expect(afterTurn(two, { durationMs: 1_000, outputTokens: 10, costUsd: 0.4, at: 40_000 })).toMatchObject({ turnUsd: null, lastCostUsd: 0.4 })
})
test('a turn without usage counts but keeps the cache countdown and the speed', () => {
  const one = afterTurn(startTurn(1), { durationMs: 2_000, outputTokens: 300, costUsd: 1.5, at: 10_000 })
  expect(one).toMatchObject({ count: 1, lastAnswerAt: 10_000, tokensPerSecond: 150, lastCostUsd: 1.5 })
  expect(Math.abs((one.turnUsd ?? Number.NaN) - 0.5)).toBeLessThan(0.005)
  const aborted = afterTurn(one, { durationMs: 5_000, outputTokens: null, costUsd: 1.5, at: 90_000 })
  expect(aborted).toMatchObject({ count: 2, lastAnswerAt: 10_000, tokensPerSecond: 150, turnUsd: 0, lastCostUsd: 1.5 })
  expect(startTurn(null)).toEqual(emptyTurn())
})
test('cache text and tone', () => {
  expect(cacheLeftMs(null, 5)).toBeNull()
  expect(cacheLeftMs(0, CACHE_TTL_MS + 1)).toBe(0)
  expect(cacheText(null, false)).toBeNull()
  expect(cacheText(59 * 60_000 + 30_000, false)).toBe('⏳ 59 min')
  expect(cacheText(45_000, false)).toBe('⏳ 45 s')
  expect(cacheText(400, false)).toBe('⏳ 1 s')
  expect(cacheText(0, false)).toBe('❄ froid')
  expect(cacheText(0, true)).toBe('⏳ maintenu')
  expect(cacheTone(25 * 60_000, false)).toBe('normal')
  expect(cacheTone(15 * 60_000, false)).toBe('warning')
  expect(cacheTone(5 * 60_000, false)).toBe('error')
  expect(cacheTone(5 * 60_000, true)).toBe('normal')
})
test('formats', () => {
  expect(fmtUsd(144.1234)).toBe('144.12')
  expect(contextBar(48)).toBe('▰▰▰▱▱▱')
  expect(contextBar(0)).toBe('▱▱▱▱▱▱'); expect(contextBar(100)).toBe('▰▰▰▰▰▰')
})
test('keep-warm text', () => {
  const base = { keepwarm: 'on' as const, leftMs: 3 * 3_600_000 + 12 * 60_000, always: false, cold: false, stopped: null, pingSkipped: false }
  expect(keepwarmText(base)).toBe('🔥 3 h 12')
  expect(keepwarmText({ ...base, leftMs: 40 * 60_000 })).toBe('🔥 40 min')
  expect(keepwarmText({ ...base, always: true })).toBe('🔥 toujours')
  expect(keepwarmText({ ...base, pingSkipped: true })).toBe('⏸ en pause')
  expect(keepwarmText({ ...base, keepwarm: 'off', leftMs: 0 })).toBe('❄ keep-warm')
  expect(keepwarmText({ ...base, leftMs: 0 })).toBe('❄ keep-warm')
  expect(keepwarmText({ ...base, leftMs: 0, always: true })).toBe('🔥 toujours')
  expect(keepwarmText({ ...base, keepwarm: 'stopped', stopped: 'reads were zero' })).toBe('⚠ arrêté')
  expect(KEEPWARM_CHOICES.map(one => [one.label, one.args])).toEqual([
    ['Désactivé (toutes les sessions)', 'off'], ['1 h', '1h'], ['3 h', '3h'], ['6 h', '6h'], ['Toujours (toutes les sessions)', 'always'],
  ])
})
test('the keep-warm copy changes only with what the band shows', () => {
  const base = { keepwarm: 'on' as const, leftMs: 40 * 60_000 + 30_000, always: false, cold: false, stopped: null, pingSkipped: false }
  expect(sameKeepwarm(null, null)).toBe(true)
  expect(sameKeepwarm(base, null)).toBe(false)
  expect(sameKeepwarm(base, { ...base, leftMs: 40 * 60_000 + 5_000 })).toBe(true)
  expect(sameKeepwarm(base, { ...base, leftMs: 39 * 60_000 + 59_000 })).toBe(false)
  expect(sameKeepwarm(base, { ...base, cold: true })).toBe(false)
  expect(sameKeepwarm(base, { ...base, pingSkipped: true })).toBe(false)
  expect(isKeptWarm(base)).toBe(true)
  expect(isKeptWarm({ ...base, cold: null })).toBe(false)
  expect(isKeptWarm(null)).toBe(false)
  expect(isKeepwarmDue(0, 59_999)).toBe(false)
  expect(isKeepwarmDue(0, 60_000)).toBe(true)
})
test('narrow band drops the speed, then the turn cost', () => {
  expect(visibleParts(100)).toEqual({ speed: true, turnCost: true })
  expect(visibleParts(80)).toEqual({ speed: false, turnCost: true })
  expect(visibleParts(60)).toEqual({ speed: false, turnCost: false })
})
test('the drawing time moves by the minute, by the second in the cache last minute', () => {
  expect(shouldAdvance(0, 30_000, null, false)).toBe(false)
  expect(shouldAdvance(0, 60_000, null, false)).toBe(true)
  const answer = 0
  expect(shouldAdvance(CACHE_TTL_MS - 30_000, CACHE_TTL_MS - 29_000, answer, false)).toBe(true)
  expect(shouldAdvance(CACHE_TTL_MS + 1_000, CACHE_TTL_MS + 2_000, answer, false)).toBe(false)
  // Drawn 500 ms before expiry: the next tick redraws it cold.
  expect(shouldAdvance(CACHE_TTL_MS - 500, CACHE_TTL_MS + 700, answer, false)).toBe(true)
  // Kept warm, the last minute reads maintenu: by the minute only.
  expect(shouldAdvance(CACHE_TTL_MS - 30_000, CACHE_TTL_MS - 29_000, answer, true)).toBe(false)
  expect(shouldAdvance(CACHE_TTL_MS - 30_000, CACHE_TTL_MS + 30_000, answer, true)).toBe(true)
})

test('the context fill turns orange from 70 %, red from 85 %', () => {
  expect(contextTone(69)).toBe('normal')
  expect(contextTone(70)).toBe('warning')
  expect(contextTone(84.9)).toBe('warning')
  expect(contextTone(85)).toBe('error')
})

test('the turns already in the conversation are the person\'s prompts', () => {
  const rows = [
    { role: 'user', text: 'first question' },
    { role: 'assistant', text: 'an answer' },
    { role: 'user', text: '', toolResults: [{}] },
    { role: 'user', text: 'tool output', toolResults: [{}] },
    { role: 'assistant', text: 'more' },
    { role: 'user', text: 'second question' },
    { role: 'user', text: '   ' },
  ]
  expect(countTurns(rows)).toBe(2)
  expect(countTurns([])).toBe(0)
})

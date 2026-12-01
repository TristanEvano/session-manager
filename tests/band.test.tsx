import { expect, mock, test } from 'claude-code/testing'
import type { SessionUsage, TurnCompleteInput } from 'claude-code'

const BAND = { plugin: 'session-manager', component: 'AbovePrompt', requestId: 'band', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 120, scroll: { offset: 0, bodyRows: 1 }, view: {} } } as const

const CONTEXT = { window: 200000, tokens: 20000, percent: 10 }

function usage(costUsd: number | null): SessionUsage {
  const base = { startedAt: 0, context: CONTEXT, rateLimits: [] }
  return costUsd === null ? base : { ...base, cost: { usd: costUsd } }
}

function turn(durationMs: number, outputTokens: number, agentId?: string): TurnCompleteInput {
  return {
    answer: 'ok',
    durationMs,
    isAborted: false,
    turnId: `t-${durationMs}`,
    reason: 'answer',
    ...(agentId === undefined ? {} : { agentId }),
    usage: { input_tokens: 10, output_tokens: outputTokens, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, model: 'model-a' },
  }
}

async function texts(ui: { findAll: (query: { type: 'Text' }) => Promise<ReadonlyArray<{ text: string }>> }): Promise<string[]> {
  return (await ui.findAll({ type: 'Text' })).map(one => one.text)
}

test('before any turn: Tour 0, no speed, no turn cost, no countdown', async ($, on) => {
  mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: usage(3.2) }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  const all = await texts(ui)
  expect(all).toContain('Tour 0')
  expect(all.join('')).toContain('💰 $3.20')
  expect(all).toContain('▰▱▱▱▱▱ 10 %')
  expect(all.some(one => /tok\/s|⏳|│/.test(one))).toBe(false)
  await ui.unmount()
})

test('a main turn sets the count, the speed, the turn cost and the cache', async ($, on) => {
  const clock = mock.clock(on, { now: 0 })
  let cost = 1.5
  on('session.usage', () => ({ value: usage(cost) }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  await $.turn.complete(turn(2000, 300))
  cost = 2.15
  await $.turn.complete(turn(12_000, 300))
  // The render reads drawnAt, moved by the timer once a minute.
  await clock.advance(30_000)
  expect(await texts(ui)).toContain('⏳ 60 min')
  await clock.advance(30_000)
  const all = await texts(ui)
  expect(all).toContain('Tour 2')
  expect(all).toContain('🚀 25 tok/s')
  expect(all.join('')).toContain('💰 $0.65 │ $2.15')
  expect(all).toContain('⏳ 59 min')
  await ui.unmount()
})

test('a subagent turn counts for nothing', async ($, on) => {
  mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: usage(1) }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  await $.turn.complete(turn(2000, 300, 'a1'))
  const all = await texts(ui)
  expect(all).toContain('Tour 0')
  expect(all.some(one => /tok\/s|⏳|│/.test(one))).toBe(false)
  await ui.unmount()
})

test('without a cost ledger the cost disappears', async ($, on) => {
  mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: usage(null) }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  await $.turn.complete(turn(2000, 300))
  const all = await texts(ui)
  expect(all).toContain('Tour 1')
  expect(all.some(one => /\$/.test(one))).toBe(false)
  await ui.unmount()
})

// clock.set runs every one-second tick on the way: longer than the default 5 s.
test('the countdown turns orange then red, and says froid', { timeoutMs: 20_000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: usage(1) }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  await $.turn.complete(turn(2000, 300))
  await clock.set(45 * 60_000)
  expect((await ui.find({ type: 'Text', text: /⏳/ }))?.props.color).toBe('warning')
  await clock.set(55 * 60_000)
  expect((await ui.find({ type: 'Text', text: /⏳/ }))?.props.color).toBe('error')
  await clock.set(61 * 60_000)
  expect(await texts(ui)).toContain('❄ froid')
  await ui.unmount()
})

test('a narrow band drops the speed', async ($, on) => {
  mock.clock(on, { now: 0 })
  let cost = 1
  on('session.usage', () => ({ value: usage(cost) }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, bodyColumns: 80 } })
  await $.turn.complete(turn(2000, 300))
  cost = 1.4
  await $.turn.complete(turn(2000, 300))
  const all = await texts(ui)
  expect(all.some(one => /tok\/s/.test(one))).toBe(false)
  expect(all.join('')).toContain('💰 $0.40 │ $1.40')
  await ui.unmount()
})

test('× hides the band for the session', async ($, on) => {
  mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: usage(1) }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Button', key: 'hide' }))?.props.label).toBe('Masquer le bandeau')
  await ui.press({ key: 'hide' })
  expect(await texts(ui)).toEqual(['engine'])
  await ui.unmount()
})

test('the first turn shows its cost from the total at start', async ($, on) => {
  mock.clock(on, { now: 0 })
  let cost = 3
  on('session.usage', () => ({ value: usage(cost) }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  cost = 3.25
  await $.turn.complete(turn(2000, 300))
  expect((await texts(ui)).join('')).toContain('💰 $0.25 │ $3.25')
  await ui.unmount()
})

test('a turn without usage counts, but moves neither the countdown nor the speed', async ($, on) => {
  const clock = mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: usage(1) }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  await $.turn.complete(turn(2000, 300))
  await clock.advance(10 * 60_000)
  const { usage: _dropped, ...aborted } = turn(9000, 0)
  await $.turn.complete({ ...aborted, isAborted: true, reason: 'aborted' })
  const all = await texts(ui)
  expect(all).toContain('Tour 2')
  expect(all).toContain('🚀 150 tok/s')
  expect(all).toContain('⏳ 50 min')
  await ui.unmount()
})

test('a /clear starts the count and the countdown again', async ($, on) => {
  mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: usage(1) }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  await $.turn.complete(turn(2000, 300))
  expect(await texts(ui)).toContain('Tour 1')
  await $.session.end({ reason: 'clear', sessionId: 's-1', resume: { id: 's-1' } })
  const all = await texts(ui)
  expect(all).toContain('Tour 0')
  expect(all.some(one => /tok\/s|⏳|│/.test(one))).toBe(false)
  await ui.unmount()
})

test('a conversation already under way counts its past turns at start', async ($, on) => {
  mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: usage(3.2) }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.messages', () => ({
    value: [
      { role: 'user' as const, text: 'first', toolUses: [] },
      { role: 'assistant' as const, text: 'answer', toolUses: [] },
      { role: 'user' as const, text: 'second', toolUses: [] },
      { role: 'assistant' as const, text: 'answer', toolUses: [] },
    ],
  }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  expect(await texts(ui)).toContain('Tour 2')
  await ui.unmount()
})

test('the context fill is orange from 70 %', async ($, on) => {
  mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000, tokens: 150000, percent: 75 }, rateLimits: [], cost: { usd: 1 } } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Text', text: /75 %/ }))?.props.color).toBe('warning')
  await ui.unmount()
})

test('the session row leads the band, whatever the load order', async ($, on) => {
  mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: usage(1) }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  let order: string[] = []
  on('ui.render', { component: 'AbovePromptList' }, ($, e) => {
    order = e.props.rows.map(row => row.plugin)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const row = (plugin: string) => ({ plugin, tree: { type: 'Box', props: {}, children: [] } })
  const ui = await $.ui.mount({
    plugin: 'session-manager',
    component: 'AbovePromptList',
    requestId: 'list',
    surface: 'desktop',
    props: { ...BAND.props, rows: [row('docker-wrapper'), row('other'), row('session-manager')] },
  } as never)
  expect(order).toEqual(['session-manager', 'docker-wrapper', 'other'])
  await ui.unmount()
})

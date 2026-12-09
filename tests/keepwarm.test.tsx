import { expect, mock, test } from 'claude-code/testing'
import type { Plugin } from 'claude-code/testing'
import type { SelectOption, SessionUsage, TurnCompleteInput } from 'claude-code'

const BAND = { plugin: 'session-manager', component: 'AbovePrompt', requestId: 'band', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 120, scroll: { offset: 0, bodyRows: 1 }, view: {} } } as const

const USAGE: SessionUsage = { startedAt: 0, context: { window: 200000, tokens: 20000, percent: 10 }, rateLimits: [] }

const TURN: TurnCompleteInput = {
  answer: 'ok',
  durationMs: 2000,
  isAborted: false,
  turnId: 't-1',
  reason: 'answer',
  usage: { input_tokens: 10, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, model: 'model-a' },
}

// Stand in for the cache-tax mod: each adds `$.cacheTax` in engine.create, as the real one does.
// An inline plugin runs on its own and sees none of this file's values, hence one literal each.
const OPEN_TAX: Plugin = {
  name: 'cache-tax',
  register: on => {
    on('engine.create', async (_$, e, next) => {
      const beneath = await next(e)
      const status = { keepwarm: 'on', leftMs: 11_520_000, always: false, cold: false, stopped: null, pingSkipped: false } as const
      return { ...beneath, cacheTax: { status: async () => status } }
    })
  },
}

const STOPPED_TAX: Plugin = {
  name: 'cache-tax',
  register: on => {
    on('engine.create', async (_$, e, next) => {
      const beneath = await next(e)
      const status = { keepwarm: 'stopped', leftMs: 0, always: false, cold: false, stopped: 'reads were zero', pingSkipped: false } as const
      return { ...beneath, cacheTax: { status: async () => status } }
    })
  },
}

// A cache-tax whose window loses a minute at each status read, so a read while drawing shows; /keepwarm off closes it.
const COUNTED_TAX: Plugin = {
  name: 'cache-tax',
  register: on => {
    let isOpen = true
    let reads = 0
    on('engine.create', async (_$, e, next) => {
      const beneath = await next(e)
      const status = async () => {
        reads += 1
        const leftMs = isOpen ? 11_580_000 - reads * 60_000 : 0
        return { keepwarm: isOpen ? 'on' : 'off', leftMs, always: false, cold: false, stopped: null, pingSkipped: false } as const
      }
      return { ...beneath, cacheTax: { status } }
    })
    on('command.run', (_$, e) => {
      isOpen = e.args !== 'off'
      return { text: '' }
    })
  },
}

async function keepwarmLabel(ui: { find: (query: { type: 'Select'; key: string }) => Promise<{ props: Record<string, unknown> } | undefined> }): Promise<string | undefined> {
  const options = ((await ui.find({ type: 'Select', key: 'keepwarm' }))?.props.options ?? []) as ReadonlyArray<SelectOption>
  return options[0]?.label
}

async function texts(ui: { findAll: (query: { type: 'Text' }) => Promise<ReadonlyArray<{ text: string }>> }): Promise<string[]> {
  return (await ui.findAll({ type: 'Text' })).map(one => one.text)
}

test('without cache-tax there is no keep-warm picto, the rest of the band shows', async ($, on) => {
  mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: USAGE }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Select', key: 'keepwarm' })).toBe(undefined)
  expect(await texts(ui)).toContain('Tour 0')
  await ui.unmount()
})

test('an open window shows its time and the list runs /keepwarm', { plugins: [OPEN_TAX] }, async ($, on) => {
  mock.clock(on, { now: 0 })
  const runs: Array<{ command: string; args: string }> = []
  on('session.usage', () => ({ value: USAGE }))
  on('command.run', (_, e) => {
    runs.push({ command: e.command, args: e.args })
    return { text: '' }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  const select = await ui.find({ type: 'Select', key: 'keepwarm' })
  expect(select?.props.value).toBe('current')
  const options = (select?.props.options ?? []) as ReadonlyArray<SelectOption>
  expect(options.map(option => option.label)).toEqual([
    '🔥 3 h 12',
    'Désactivé (toutes les sessions)',
    '1 h',
    '3 h',
    '6 h',
    'Toujours (toutes les sessions)',
  ])
  await ui.select({ key: 'keepwarm', value: 'current' })
  expect(runs).toEqual([])
  await ui.select({ key: 'keepwarm', value: '3h' })
  expect(runs).toEqual([{ command: 'keepwarm', args: '3h' }])
  await ui.unmount()
})

// clock.set runs every one-second tick on the way: longer than the default 5 s.
test('a warm cache kept by keep-warm shows no countdown', { plugins: [OPEN_TAX], timeoutMs: 20_000 }, async ($, on) => {
  const clock = mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: USAGE }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  await $.turn.complete(TURN)
  await clock.set(55 * 60_000)
  expect(await ui.find({ type: 'Text', text: /⏳|maintenu/ })).toBe(undefined)
  expect(await ui.find({ type: 'Select', key: 'keepwarm' })).not.toBe(undefined)
  await ui.unmount()
})

test('a stopped keep-warm shows arrêté and its reason in the list', { plugins: [STOPPED_TAX] }, async ($, on) => {
  mock.clock(on, { now: 0 })
  const runs: string[] = []
  on('session.usage', () => ({ value: USAGE }))
  on('command.run', (_, e) => {
    runs.push(e.command)
    return { text: '' }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  const options = ((await ui.find({ type: 'Select', key: 'keepwarm' }))?.props.options ?? []) as ReadonlyArray<SelectOption>
  expect(options[0]).toEqual({ value: 'current', label: '⚠ arrêté' })
  expect(options[1]).toEqual({ value: 'reason', label: 'ℹ reads were zero' })
  await ui.select({ key: 'keepwarm', value: 'reason' })
  expect(runs).toEqual([])
  const redrawn = await ui.find({ type: 'Select', key: 'keepwarm' })
  expect(redrawn?.props.value).toBe('current')
  expect(((redrawn?.props.options ?? []) as ReadonlyArray<SelectOption>)[0]?.label).toBe('⚠ arrêté')
  await ui.unmount()
})

test('a refusal in the command output shows in a toast', { plugins: [OPEN_TAX] }, async ($, on) => {
  mock.clock(on, { now: 0 })
  const toasts: string[] = []
  on('session.usage', () => ({ value: USAGE }))
  on('command.run', () => ({ text: '\u001b[33mkeepwarm needs a turn first\u001b[0m\nsee /cache-tax' }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  await ui.select({ key: 'keepwarm', value: '1h' })
  expect(toasts).toEqual(['keepwarm needs a turn first'])
  await ui.unmount()
})

test('the band reads keep-warm by the minute, never while drawing', { plugins: [COUNTED_TAX] }, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 })
  on('session.usage', () => ({ value: USAGE }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  expect(await keepwarmLabel(ui)).toBe('🔥 3 h 12')
  // At 60 s the minute redraw comes before the keep-warm read is due: the band keeps the start's read.
  await clock.advance(59_000)
  expect(await keepwarmLabel(ui)).toBe('🔥 3 h 12')
  await clock.advance(1_000)
  expect(await keepwarmLabel(ui)).toBe('🔥 3 h 11')
  await ui.unmount()
})

test('a /keepwarm choice shows its new state at once', { plugins: [COUNTED_TAX] }, async ($, on) => {
  mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: USAGE }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  await ui.select({ key: 'keepwarm', value: 'off' })
  expect(await keepwarmLabel(ui)).toBe('❄ keep-warm')
  await ui.unmount()
})

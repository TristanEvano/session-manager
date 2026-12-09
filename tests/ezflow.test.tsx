import { expect, mock, test } from 'claude-code/testing'
import type { Plugin } from 'claude-code/testing'
import type { SessionUsage } from 'claude-code'

const BAND = { plugin: 'session-manager', component: 'AbovePrompt', requestId: 'band', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 120, scroll: { offset: 0, bodyRows: 1 }, view: {} } } as const

const USAGE: SessionUsage = { startedAt: 0, context: { window: 200000, tokens: 20000, percent: 10 }, rateLimits: [] }

// Stand in for the ez-flow mod: /ez-flow opens its pane, `$.ezflow` tells whether it is shown and closes it.
const EZFLOW: Plugin = {
  name: 'ez-flow',
  register: on => {
    let isOpen = false
    on('engine.create', async (_$, e, next) => {
      const beneath = await next(e)
      const closePane = async () => {
        isOpen = false
        await beneath.ui.log('ez-flow closed')
      }
      return { ...beneath, ezflow: { isPaneShown: async () => isOpen, closePane } }
    })
    on('command.run', { command: 'ez-flow' }, async $ => {
      isOpen = true
      await $.ui.log('ez-flow open')
      return {}
    })
  },
}

test('without ez-flow there is no 🚢 button', async ($, on) => {
  mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: USAGE }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Button', key: 'ezflow' })).toBe(undefined)
  await ui.unmount()
})

test('with ez-flow the 🚢 button opens its pane through /ez-flow, then closes it', { plugins: [EZFLOW] }, async ($, on) => {
  mock.clock(on, { now: 0 })
  const logs: string[] = []
  on('session.usage', () => ({ value: USAGE }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.log', (_, e) => {
    logs.push(e.text)
    return { value: undefined }
  })
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Button', key: 'ezflow' }))?.props.label).toBe('Ouvrir ou fermer le panneau ez-flow')
  await ui.press({ key: 'ezflow' })
  await ui.press({ key: 'ezflow' })
  expect(logs).toEqual(['ez-flow open', 'ez-flow closed'])
  await ui.unmount()
})

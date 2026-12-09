import { expect, mock, test } from 'claude-code/testing'
import type { Plugin } from 'claude-code/testing'
import type { SessionUsage } from 'claude-code'

const BAND = { plugin: 'session-manager', component: 'AbovePrompt', requestId: 'band', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 120, scroll: { offset: 0, bodyRows: 1 }, view: {} } } as const

const USAGE: SessionUsage = { startedAt: 0, context: { window: 200000, tokens: 20000, percent: 10 }, rateLimits: [] }

// Stand in for the routine mod: it lends `$.routine.togglePane` in engine.create and logs each toggle.
const ROUTINE: Plugin = {
  name: 'routine',
  register: on => {
    let isOpen = false
    on('engine.create', async (_$, e, next) => {
      const beneath = await next(e)
      const togglePane = async () => {
        isOpen = !isOpen
        await beneath.ui.log(`routine ${isOpen ? 'open' : 'closed'}`)
        return isOpen
      }
      return { ...beneath, routine: { togglePane, isPaneShown: async () => isOpen } }
    })
  },
}

test('without routine there is no 🧭 button', async ($, on) => {
  mock.clock(on, { now: 0 })
  on('session.usage', () => ({ value: USAGE }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/dev/app', surface: null, isInteractive: true })
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Button', key: 'routine' })).toBe(undefined)
  await ui.unmount()
})

test('with routine the 🧭 button opens then closes its pane', { plugins: [ROUTINE] }, async ($, on) => {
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
  const button = await ui.find({ type: 'Button', key: 'routine' })
  expect(button?.props.label).toBe('Ouvrir ou fermer le panneau routine')
  await ui.press({ key: 'routine' })
  await ui.press({ key: 'routine' })
  expect(logs).toEqual(['routine open', 'routine closed'])
  await ui.unmount()
})

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderInput, TurnCompleteInput } from 'claude-code'

import {
  afterTurn,
  cacheLeftMs,
  cacheText,
  cacheTone,
  contextBar,
  contextTone,
  countTurns,
  emptyTurn,
  fmtUsd,
  isKeepwarmDue,
  isKeptWarm,
  KEEPWARM_CHOICES,
  keepwarmText,
  sameKeepwarm,
  shouldAdvance,
  startTurn,
  visibleParts,
} from './metrics'
import type { KeepwarmView, Turn } from './metrics'

const TICK_MS = 1_000
const PLUGIN = 'session-manager'

export const turn = atom({ plugin: 'session-manager', key: 'turn' } as const, emptyTurn())
// When the band was last drawn: the render reads it instead of the clock.
export const drawnAt = atom({ plugin: 'session-manager', key: 'drawnAt' } as const, 0)
export const isHidden = atom({ plugin: 'session-manager', key: 'isHidden' } as const, false)
// cache-tax's status reads the clock: the render reads this copy instead.
export const keepwarm = atom({ plugin: 'session-manager', key: 'keepwarm' } as const, null)
// Whether the routine mod lends its pane toggle: the 🧭 button shows only then.
export const hasRoutine = atom({ plugin: 'session-manager', key: 'hasRoutine' } as const, false)
// Whether the ez-flow mod is installed (it lends `$.ezflow`): the 🚢 button shows only then.
export const hasEzflow = atom({ plugin: 'session-manager', key: 'hasEzflow' } as const, false)

const TONE_COLOR = { normal: undefined, warning: 'warning', error: 'error' } as const

type TickState = { keepwarmAt: number }

async function tick($: EngineInterface, state: TickState): Promise<void> {
  const now = await $.clock.now()
  if (isKeepwarmDue(state.keepwarmAt, now)) {
    state.keepwarmAt = now
    await refreshKeepwarm($)
  }
  const last = await read($, turn)
  const keptWarm = isKeptWarm(await read($, keepwarm))
  if (shouldAdvance(await read($, drawnAt), now, last.lastAnswerAt, keptWarm)) {
    await update($, drawnAt, () => now)
  }
}

// Written only when the band would change, so a read never redraws it for nothing.
async function refreshKeepwarm($: EngineInterface): Promise<void> {
  const view = await readKeepwarm($)
  if (!sameKeepwarm(await read($, keepwarm), view)) {
    await update($, keepwarm, () => view)
  }
}

async function sessionCostUsd($: EngineInterface): Promise<number | null> {
  return (await $.session.usage()).cost?.usd ?? null
}

// The first turn's cost starts from the total at start; a reload keeps the count.
async function startCost($: EngineInterface): Promise<void> {
  const costUsd = await sessionCostUsd($)
  const last = await read($, turn)
  if (last.count === 0 && last.lastCostUsd === null && costUsd !== null) {
    await update($, turn, () => startTurn(costUsd))
  }
}

// A conversation already under way (resumed, or the mod loaded mid-session) counts its past turns.
async function startCount($: EngineInterface): Promise<void> {
  if ((await read($, turn)).count !== 0) {
    return
  }
  const rows = await $.session.messages()
  if ('deny' in rows) {
    return
  }
  const count = countTurns(rows)
  if (count > 0) {
    await update($, turn, last => (last.count === 0 ? { ...last, count } : last))
  }
}

// After /clear or a resume the process goes on with another conversation.
async function restart($: EngineInterface, isResumed: boolean): Promise<void> {
  const costUsd = await sessionCostUsd($)
  const now = await $.clock.now()
  await update($, turn, () => startTurn(costUsd))
  if (isResumed) {
    await startCount($).catch(() => undefined)
  }
  await update($, drawnAt, () => now)
}

async function recordTurn($: EngineInterface, e: TurnCompleteInput): Promise<void> {
  const now = await $.clock.now()
  const costUsd = await sessionCostUsd($)
  const outputTokens = e.usage?.output_tokens ?? null
  await update($, turn, last => afterTurn(last, { durationMs: e.durationMs, outputTokens, costUsd, at: now }))
  await refreshKeepwarm($)
  await update($, drawnAt, () => now)
}

// Null when cache-tax is not installed or its status fails.
export async function readKeepwarm($: EngineInterface): Promise<KeepwarmView | null> {
  try {
    // Absent noun: the call throws, caught below. The loader refuses `$.cacheTax?.`.
    const { keepwarm, leftMs, always, cold, stopped, pingSkipped } = await $.cacheTax!.status()
    return { keepwarm, leftMs, always, cold, stopped, pingSkipped }
  } catch {
    return null
  }
}

// True when the routine mod is installed and lends `$.routine.togglePane`.
async function detectRoutine($: EngineInterface): Promise<void> {
  let isThere = false
  try {
    // Absent noun: the call throws, caught below. The loader refuses `$.routine?.`.
    await $.routine!.isPaneShown()
    isThere = true
  } catch {
    isThere = false
  }
  await update($, hasRoutine, () => isThere)
}

// True when the ez-flow mod is installed and lends `$.ezflow`.
async function detectEzflow($: EngineInterface): Promise<void> {
  let isThere = false
  try {
    // Absent noun: the call throws, caught below.
    await $.ezflow!.isPaneShown()
    isThere = true
  } catch {
    isThere = false
  }
  await update($, hasEzflow, () => isThere)
}

// Closes ez-flow's pane when shown, else opens it through /ez-flow, which fills it with the saved run.
async function toggleEzflow($: EngineInterface): Promise<void> {
  try {
    if (await $.ezflow!.isPaneShown()) await $.ezflow!.closePane()
    else await $.command.run({ command: 'ez-flow' })
  } catch {
    $.ui.toast('ez-flow : le panneau n\'a pas pu s\'ouvrir')
  }
}

async function toggleRoutine($: EngineInterface): Promise<void> {
  try {
    await $.routine!.togglePane()
  } catch {
    $.ui.toast('routine : le panneau n\'a pas pu s\'ouvrir')
  }
}

// First line of a command's output, without escape sequences or control characters.
function firstLine(text: string): string {
  const line = text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/)[0] ?? ''
  return line.replace(/[\u0000-\u001f\u007f]/g, '').trim()
}

async function runChoice($: EngineInterface, args: string): Promise<void> {
  try {
    const { text } = await $.command.run({ command: 'keepwarm', args })
    // cache-tax reports a refusal in its output, without throwing.
    const said = firstLine(text ?? '')
    if (said !== '') {
      $.ui.toast(said)
    }
  } catch {
    $.ui.toast('keep-warm : la commande a échoué')
  }
}

// `current` and `reason` run nothing: the redraw puts the Select back on the state.
async function runKeepwarm($: EngineInterface, value: string): Promise<void> {
  const choice = KEEPWARM_CHOICES.find(one => one.value === value)
  if (choice !== undefined) {
    await runChoice($, choice.args)
    await refreshKeepwarm($)
  }
  const now = await $.clock.now()
  await update($, drawnAt, () => now)
}

function keepwarmOptions(view: KeepwarmView) {
  const reason = view.stopped === null ? [] : [{ value: 'reason', label: `ℹ ${view.stopped}` }]
  const choices = KEEPWARM_CHOICES.map(({ value, label }) => ({ value, label }))
  return [{ value: 'current', label: keepwarmText(view) }, ...reason, ...choices]
}

// The cost in two parts: the last turn (dropped when narrow or unknown), then the session total.
function costParts(current: Turn, sessionUsd: number | undefined, showTurnCost: boolean): { turn: string | null; session: string } | null {
  if (sessionUsd === undefined) {
    return null
  }
  const turnUsd = current.turnUsd === null || !showTurnCost ? null : `$${fmtUsd(current.turnUsd)} │ `
  return { turn: turnUsd, session: `$${fmtUsd(sessionUsd)}` }
}

const DOT = '  ·  '
const BLOCK = '┃'

export async function drawBand($: EngineInterface, e: RenderInput<'AbovePrompt'>) {
  const { Box, Button, Select, Text } = $.ui.resolve(e)
  const current = await read($, turn)
  const usage = await $.session.usage()
  const parts = visibleParts(e.props.bodyColumns)
  const left = cacheLeftMs(current.lastAnswerAt, await read($, drawnAt))
  const speed = parts.speed && current.tokensPerSecond !== null ? `🚀 ${current.tokensPerSecond} tok/s` : null
  const cost = costParts(current, usage.cost?.usd, parts.turnCost)
  const view = await read($, keepwarm)
  const withRoutine = await read($, hasRoutine)
  const withEzflow = await read($, hasEzflow)
  const keptWarm = isKeptWarm(view)
  const cache = cacheText(left, keptWarm)
  const percent = usage.context.percent
  const dot = (key: string) => <Text key={key} dimColor>{DOT}</Text>
  const block = (key: string) => <Text key={key} dimColor>{BLOCK}</Text>

  // Activity: the turn, its speed, its cost and the session's.
  const activity = (
    <Box key="activity">
      <Text weight="semibold">{`Tour ${current.count}`}</Text>
      {speed && dot('dot-speed')}
      {speed && <Text>{speed}</Text>}
      {cost && dot('dot-cost')}
      {cost && <Text>{`💰 ${cost.turn ?? ''}`}</Text>}
      {cost && <Text weight="semibold">{cost.session}</Text>}
    </Box>
  )
  // The cache and its keep-warm side by side: both speak of cache-tax's cache.
  const cacheBlock =
    cache || view ? (
      <Box key="cache-group">
        {cache && <Text color={TONE_COLOR[cacheTone(left, keptWarm)]}>{cache}</Text>}
        {cache && view && <Text>{'  '}</Text>}
        {view && (
          <Select key="keepwarm" value="current" options={keepwarmOptions(view)} onSelect={value => void runKeepwarm($, value).catch(() => undefined)} />
        )}
      </Box>
    ) : null
  // The context fill, then the button that hides the band.
  const tail = (
    <Box key="tail">
      {percent !== undefined && (
        <Text color={TONE_COLOR[contextTone(percent)]}>{`${contextBar(percent)} ${Math.round(percent)} %`}</Text>
      )}
      {percent !== undefined && <Text>{'   '}</Text>}
      {withRoutine && (
        <Button key="routine" plain label="Ouvrir ou fermer le panneau routine" onPress={() => void toggleRoutine($)}>
          <Text>🧭</Text>
        </Button>
      )}
      {withRoutine && <Text>{'  '}</Text>}
      {withEzflow && (
        <Button key="ezflow" plain label="Ouvrir ou fermer le panneau ez-flow" onPress={() => void toggleEzflow($)}>
          <Text>🚢</Text>
        </Button>
      )}
      {withEzflow && <Text>{'  '}</Text>}
      <Button key="hide" plain dimColor label="Masquer le bandeau" onPress={() => update($, isHidden, () => true)}>
        <Text>×</Text>
      </Button>
    </Box>
  )
  const blocks = [activity, cacheBlock, tail].filter(item => item !== null)
  return (
    // Three blocks spread over the whole width, a thin rule between them.
    <Box width="100%" justifyContent="space-between">
      {blocks.flatMap((item, index) => (index === 0 ? [item] : [block(`block-${index}`), item]))}
    </Box>
  )
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await startCost($).catch(() => undefined)
    await startCount($).catch(() => undefined)
    await refreshKeepwarm($).catch(() => undefined)
    await detectRoutine($).catch(() => undefined)
    await detectEzflow($).catch(() => undefined)
    const state: TickState = { keepwarmAt: await $.clock.now() }
    // The only periodic redraw: drawnAt moves by the minute, by the second in the cache's last minute.
    $.clock.every(TICK_MS, () => void tick($, state).catch(() => undefined))
    return started
  })

  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear' || e.reason === 'resume') {
      await restart($, e.reason === 'resume')
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId !== undefined) {
      return done
    }
    await recordTurn($, e)
    return done
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if ((await read($, isHidden)) || e.props.hasSurvey) {
      return next(e)
    }
    return drawBand($, e)
  })

  // The session's row leads the band, whatever order the mods loaded in.
  on('ui.render', { component: 'AbovePromptList' }, async ($, e, next) => {
    const mine = e.props.rows.filter(row => row.plugin === PLUGIN)
    const others = e.props.rows.filter(row => row.plugin !== PLUGIN)
    return next({ ...e, props: { ...e.props, rows: [...mine, ...others] } })
  }).catch(($, e, next) => next(e))
}

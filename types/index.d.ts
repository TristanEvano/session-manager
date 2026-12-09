export type Turn = {
  count: number
  lastAnswerAt: number | null
  tokensPerSecond: number | null
  turnUsd: number | null
  lastCostUsd: number | null
}

export type KeepwarmView = {
  keepwarm: 'on' | 'off' | 'stopped'
  leftMs: number
  always: boolean
  cold: boolean | null
  stopped: string | null
  pingSkipped: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'session-manager': { turn: Turn; drawnAt: number; isHidden: boolean; keepwarm: KeepwarmView | null; hasRoutine: boolean; hasEzflow: boolean }
  }
  // Provided by the cache-tax mod; absent when it is not installed.
  interface EngineInterface {
    cacheTax?: { status: () => Promise<KeepwarmView & Record<string, unknown>> }
    // Provided by the routine mod; absent when it is not installed.
    routine?: { togglePane: () => Promise<boolean>; isPaneShown: () => Promise<boolean> }
    // Provided by the ez-flow mod; absent when it is not installed. Its pane opens through /ez-flow.
    ezflow?: { isPaneShown: () => Promise<boolean>; closePane: () => Promise<void> }
  }
}

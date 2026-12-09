export type ChainState = 'waiting' | 'working' | 'attention' | 'done' | 'landed' | 'failed'

export type LinkDef = { ccdId: string; label: string }

export type Roster = { parentCcdId?: string; parentTitle?: string; links: LinkDef[] }

export type SelfRecord = { chainId: string; role: 'parent' | 'child'; index?: number }

export type View =
  | { role: 'parent'; roster: Roster; states: string[] }
  | { role: 'child'; roster: Roster; states: string[]; mi: number }
  | null

declare module 'claude-code' {
  interface PluginState {
    'chain-reaction-band': { view: View; open: boolean }
  }
}

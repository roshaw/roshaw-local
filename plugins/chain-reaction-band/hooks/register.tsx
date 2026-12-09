import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { LinkDef, Roster, SelfRecord, View } from '../types'

const DIR = 'C:/Users/Roshaw/.claude/chain-reaction'

const viewAtom = atom({ plugin: 'chain-reaction-band', key: 'view' } as const, null as View)
// Collapsed by default: the parent band shows one compact line; the toggle Button flips this.
const openAtom = atom({ plugin: 'chain-reaction-band', key: 'open' } as const, false)

const DOT: Record<string, { g: string; c: string }> = {
  waiting: { g: '\u25CF', c: '#8A8A8A' },
  working: { g: '\u25CF', c: '#2563EB' },
  attention: { g: '\u25C9', c: '#D99200' },
  done: { g: '\u2713', c: '#1A9E5C' },
  landed: { g: '\u2713', c: '#1A9E5C' },
  failed: { g: '\u25CF', c: '#D32F2F' },
}

const bare = (s: string) => s.replace(/^local_/, '')
const withLocal = (s: string) => (s.startsWith('local_') ? s : `local_${s}`)
const dot = (s: string) => DOT[s] ?? DOT.waiting
// Read a `.state` file's content into a known status token. A link SHOULD write a bare
// word (waiting|working|attention|done|landed|failed), but some write a JSON blob like
// {"state":"done"} for debugging — accept EITHER, so a done/landed link never silently
// paints grey `waiting` (the recurring band↔reality mismatch). Unknown/empty → waiting.
const parseState = (raw: string | null): string => {
  if (!raw) return 'waiting'
  const t = raw.trim()
  if (DOT[t]) return t
  try {
    const o = JSON.parse(t) as { state?: unknown; status?: unknown }
    const v = typeof o?.state === 'string' ? o.state : typeof o?.status === 'string' ? o.status : ''
    if (DOT[v]) return v
  } catch {
    /* not JSON — fall through to waiting */
  }
  return 'waiting'
}
// Generic, repo-agnostic: show at most 16 chars of any band-controlled label, … if longer.
// (Clickable chips show the target session's TITLE verbatim — the mod can't truncate those;
//  the chain keeps them short by titling each session with a <=16-char label. See SKILL.md.)
const trunc = (s: string) => (s.length > 16 ? `${s.slice(0, 16)}…` : s)

// --- SVG status icons (desktop/vscode). Real shapes in the locked palette, not text glyphs. ---
const RIM: Record<string, string> = { attention: '#6B4E00' }
// Icon size — tune these three to resize every icon (strip + per-row).
const ICON_W = 24
const ICON_H = 22
const R = 8

// One status icon as SVG markup, its disc centered at cx.
function svgIcon(st: string, cx: number): string {
  const c = dot(st).c
  const cy = ICON_H / 2
  if (st === 'attention') {
    // amber disc, dark rim + inner dot — the ◉ "needs attention" look
    return (
      `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${c}" stroke="${RIM.attention}" stroke-width="2"/>` +
      `<circle cx="${cx}" cy="${cy}" r="${R * 0.38}" fill="${RIM.attention}"/>`
    )
  }
  if (st === 'landed' || st === 'done') {
    // green disc + white check — delivered (committed/reviewed) or shipped (landed).
    // A finished link always writes `done`; `landed` is rarely written, so `done`
    // must carry the delivered ✓ or the band shows plain discs forever.
    return (
      `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${c}"/>` +
      `<path d="M ${cx - R * 0.45} ${cy + R * 0.05} l ${R * 0.3} ${R * 0.33} l ${R * 0.6} -${R * 0.68}" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
    )
  }
  return `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${c}"/>`
}

// The status strip (or a single icon) as one SVG document.
function svgStrip(states: string[]): string {
  const w = Math.max(ICON_W, states.length * ICON_W)
  const body = states.map((st, k) => svgIcon(st, ICON_W / 2 + k * ICON_W)).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${ICON_H}" width="${w}" height="${ICON_H}">${body}</svg>`
}

async function compute($: any): Promise<View> {
  const readText = async (path: string): Promise<string | null> => {
    try {
      return await $.fs.read(path)
    } catch {
      return null
    }
  }

  let myTx = ''
  try {
    myTx = bare(await $.session.id())
  } catch {
    return null
  }

  const recRaw = await readText(`${DIR}/self.${myTx}.json`)
  if (!recRaw) return null
  let rec: SelfRecord
  try {
    rec = JSON.parse(recRaw) as SelfRecord
  } catch {
    return null
  }

  const rosterRaw = await readText(`${DIR}/${rec.chainId}.roster.json`)
  if (!rosterRaw) return null
  let roster: Roster
  try {
    roster = JSON.parse(rosterRaw) as Roster
  } catch {
    return null
  }
  if (!roster || !Array.isArray(roster.links) || roster.links.length === 0) return null

  const states: string[] = []
  for (let i = 0; i < roster.links.length; i += 1) {
    states.push(parseState(await readText(`${DIR}/${rec.chainId}.${i}.state`)))
  }

  if (rec.role === 'parent') return { role: 'parent', roster, states }
  if (typeof rec.index === 'number' && rec.index >= 0 && rec.index < roster.links.length) {
    return { role: 'child', roster, states, mi: rec.index }
  }
  return null
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const refresh = async () => {
      const vm = await compute($)
      await update($, viewAtom, () => vm)
    }
    await refresh()
    $.clock.every(2000, () => {
      void refresh()
    })
    await $.command.register({ name: 'chain', description: 'Expand/collapse the chain band' })
    return next(e)
  })

  // Fallback toggle that does not depend on a Button rendering/clicking in the band.
  on('command.run', { command: 'chain' }, async ($) => {
    await update($, openAtom, v => !v)
    return {}
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // Subscribe to the 2s pump (its write redraws us hands-off) BUT render the
    // freshest on-disk state, not the atom's possibly-stale snapshot. The band
    // only renders when its own session gets a render pass; a watcher/parent
    // sits idle while a sibling link works for minutes, so a cached `waiting`
    // would linger and the band would appear to jump waiting→done, skipping
    // `working` entirely. Recomputing here means every render shows current
    // state — never a stale snapshot. (chain-band waiting→done jump, 2026-12-04)
    await read($, viewAtom)
    const vm = await compute($)
    if (!vm) return next(e)

    const { Box, Text, Markdown, Button, Svg } = $.ui.resolve(e)

    const chip = (l: LinkDef, st: string) => (
      <Box key={l.ccdId} flexDirection="row" alignItems="center" gap="xs">
        <Text color={dot(st).c}>{dot(st).g}</Text>
        <Markdown text={`[${l.label}](#${withLocal(l.ccdId)})`} />
      </Box>
    )

    if (vm.role === 'parent') {
      const { roster, states } = vm
      const total = roster.links.length
      const done = states.filter(s => s === 'done' || s === 'landed').length
      const open = await read($, openAtom)

      // ▸ when collapsed (press to expand), ▾ when expanded (press to collapse).
      const toggle = (
        <Button key="cr-toggle" onPress={() => { void update($, openAtom, v => !v) }}>
          {open ? 'hide' : 'show'}
        </Button>
      )
      const progress = <Text dimColor>Прогрес {done}/{total}</Text>

      // One icon (SVG if available, else the text glyph).
      const icon = (st: string) =>
        Svg ? (
          <Svg alt={st} source={svgStrip([st])} width={ICON_W} height={ICON_H} />
        ) : (
          <Text color={dot(st).c}>{dot(st).g}</Text>
        )

      if (open) {
        // Expanded: a vertical list — each row is the SVG icon + a clickable chip (navigates).
        return (
          <Box flexDirection="column" gap="xs">
            {roster.links.map((l, i) => (
              <Box key={l.ccdId} flexDirection="row" alignItems="center" gap="sm">
                {icon(states[i])}
                <Markdown text={`[${l.label}](#${withLocal(l.ccdId)})`} />
                <Text dimColor>{states[i]}</Text>
              </Box>
            ))}
            <Box flexDirection="row" alignItems="center" justifyContent="space-between" gap="sm">
              {progress}
              {toggle}
            </Box>
          </Box>
        )
      }

      // Collapsed: one compact, non-clickable line — toggle + progress + dot strip + now.
      const nowIdx = states.findIndex(s => s === 'attention' || s === 'working')
      const i = nowIdx === -1 ? total - 1 : nowIdx
      const nowState = states[i]
      const nowLabel = roster.links[i].label
      return (
        <Box flexDirection="row" alignItems="center" justifyContent="space-between" gap="sm">
          <Box flexDirection="row" alignItems="center" gap="sm">
            {progress}
            {Svg ? (
              <Svg
                alt={`chain status: ${states.join(' ')}`}
                source={svgStrip(states)}
                width={Math.max(ICON_W, states.length * ICON_W)}
                height={ICON_H}
              />
            ) : (
              <Box flexDirection="row" gap="xs">
                {states.map((st, k) => (
                  <Text key={k} color={dot(st).c}>{dot(st).g}</Text>
                ))}
              </Box>
            )}
            <Text dimColor>now:</Text>
            <Text color={dot(nowState).c}>{dot(nowState).g}</Text>
            <Text>{trunc(nowLabel)}</Text>
            <Text dimColor>{nowState}</Text>
          </Box>
          {toggle}
        </Box>
      )
    }

    const { roster, states, mi } = vm
    const links = roster.links
    const row: unknown[] = []
    row.push(<Text dimColor>{'\u2191'}</Text>)
    row.push(<Markdown text={`[${roster.parentTitle || 'chain'}](#${withLocal(roster.parentCcdId || '')})`} />)
    if (links[mi - 1]) {
      row.push(<Text dimColor>{'\u2190'}</Text>)
      row.push(chip(links[mi - 1], states[mi - 1]))
    }
    row.push(
      <Box flexDirection="row" alignItems="center" gap="xs">
        <Text color={dot(states[mi]).c}>{dot(states[mi]).g}</Text>
        <Text bold>{trunc(links[mi].label)}</Text>
      </Box>
    )
    if (links[mi + 1]) {
      row.push(chip(links[mi + 1], states[mi + 1]))
      row.push(<Text dimColor>{'\u2192'}</Text>)
    }

    return (
      <Box flexDirection="row" flexWrap="wrap" alignItems="center" gap="sm">
        {row}
      </Box>
    )
  })
}

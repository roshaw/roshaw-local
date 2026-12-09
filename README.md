# roshaw-local

Roshaw's local Claude Code mods, published as a plugin marketplace so the desktop app
loads them as **desktop-managed** plugins (a local `directory` marketplace is NOT loaded
in desktop-spawned sessions on build ≥ 2.1.335 — it must be a real marketplace repo).

## Plugins

### chain-reaction-band
Status band above the prompt for the `roshaw-chain-reaction` task chain: one SVG status
icon per link, a `now:` indicator, and a collapsible list of click-to-jump links. It only
*reads* small state files under `~/.claude/chain-reaction/`; the chain skill writes them.

## Install (Claude desktop app)

Click **+** next to the prompt box → **Plugins** → **Add marketplace** → `roshaw/roshaw-local`
→ then **Add plugin** → `chain-reaction-band`. Restart to load it. Edits ship by pushing to
this repo and re-syncing the marketplace in the same Plugins panel.

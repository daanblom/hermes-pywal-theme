/**
 * pywal-theme — ships the current pywal palette as a REAL Hermes desktop theme.
 *
 * Why a plugin and not a skin: the desktop converts a backend skin with a
 * "naive token converter" (themes/skin.ts) that seeds only ~6 keys
 * (background / foreground / accent / border / muted / error) and *derives*
 * every other surface with color-mix(). That is why a multi-colour skin reads
 * as "only the background changed". The shipped themes are hand-authored
 * DesktopTheme token sets instead.
 *
 * WHAT THIS THEME CHANGES (deliberately narrow — it is not a re-skin):
 *   1. Background / surfaces stay DARK. They only lift from the palette's own
 *      neutral slots (color0 / color8), never toward a hue, so the app keeps
 *      its dark feel.
 *   2. TEXT, ICONS and the STATUS BAR are recoloured. They all derive from
 *      `--ui-base` (= --theme-foreground), which pywal writes near-NEUTRAL, so
 *      by default every glyph reads grey. `--ui-base` is blended toward a
 *      palette hue, which colours the whole type layer (the app's own opacity
 *      ladder for primary/secondary/tertiary text is preserved).
 *   3. The app's BLUE and PURPLE accents (`--theme-primary` / `--theme-midground`
 *      = #0053fd / #8585ff, plus `--ui-accent`, `--ui-accent-secondary`,
 *      `--dt-primary`) are bound to palette slots.
 *   4. The semantic colours (`--ui-red/green/yellow/blue/purple/cyan/orange`,
 *      `--ui-status-warning`) are literals in styles.css, reachable only via
 *      customCSS — mapped from the palette's ANSI slots the way a colourscheme
 *      does (1 red, 2 green, 3 yellow, 4 blue, 5 magenta, 6 cyan). The diff
 *      colours are color-mix() of --ui-green/--ui-red, so they follow.
 *   5. The embedded terminal gets the palette's full 16-colour ANSI set.
 *
 * NOT reachable from a theme (by design of the app): chat code-block syntax
 * colours (Shiki with a bundled fixed theme, inline styles) and a few JS-level
 * brand constants.
 *
 * Palette source, in priority order:
 *   1. a folder the user GRANTED this plugin that holds pywal's `colors.json`
 *      (normally `~/.cache/wal`) — grant it once in Settings → Plugins → Pywal
 *      Theme. Read through `ctx.files`, so there is no backend half, no Python
 *      and no network.
 *   2. `palette.json` in the plugin's own data folder, for scripts that drop one
 *      there instead of granting a folder.
 * Re-read every few seconds; a change re-registers the theme in place, so the
 * picker entry and the live paint update with the wallpaper.
 *
 * Folder name MUST equal `id` (desktop-plugins/pywal-theme/plugin.js).
 * A short diagnostic lands in the same data folder as `status.json`.
 */

import { atom, Button, ListRow, requestTheme, THEMES_AREA, useTheme, useValue } from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'pywal-theme'
// Bumped on every behavioural edit so the diagnostic file shows WHICH code
// version wrote it (a stale plugin instance can linger after a hot reload).
const V = 10
// Distinct from the "pywal" *skin* name so both can coexist in the picker.
const THEME_NAME = 'pywal-desktop'
const THEME_LABEL = 'Pywal'
const PALETTE_FILE = 'palette.json'
// pywal's own output. Looked for inside a folder the user granted the plugin;
// `wal/colors.json` covers granting the parent (~/.cache) instead of the leaf.
const PYWAL_FILES = ['colors.json', 'wal/colors.json']

// ── colour helpers (hex only) ────────────────────────────────────────────────
function hexToRgb(h) {
  let s = String(h).trim().replace('#', '')
  if (s.length === 3) s = s.split('').map(c => c + c).join('')
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]
}
const clamp = v => Math.max(0, Math.min(255, Math.round(v)))
function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => clamp(v).toString(16).padStart(2, '0')).join('')
}
function luminance(h) {
  const [r, g, b] = hexToRgb(h).map(v => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** Blend two hex colours: t=0 → a, t=1 → b. */
function mix(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b)
  return rgbToHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t)
}
/** Readable ink for text drawn ON `color`: near-black, or white on dark ink. */
function ink(color) {
  return luminance(color) > 0.42 ? '#0b0b0d' : '#ffffff'
}
const isHex = v => typeof v === 'string' && /^#?[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(v.trim())

/** Read a palette slot: colors.colorN, else special.<name>, else fallback. */
const pick = (c, sp, slot, fb) => (isHex(c[slot]) ? c[slot] : isHex(sp[slot]) ? sp[slot] : fb)

// ANSI slot → DesktopTerminalPalette key, in pywal's color0..color15 order.
const ANSI = [
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow',
  'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite',
]

/** The embedded terminal's 16-colour ANSI palette, straight from pywal. */
function terminalPalette(c, sp, fg, cursor) {
  const out = { foreground: fg, cursor: cursor || fg }
  ANSI.forEach((name, i) => {
    const v = pick(c, sp, `color${i}`, null)
    if (v) out[name] = v
  })
  return out
}

// ── knobs: re-slot anything from here ────────────────────────────────────────

// SURFACES stay DARK. Every entry resolves to one of the palette's neutral
// slots (color0 = background, color8 = "bright black"), so the background
// picks up no hue. `t` = how far the surface lifts from the background
// (0 = flat background, 1 = the slot itself). Point `slot` at a colour slot
// only if you deliberately want a surface to carry colour.
const SURFACE = {
  rail:      { slot: 'color0', t: 1.00 }, // outer rail / window chrome
  sidebar:   { slot: 'color0', t: 1.00 }, // left rail + Chats panel
  card:      { slot: 'color8', t: 0.50 }, // cards / editor surface
  elevated:  { slot: 'color8', t: 0.50 }, // menus, popovers
  muted:     { slot: 'color8', t: 0.32 }, // muted fills / hovers
  input:     { slot: 'color8', t: 0.50 }, // inputs
  secondary: { slot: 'color8', t: 0.72 }, // secondary buttons
  border:    { slot: 'color8', t: 0.85 }, // borders / strokes
}

// RAISED surfaces: cards, popovers, inputs, the composer, the sidebar's agent
// cards. The app builds these itself from fixed neutral literals (#161618 for
// the theme layer, pure white/black for the portal layer), so left alone they
// come out grey whatever the palette is. `t` = how far a raised surface lifts
// off the background toward `slot`. Default is the accent, so they read as the
// same family as the page; `slot: 'color8'` gives the old neutral result.
const RAISED = { slot: 'color4', t: 0.12 }

// TEXT, ICONS and the STATUS BAR all derive from `--ui-base`
// (= --theme-foreground), which pywal writes near-NEUTRAL — hence grey type.
// Blend it toward a palette hue to colour the whole type layer. 0 = plain grey.
const TEXT = { slot: 'color4', t: 0.32 }

// The app's BLUE and PURPLE accents (#0053fd / #8585ff in Hermes' own UI) are
// bound to these slots.
const ACCENT = { blue: 'color4', purple: 'color5' }

// Your own message bubble keeps the palette's purple.
const BUBBLE = { slot: 'color5', t: 0.45 }

/**
 * The app's OWN design system (the "portal" tokens, app/redesign/tokens/raw.css)
 * hard-codes its brand hues — `--portal-raw-blue #0000f2`, `-blue-ink-dark
 * #8585ff`, plus the violet/pink/red/orange/yellow/green/cyan accents, the badge
 * and message-chip semantics. Everything that looks themed but is NOT a theme
 * token reads these: the send button (`--portal-surface-brand`), links
 * (`--portal-text-brand`), the accent picker, badges, chips, the orb, the active
 * tab underline. Rebinding the raw PRIMITIVES therefore puts the whole palette
 * through that layer at once — every role above them is a `var()`/`color-mix()`
 * of these, so they follow for free.
 *
 * Each raw hue takes the matching ANSI slot (1 red, 2 green, 3 yellow, 4 blue,
 * 5 magenta, 6 cyan, 9 orange). The `-ink-dark` variant is lifted toward the
 * foreground so it stays AA on the dark surfaces the app actually uses; the
 * `-ink-light` variant is deepened for light surfaces.
 */
function portalRawVars(c, sp, bg, fg) {
  const slot = s => pick(c, sp, s, null)
  const bright = v => mix(v, fg, 0.28) // AA-lifted ink for dark surfaces
  const deep = v => mix(v, '#000000', 0.20) // ink for light surfaces
  const tint = v => mix('#ffffff', v, 0.12) // pale fill for light surfaces

  const out = {}
  const put = (name, val) => {
    if (isHex(val)) out[name] = val
  }
  const emit = (name, v) => {
    if (!v) return
    put(`--portal-raw-${name}`, v)
    put(`--portal-raw-${name}-ink-dark`, bright(v))
    put(`--portal-raw-${name}-ink-light`, deep(v))
  }

  // raw hue primitive → palette ANSI slot
  const HUES = {
    blue: 'color4',
    violet: 'color5',
    pink: 'color5',
    red: 'color1',
    'orange-deep': 'color9',
    orange: 'color9',
    yellow: 'color3',
    amber: 'color3',
    'orb-yellow': 'color3',
    'green-deep': 'color2',
    green: 'color2',
    'mint-deep': 'color2',
    cyan: 'color6',
    danger: 'color1',
    'danger-soft': 'color1',
    'danger-bright': 'color1',
    'spectrum-red': 'color1',
    'spectrum-yellow': 'color3',
    'badge-green': 'color2',
    'badge-red': 'color1',
    'badge-amber': 'color3',
    'badge-amber-deep': 'color3',
  }
  for (const [name, s] of Object.entries(HUES)) emit(name, slot(s))

  // light-mode badge fills
  for (const [name, s] of Object.entries({ 'badge-red': 'color1', 'badge-green': 'color2', 'badge-amber': 'color3' })) {
    const v = slot(s)
    if (v) put(`--portal-raw-${name}-tint`, tint(v))
  }

  // message chips: fill is the hue sunk into the background, ink is its bright cut
  const CHIPS = { good: 'color2', warn: 'color3', attention: 'color9', danger: 'color1' }
  for (const [name, s] of Object.entries(CHIPS)) {
    const v = slot(s)
    if (!v) continue
    put(`--portal-raw-msg-chip-${name}-fill`, mix(bg, v, 0.30))
    put(`--portal-raw-msg-chip-${name}-ink`, bright(v))
  }

  // the dictation halo (a violet wash) follows the palette's magenta
  const halo = slot('color5')
  if (halo) put('--portal-raw-voice-halo', mix(bg, halo, 0.30))

  return out
}

/**
 * The app's SEMANTIC colours are literals in styles.css, not theme tokens, so a
 * DesktopTheme can only reach them via customCSS (and some are re-declared
 * under a dark selector, hence `!important`). Mapped from the palette's ANSI
 * slots as 1 red, 2 green, 3 yellow, 4 blue, 5 magenta, 6 cyan.
 */
function semanticCSS(c, sp, extra) {
  const g = i => pick(c, sp, `color${i}`, null)
  const map = {
    ...extra,
    '--ui-red': g(1),
    '--ui-orange': g(9) || g(1),
    '--ui-yellow': g(3),
    '--ui-green': g(2),
    '--ui-cyan': g(6),
    '--ui-blue': g(4),
    '--ui-purple': g(5),
    '--ui-status-warning': g(3),
  }
  const lines = Object.entries(map)
    .filter(([, v]) => isHex(v))
    .map(([k, v]) => `  ${k}: ${v} !important;`)
  return lines.length ? `:root {\n${lines.join('\n')}\n}\n` : undefined
}

function buildTheme(pal) {
  const c = (pal && pal.colors) || {}
  const sp = (pal && pal.special) || {}

  const bg = pick(c, sp, 'background', '#111117')
  const fg = pick(c, sp, 'foreground', '#c9c9cc')
  const cursor = pick(c, sp, 'cursor', fg)

  // The app's two brand hues, now the palette's.
  const blue = pick(c, sp, ACCENT.blue, '#8F9991')
  const purple = pick(c, sp, ACCENT.purple, blue)
  const danger = pick(c, sp, 'color1', blue)
  const warm = pick(c, sp, 'color9', null) || pick(c, sp, 'color3', null) || danger
  // A brighter cut of the blue, for link ink on a dark background.
  const bright = pick(c, sp, 'color12', null) || mix(blue, fg, 0.30)

  // `slotOf` resolves a palette slot; `surf` lifts a surface off the background.
  const slotOf = s => pick(c, sp, s, blue)
  const surf = t => mix(bg, slotOf(t.slot), t.t)
  // A raised surface (card, popover, input, composer): the background lifted
  // toward the accent, so it carries the palette's hue instead of grey.
  const raised = (t = RAISED.t) => mix(bg, slotOf(RAISED), t)
  // Text/icons/status-bar base: the (near-neutral) foreground, hued.
  const textBase = mix(fg, slotOf({ slot: TEXT.slot }), TEXT.t)

  const dimFg = mix(fg, bg, 0.42)

  const colors = {
    background: bg,
    foreground: fg,

    card: surf(SURFACE.card),
    cardForeground: fg,
    popover: surf(SURFACE.elevated),
    popoverForeground: fg,

    muted: surf(SURFACE.muted),
    mutedForeground: dimFg,

    primary: blue,                  // the app's blue
    primaryForeground: ink(blue),

    secondary: surf(SURFACE.secondary),
    secondaryForeground: fg,

    accent: purple,                 // the app's purple (soft fills / hovers)
    accentForeground: fg,

    border: surf(SURFACE.border),
    input: surf(SURFACE.input),
    ring: blue,

    midground: blue,                // section labels, active + streaming indicators
    composerRing: blue,

    destructive: danger,
    destructiveForeground: ink(danger),

    sidebarBackground: surf(SURFACE.sidebar),
    sidebarBorder: surf(SURFACE.border),

    userBubble: mix(bg, slotOf(BUBBLE), BUBBLE.t),
    userBubbleBorder: surf(SURFACE.border),
  }

  const ansi = terminalPalette(c, sp, fg, cursor)

  return {
    name: THEME_NAME,
    label: THEME_LABEL,
    description: 'pywal palette — follows the current wallpaper',
    colors,
    // Single-mode palette: pin BOTH so it renders faithfully wherever the
    // light/dark toggle sits (same trick as the VS Code theme import).
    darkColors: colors,
    terminal: ansi,
    darkTerminal: ansi,
    customCSS: semanticCSS(c, sp, {
      // 0. the app's entire "portal" primitive layer — the whole palette goes
      //    through here (raw hues + ink cuts + badges + chips)
      ...portalRawVars(c, sp, bg, fg),
      // 1. keep the outer rail dark (it is mixed from the background seed)
      '--ui-bg-chrome': surf(SURFACE.rail),
      // 2. TEXT + ICONS + STATUS BAR: recolour the type layer at its root, so
      //    the app's own opacity ladder (primary → quaternary) still applies
      '--ui-base': textBase,
      // 3. the app's blues and purples
      '--theme-primary': blue,
      '--theme-midground': blue,
      '--theme-warm': warm,
      '--ui-accent': blue,
      '--ui-accent-secondary': purple,
      '--dt-primary': blue,
      '--dt-primary-solid': blue,
      // 4. the app's OWN design system (the "portal" tokens, app/redesign/
      //    tokens/raw.css) hard-codes its brand blue/violet — `--portal-raw-blue
      //    #0000f2` and `--portal-raw-blue-ink-dark #8585ff` — and the send
      //    button (`--portal-surface-brand`), links (`--portal-text-brand`) and
      //    other brand chrome read those, never the theme. Rebind the whole
      //    accent chain; the `--portal-raw-brand-8/10/12/25/60` tints are
      //    color-mix() of it and follow automatically.
      '--portal-raw-blue': blue,
      '--portal-raw-blue-ink-dark': bright,
      '--portal-raw-accent': blue,
      '--portal-raw-accent-on': ink(blue),
      '--portal-raw-accent-ink-dark': bright,
      '--portal-raw-accent-ink-light': bright,
      // ...and its ROLE vars (color.css), which are what the send button and
      // links actually read — defined once, so they stay palette-driven even if
      // an accent variant is selected in Settings.
      '--portal-surface-brand': blue,
      '--portal-text-brand': bright,
      '--portal-text-on-brand': ink(blue),
      '--portal-surface-tint': blue,
      '--msg-chip-brand-ink': bright,
      // 5. RAISED SURFACES. Every one of these is composed by the app from a
      //    fixed neutral: `--ui-bg-*` = seed x mix% + `--theme-neutral-*`
      //    (#161618), and the portal layer's cards from pure white 10% + black
      //    60% + the blue 30%. Mixed with the palette colours they still land on
      //    grey, which is why cards, the composer and the sidebar's agent cards
      //    look uncoloured next to everything else. Bind them to palette-raised
      //    values (the background lifted toward the accent).
      '--ui-bg-card': raised(0.10),
      '--ui-bg-elevated': raised(0.13),
      '--ui-bg-editor': raised(0.10),
      '--ui-bg-sidebar': raised(0.05),
      '--ui-bg-input': raised(0.15),
      '--portal-composer-fill': raised(0.13),
      '--portal-sidebar-agent-fill': raised(0.12),
      '--portal-sidebar-agent-fill-open': raised(0.20),
      '--portal-sidebar-agent-rule': mix(bg, slotOf(RAISED), 0.34),
      '--portal-sidebar-agent-rule-open': slotOf(RAISED),
      // ...and the greys those surfaces mix *toward*, which are also literals.
      '--theme-neutral-card': raised(0.04),
      '--theme-neutral-elevated': raised(0.04),
      '--theme-neutral-sidebar': raised(0.02),
      '--theme-neutral-chrome': raised(0.02),
      // 6. HAIRLINES AND STROKES: `--ui-stroke-*` is the accent at only
      //    6-24% over a grey ink, and the portal's own strokes read the grey ink
      //    family, so box edges stay grey. Lift the accent's share.
      '--theme-stroke-primary-accent-mix': '46%',
      '--theme-stroke-secondary-accent-mix': '40%',
      '--theme-stroke-tertiary-accent-mix': '26%',
      '--theme-stroke-quaternary-accent-mix': '14%',
      '--portal-stroke-hairline': mix(bg, slotOf(RAISED), 0.24),
      '--portal-stroke-control': mix(bg, slotOf(RAISED), 0.36),
      '--portal-stroke-strong': mix(bg, slotOf(RAISED), 0.56),
    }),
  }
}

// ── palette source ──────────────────────────────────────────────────────────
// A desktop plugin reaches files only through `ctx.files`: its own `data` folder
// (no prompt) or a folder the USER granted it. So the palette is looked for in a
// granted folder first — normally `~/.cache/wal`, pywal's own output and the same
// colours `wal` writes into `~/.Xresources` — and falls back to a `palette.json`
// in the plugin's data folder for scripts that drop one there. No backend half.

/** Read a text file, or null when the door is absent / the file is missing. */
async function safeRead(ctx, folderId, rel) {
  try {
    const res = await ctx.files.readText(folderId, rel)
    if (res && res.ok && typeof res.text === 'string') return res.text
  } catch (e) {
    /* older app build, or no such folder */
  }
  return null
}

/** The folders the user granted this plugin. Empty without the door. */
async function grantedFolders(ctx) {
  try {
    const list = await ctx.files.folders()
    return Array.isArray(list) ? list : []
  } catch (e) {
    return []
  }
}

/** Resolve the palette text, and describe where it came from. */
async function readPalette(ctx) {
  const folders = await grantedFolders(ctx)
  for (const f of folders) {
    for (const rel of PYWAL_FILES) {
      const text = await safeRead(ctx, f.id, rel)
      if (text) return { ok: true, text, source: 'pywal', path: `${f.path}/${rel}` }
    }
  }
  const text = await safeRead(ctx, 'data', PALETTE_FILE)
  if (text) return { ok: true, text, source: 'data', path: `data/${PALETTE_FILE}` }
  return {
    ok: false,
    source: folders.length ? 'pywal' : 'none',
    path: folders.length ? folders[0].path : '',
    error: folders.length
      ? `no ${PYWAL_FILES[0]} in the granted folder`
      : 'no folder granted yet — Settings → Plugins → Pywal Theme → Choose folder',
  }
}

// ── settings page: grant the pywal folder, and apply the theme ───────────────
const $panel = atom({ source: 'starting', path: '', error: '' })

function SettingsPage({ onGrant }) {
  const s = useValue($panel)
  return jsxs('div', { className: 'flex flex-col gap-2 p-3' }, [
    jsx(ListRow, {
      title: `Palette: ${s.source}${s.path ? ` — ${s.path}` : ''}`,
      description: s.error || 'Live — the theme repaints a few seconds after the palette changes.',
    }),
    jsx(ListRow, {
      title: 'Grant the pywal folder',
      description:
        "Pick the folder that holds pywal's colors.json, normally ~/.cache/wal. If your folder picker hides dot-directories, show hidden files first (Ctrl+H in most Linux pickers).",
      action: jsx(Button, { onClick: () => void onGrant(), children: 'Choose folder' }),
    }),
    jsx(ListRow, {
      title: 'Use the Pywal theme',
      description: 'Switch to it now. It also appears in the normal theme picker.',
      action: jsx(Button, { onClick: () => requestTheme(THEME_NAME), children: 'Apply' }),
    }),
  ])
}

// ── diagnostic probe: reports the LIVE painted theme via the React hook ───────
let probe = null
function Probe() {
  const t = useTheme()
  probe = { themeName: t.themeName, mode: t.resolvedMode }
  return null
}

export default {
  id: ID,
  name: 'Pywal Theme',
  description:
    'Hermes Desktop theme that follows your pywal wallpaper: surfaces stay dark, and the text, accents, badges and terminal take the palette.',
  async register(ctx) {
    let disposeReg = null
    let lastText = ''
    let applied = false

    const status = async (fields) => {
      try {
        await ctx.files.writeText('data', 'status.json', JSON.stringify({ ts: Date.now(), ...fields }, null, 2))
      } catch (e) {
        /* best effort */
      }
    }

    let themeCache = null
    const startedAt = Date.now()

    /** Ask for the pywal folder; the grant is remembered by the app. */
    const grant = async () => {
      const picked = await ctx.files.requestFolder()
      if (!picked || !picked.ok || !picked.folder) return
      await sync()
    }

    const sync = async () => {
      const res = await readPalette(ctx)
      $panel.set({ source: res.source, path: res.path, error: res.error || '' })
      if (!res.ok) {
        return void status({ step: 'palette-unavailable', source: res.source, path: res.path, error: res.error })
      }

      let built = false
      if (typeof res.text === 'string' && res.text !== lastText) {
        lastText = res.text
        try {
          themeCache = buildTheme(JSON.parse(res.text))
          disposeReg?.()
          disposeReg = ctx.register({ id: THEME_NAME, area: THEMES_AREA, data: themeCache })
          built = true
        } catch (e) {
          return void status({ step: 'build-failed', error: String(e) })
        }
      }

      // Re-assert on a startup grace window and whenever the palette changes —
      // enough to survive boot / hot-reload coercion (which drops the paint to a
      // default) without fighting a later manual pick of another theme.
      let requested = null
      const young = Date.now() - startedAt < 60000
      if (themeCache && (young || built) && probe?.themeName !== THEME_NAME) {
        requested = requestTheme(THEME_NAME)
        if (requested) applied = true
      }

      const cs = getComputedStyle(document.documentElement)
      const v = k => cs.getPropertyValue(k).trim()

      await status({
        step: 'sync',
        v: V,
        source: res.source,
        path: res.path,
        built,
        bg: themeCache?.colors?.background,
        primary: themeCache?.colors?.primary,
        accent: themeCache?.colors?.accent,
        hasCSS: Boolean(themeCache?.customCSS),
        ansi: Boolean(themeCache?.terminal),
        requested,
        applied,
        probe,
        ui: {
          base: v('--ui-base'),
          chrome: v('--ui-bg-chrome'),
          textTertiary: v('--ui-text-tertiary'),
          themePrimary: v('--theme-primary'),
          themeMidground: v('--theme-midground'),
          dtPrimary: v('--dt-primary'),
          uiAccent: v('--ui-accent'),
          uiAccent2: v('--ui-accent-secondary'),
          red: v('--ui-red'),
          green: v('--ui-green'),
          blue: v('--ui-blue'),
          purple: v('--ui-purple'),
          seed: v('--theme-background-seed'),
          portalBrand: v('--portal-text-brand'),
          portalSurfaceBrand: v('--portal-surface-brand'),
          portalRawAccent: v('--portal-raw-accent'),
          portalRawBlue: v('--portal-raw-blue'),
          portalRawViolet: v('--portal-raw-violet'),
          portalRawRedInkDark: v('--portal-raw-red-ink-dark'),
          portalChipGoodFill: v('--portal-raw-msg-chip-good-fill'),
          primary: v('--primary'),
          colorPrimary: v('--color-primary'),
        },
      })
    }

    ctx.register({ id: 'probe', area: 'statusBar.right', order: 999, render: () => jsx(Probe, {}) })
    ctx.registerSettingsPage?.({
      id: 'settings',
      title: 'Pywal Theme',
      icon: 'symbol-color',
      render: () => jsx(SettingsPage, { onGrant: grant }),
    })
    await sync()
    const timer = setInterval(sync, 5000)
    ctx.onDispose(() => {
      clearInterval(timer)
      disposeReg?.()
    })
  },
}

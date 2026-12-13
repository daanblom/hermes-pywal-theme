# Pywal Theme for Hermes Desktop

A Hermes Desktop theme that follows your pywal wallpaper palette — pywal's
`~/.cache/wal/colors.json`, the same colours `wal` writes into `~/.Xresources`.

Self-contained: one `desktop/plugin.js`. No agent tools, no Python half, no
network, no restart, and **nothing else to install or configure** — it reads
pywal's own output, so it works next to any `wal` setup (a `themer`-style script
is not required). It registers a real `DesktopTheme`, so it shows up in the
theme picker and `/skin` like a built-in.

## Install

```bash
hermes plugins install https://github.com/daanblom/hermes-pywal-theme
```

or, to develop against a checkout (hot-reloads on save):

```bash
ln -s ~/hermes-pywal-theme ~/.hermes/plugins/pywal-theme
```

Then turn the desktop half on in **Hermes Market → Plugins** (**Capabilities →
Plugins** in the classic look) and pick **Pywal** in the theme picker (or run
**Theme: use Pywal**).

## Point it at pywal — one click

Open **Settings → Plugins → Pywal Theme** and press **Choose folder**, then pick
the folder holding pywal's `colors.json` — normally `~/.cache/wal`. (If your
folder picker hides dot-directories, show hidden files first, `Ctrl+H` in most
Linux pickers; granting `~/.cache` instead also works, the plugin looks for
`wal/colors.json` too.)

The grant is remembered by the app, listed under the plugin in **Capabilities →
Plugins → Folder access**, and revocable there at any time. From then on the
theme follows `wal` on its own: change the wallpaper, and Hermes repaints within
a few seconds. Nothing is copied and no hook is needed.

Without a grant the plugin falls back to a `palette.json` in its own data folder
(`<app userData>/plugin-files/data/pywal-theme/palette.json`), which is handy if
you would rather have a script drop the palette there:

```bash
install -Dm644 ~/.cache/wal/colors.json \
  ~/.config/Hermes/plugin-files/data/pywal-theme/palette.json
```

## What it themes

| Palette | Where it lands |
|---|---|
| `background`, `color0`, `color8` | all surfaces — deliberately kept **dark** (no hue on the background) |
| `color4` (`blue`) | **links, the send button, primary buttons**, `--theme-primary`, `--theme-midground`, `--ui-accent`, `--color-primary` |
| `color5` (`purple`) | the violet/pink accents, the message bubble, the dictation halo |
| `color1`/`2`/`3`/`6`/`9` | red / green / yellow / cyan / orange — badges, chips, warnings, **diffs** (`--ui-red`, `--ui-green`, …) |
| all 16 | the embedded terminal |

Text, icons and the status bar come from the palette too: `--ui-base` is blended
from the near-neutral foreground toward a palette hue, so the whole type layer
(the app's opacity ladder is preserved) is palette-coloured instead of grey.

The reason this needs a plugin: the app's own design system hard-codes its brand
hues in `apps/desktop/src/app/redesign/tokens/raw.css` (`--portal-raw-blue
#0000f2`, `--portal-raw-blue-ink-dark #8585ff`, …) and everything that *looks*
themed but is not a theme token — the send button, links, primary buttons,
badges — reads those. This theme rebinds that primitive layer, so no brand hue
survives. Each hue also gets its ink cuts: `-ink-dark` lifted toward the
foreground (AA on dark surfaces), `-ink-light` deepened for light ones.

Not reachable from any theme (the app's choice): chat code-block syntax colours
(Shiki, a bundled fixed theme, inline styles).

## Tuning

Knobs at the top of `desktop/plugin.js`:

```js
const SURFACE = { … }                                   // stays dark; slot + lift
const TEXT    = { slot: 'color4', t: 0.32 }             // text/icons/status bar hue
const ACCENT  = { blue: 'color4', purple: 'color5' }    // what the app's blue/purple become
const BUBBLE  = { slot: 'color5', t: 0.45 }             // your message bubble
```

`SURFACE` entries only lift from the palette's neutral slots (`color0`,
`color8`) — point one at a colour slot if you deliberately want a tinted
surface. `TEXT.t = 0` gives plain grey type. Save and the app hot-reloads.

## Diagnostics

The plugin writes `status.json` beside its data folder: the palette source it
resolved, the theme it built, and the live CSS variables it set. Useful when a
theme does not look the way you expect.

## Notes

- Palette paths resolve on the machine running Desktop (that is where `ctx.files`
  reaches).
- Adding a `dashboard/plugin_api.py` route would let the plugin read an
  arbitrary palette path without a grant, at the cost of a Python half,
  `plugins.enabled` and a restart — deliberately not done here.

MIT.

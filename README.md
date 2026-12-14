# Pywal Theme for Hermes Desktop

![Pywal Theme](assets/banner.png)

A theme that follows the wallpaper you already have. It reads the palette pywal
built for it (`~/.cache/wal/colors.json`, the same colours `wal` writes into
`~/.Xresources`) and paints the app with those.

It is one file, `desktop/plugin.js`. There is no agent half, no Python and no
network access. The only setup is telling it where pywal lives.

## Install

```bash
hermes plugins install https://github.com/daanblom/hermes-pywal-theme
```

To work on it instead, link a checkout. The app hot-reloads it on save:

```bash
ln -s ~/hermes-pywal-theme ~/.hermes/plugins/pywal-theme
```

Then turn the desktop half on in Hermes Market → Plugins (Capabilities →
Plugins on older builds) and pick Pywal in the theme picker. Or run the
"Theme: use Pywal" command.

## Point it at pywal

Open Settings → Plugins → Pywal Theme and press Choose folder. Pick the folder
holding pywal's `colors.json`, normally `~/.cache/wal`. Linux pickers tend to
hide dot-directories, so you may need Ctrl+H first. Granting `~/.cache` also
works, since the plugin looks for `wal/colors.json` as well.

The app remembers the grant, so this is a one-time click. You can see or revoke
it later under Capabilities → Plugins → Folder access.

From then on `wal` is the only thing you need. Change the wallpaper, and Hermes
repaints a couple of seconds later. Nothing gets copied.

If granting a folder is not for you, drop a palette where the plugin can always
read it:

```bash
install -Dm644 ~/.cache/wal/colors.json \
  ~/.config/Hermes/plugin-files/data/pywal-theme/palette.json
```

## What gets recoloured

| Slot | Where it shows up |
|---|---|
| `background`, `color0`, `color8` | the page and the window chrome, kept deliberately dark |
| `color4`, lifted off the background | raised surfaces: cards, the composer, popovers and inputs, the sidebar's agent cards, and the hairlines around them |
| `color4` | links, the send button, primary buttons, `--theme-primary`, `--theme-midground`, `--ui-accent`, `--color-primary` |
| `color5` | the violet and pink accents, your message bubble, the dictation halo |
| `color1` `color2` `color3` `color6` `color9` | red, green, yellow, cyan and orange badges, chips and warnings, plus the diff colours |
| all 16 | the embedded terminal |

Text, icons and the status bar take the palette as well. A palette's foreground
is nearly grey on its own, so `--ui-base` is nudged toward a hue, and the app's
primary/secondary/tertiary ladder still applies on top.

## Why it needed a plugin

Hermes hard-codes its brand hues in
`apps/desktop/src/app/redesign/tokens/raw.css` (`--portal-raw-blue: #0000f2`,
`--portal-raw-blue-ink-dark: #8585ff` and the rest), and plenty of things that
look themed are not theme tokens at all: the send button, links, primary
buttons, badges. They read those raw values instead. So a skin, or a plain
`DesktopTheme`, leaves blue and violet showing, which is how my first few
attempts at this looked. This plugin overwrites that primitive layer, and none
of the original hue survives.

The raised surfaces fail for a duller reason. The app builds them from fixed
neutral literals: `--ui-bg-*` mixes the theme seed with `#161618`, and the
portal layer's cards are pure white 10% over black 60% over the blue 30%. Feed
those a palette and they still land on grey, which is why cards and the composer
sat there looking unpainted while everything around them had colour. Binding the
surface variables themselves is the only way to fix that.

Every colour also gets ink cuts: `-ink-dark` lifted toward the foreground so
thin marks stay readable on dark surfaces, `-ink-light` darkened for light ones.

Syntax colours in chat code blocks are the one thing no theme can reach. They
come from a bundled Shiki theme, written as inline styles.

## Tuning

The knobs sit at the top of `desktop/plugin.js`:

```js
const SURFACE = { … }                                   // stays dark; slot + lift
const RAISED  = { slot: 'color4', t: 0.12 }             // cards, composer, inputs, popovers
const TEXT    = { slot: 'color4', t: 0.32 }             // text/icons/status bar hue
const ACCENT  = { blue: 'color4', purple: 'color5' }    // what the app's blue and violet become
const BUBBLE  = { slot: 'color5', t: 0.45 }             // your message bubble
```

`RAISED` is what a card, the composer or an input lifts off the background
toward. Point it at `color8` for the flat neutral surfaces this shipped with
first, or raise `t` if you want them more obviously tinted.

Each `SURFACE` entry lifts from a neutral slot, `color0` or `color8`. Point one
at a colour slot if you want a tinted surface. Set `TEXT.t` to `0` for plain
grey type. Save the file and the app reloads it.

## When it looks wrong

The plugin writes `status.json` in its data folder: the source it resolved, the
theme it built, and the CSS variables it set. That usually shows which part went
astray.

Two things worth knowing. Palette paths resolve on the machine running Desktop,
because that is where `ctx.files` reaches. And reading an arbitrary path with no
grant would mean a `dashboard/plugin_api.py` route, a Python half,
`plugins.enabled` and a restart, which is why I left that out.

MIT.

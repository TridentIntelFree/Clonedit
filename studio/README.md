# JBH-88 Studio

A new front end for JBH-88, built alongside the original rather than in place
of it. The original app (`index.html` at the repo root) is untouched: same
file, same link, same behaviour.

The aim is an app that is easy to pick up: one screen, plain-language labels,
large touch targets, and a beat playing the moment it opens. Features
from the original are brought across one at a time, each with its own clean UI.

## What it does now

- A step sequencer: up to 12 sounds, 16 steps each. Tap to add a hit, drag to
  paint, hold (or Shift-click) for a louder hit.
- Sound picker drawing on the CC0 kit in `samples/jbh/`.
- Tempo, swing, mute, solo and volume per sound.
- "Start from…" grooves (house, boom bap, trap, breakbeat, clave).
- Per-sound menu: spread hits evenly (euclidean, from `src/pure/euclid.js`),
  shift, duplicate, clear and remove.
- Undo/redo, autosave in the browser, WAV export of four bars.
- Works on phone and desktop.

## Running it

No build step. Serve the repo root and open `/studio/`:

```
python3 -m http.server 8000
# http://localhost:8000/studio/
```

It must be served (not opened from `file://`), because it uses ES modules
and fetches samples from `../samples/jbh/`.

## Files

| File | What it is |
| --- | --- |
| `index.html` | Markup |
| `style.css` | All styling |
| `app.js` | UI, state, undo, saving |
| `engine.js` | Audio: sample loading, scheduler, WAV render |
| `sounds.js` | Sound list and starter grooves |

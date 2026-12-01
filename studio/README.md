# JBH-88 Studio

A simpler front end for JBH-88, built beside the original rather than in place
of it. The original app (`index.html` at the repo root) is untouched: same
file, same link, same behaviour.

## One engine, two faces

The Studio has no engine of its own. `bridge.js` loads the real, built
`../index.html` into a hidden frame and drives it, so chop, mutate, the sound
tools and the WRITE layer are the original code. Where a feature exists only
as a panel in the old app (slicing to pads, BUILD KIT, OFFER / WRITE IT, TAG
IT, BUILD ME A TRACK), the Studio sets the same inputs that panel reads and
presses the same button, so the method, including its guards and refusals, is
unchanged.

The hidden copy is isolated:

- its IndexedDB and localStorage names are prefixed with `studio:` before any
  of its code runs, so it never reads or overwrites the sessions of the
  JBH-88 opened directly;
- it registers no service worker;
- its `confirm()` dialogs answer yes, because the Studio asks its own
  questions and every change is undoable;
- its autosave waits 0.4s after an edit instead of 1.5s, so a reload right
  after an edit keeps it. That is the only engine behaviour changed, and only
  in the Studio's copy.

## The workflow

1. **Sound**: import files or render a built-in sound onto the selected pad.
2. **Shape**: Mutate (keep as a new pad, replace, or discard), plus Rebuild,
   Freeze, Run to tape and Paint.
3. **Chop**: cut evenly or at the hits, hear each slice, put the slices on
   pads, or grow a whole kit from the sound.
4. **Beat**: a step grid on the engine's own pattern (1–4 bars, 8 patterns).
5. **Write**: key and chords, tag instruments, then offer ideas for one voice
   or all together and try them in turn (trying another undoes the last). Or
   build a whole track from the pads.

## Running it

Serve the repo root and open `/studio/`:

```
python3 -m http.server 8000
# http://localhost:8000/studio/
```

It must be served, not opened from `file://`, because it fetches
`../index.html`. Once `main` is pushed it is live at `/Clonedit/studio/`.

## Files

| File | What it is |
| --- | --- |
| `index.html` | Markup |
| `style.css` | All styling |
| `app.js` | The five screens, pads rail and header |
| `bridge.js` | Loads and isolates the engine; helpers to read it and drive its controls |

If a control id in the old app's `src/index.html` is renamed, the Studio
screen that mirrors it stops working. The ids it depends on are the strings
passed to `E.press()`, `E.setControl()`, `mirror()` and `segmented()` in
`app.js`.

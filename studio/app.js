import { boot } from './bridge.js';

// The workflow, in the order a sound travels through it.
const FLOW = [
  { id: 'sound', title: 'Sound', sub: 'Bring one in' },
  { id: 'shape', title: 'Shape', sub: 'Mutate & transform' },
  { id: 'chop', title: 'Chop', sub: 'Slice onto pads' },
  { id: 'beat', title: 'Beat', sub: 'Lay it out' },
  { id: 'write', title: 'Write', sub: 'Parts & chords' },
];
const COLORS = ['#ff6b5b', '#ffb020', '#9bd94a', '#2ec4b6', '#4aa8ff', '#8b7bff', '#ff6fb5', '#d9b38c'];
const HOLD_MS = 380;

const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k);
  return n;
};
const wait = ms => new Promise(r => setTimeout(r, ms));
const padColor = i => COLORS[i % COLORS.length];

let E = null;               // the engine bridge
let screen = FLOW.some(f => f.id === location.hash.slice(1)) ? location.hash.slice(1) : 'sound';
let bank = 0;
let beatBar = 0;
let showAllPads = false;
let chopMode = 'even';
let ideas = null;           // the last set of written-part ideas offered
let tried = null;           // which of them is on the pattern now

// ---------- small UI helpers ----------

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

// Runs fn with the button showing it is busy, and reports a failure.
async function busy(btn, label, fn) {
  const was = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  try { return await fn(); }
  catch (e) { toast(String(e.message || e)); }
  finally { btn.disabled = false; btn.textContent = was; }
}

function button(text, onClick, cls = '') {
  const b = el('button', { type: 'button', textContent: text, className: cls });
  b.onclick = () => onClick(b);
  return b;
}

// A select that mirrors one of the engine's own: same options, same value,
// and changing it changes the engine's control.
function mirror(id, label, { onChange, filter } = {}) {
  const sel = el('select');
  sel.setAttribute('aria-label', label);
  const cur = E.$(id)?.value;
  for (const o of E.options(id)) {
    if (filter && !filter(o)) continue;
    sel.append(el('option', { value: o.value, textContent: o.label, disabled: o.disabled, selected: o.value === cur }));
  }
  sel.onchange = () => { E.setControl(id, sel.value); onChange?.(sel.value); };
  return el('label', { className: 'pick' }, el('span', { textContent: label }), sel);
}

// The same, drawn as a row of buttons, for short lists.
function segmented(id, label, { onChange, rename = {} } = {}) {
  const cur = E.$(id)?.value;
  const row = el('div', { className: 'seg', role: 'group' });
  row.setAttribute('aria-label', label);
  for (const o of E.options(id)) {
    const b = button(rename[o.value] ?? o.label, () => {
      E.setControl(id, o.value);
      row.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
      onChange?.(o.value);
    });
    b.setAttribute('aria-pressed', o.value === cur);
    row.append(b);
  }
  return el('div', { className: 'pick' }, el('span', { textContent: label }), row);
}

function padSelect(value, label, onChange) {
  const sel = el('select');
  sel.setAttribute('aria-label', label);
  E.pads().forEach(p => sel.append(el('option', {
    value: p.i, selected: p.i === value,
    textContent: E.padName(p.i) + (p.loaded ? ' · ' + (p.name || 'sound') : ' · empty'),
  })));
  sel.onchange = () => onChange(+sel.value);
  return sel;
}

function sectionHead(title, text) {
  return el('header', { className: 'screen-head' }, el('h1', { textContent: title }), text && el('p', { innerHTML: text }));
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const padTitle = i => {
  const p = E.pads()[i];
  return `<b>${E.padName(i)}</b>${p.loaded ? ' · ' + esc(p.name || 'sound') : ''}`;
};

// ---------- waveform ----------

function waveform(audio, { slices = [], onPick, height = 150 } = {}) {
  const wrap = el('div', { className: 'wave' });
  const cv = el('canvas');
  wrap.append(cv);
  if (!audio) {
    wrap.classList.add('empty');
    wrap.append(el('p', { textContent: 'No sound on this pad yet.' }));
    return wrap;
  }
  const draw = (sel = -1) => {
    const w = wrap.clientWidth || 600, dpr = devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = height * dpr;
    cv.style.height = height + 'px';
    const g = cv.getContext('2d');
    g.scale(dpr, dpr);
    const { buf, start, end } = audio;
    const d = buf.getChannelData(0);
    const a = Math.floor(start * d.length), b = Math.max(a + 1, Math.floor(end * d.length));
    const per = (b - a) / w, mid = height / 2;
    slices.forEach(([s, e], k) => {
      if (k !== sel) return;
      g.fillStyle = 'rgba(255,138,76,.18)';
      g.fillRect((s - start) / (end - start) * w, 0, (e - s) / (end - start) * w, height);
    });
    g.fillStyle = '#ff8a4c';
    for (let x = 0; x < w; x++) {
      let lo = 1, hi = -1;
      const i0 = a + Math.floor(x * per), i1 = Math.min(b, a + Math.floor((x + 1) * per) + 1);
      for (let i = i0; i < i1; i += Math.max(1, Math.floor((i1 - i0) / 64))) { const v = d[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (hi < lo) continue;
      g.fillRect(x, mid - hi * mid * 0.92, 1, Math.max(1, (hi - lo) * mid * 0.92));
    }
    g.fillStyle = 'rgba(255,255,255,.75)';
    for (const [s] of slices) {
      const x = (s - start) / (end - start) * w;
      if (x > 0.5) g.fillRect(x, 0, 1.5, height);
    }
  };
  requestAnimationFrame(() => draw());
  new ResizeObserver(() => draw()).observe(wrap);
  if (onPick && slices.length) {
    wrap.classList.add('pickable');
    cv.onclick = e => {
      const r = cv.getBoundingClientRect();
      const t = audio.start + (e.clientX - r.left) / r.width * (audio.end - audio.start);
      const k = slices.findIndex(([s, en]) => t >= s && t < en);
      if (k >= 0) { draw(k); onPick(k); }
    };
  }
  return wrap;
}

function soundPanel(i) {
  const audio = E.padAudio(i);
  return el('div', { className: 'card sound-now' },
    el('div', { className: 'row-between' },
      el('div', { innerHTML: padTitle(i) + (audio ? ` <span class="muted">· ${audio.buf.duration.toFixed(2)}s</span>` : '') }),
      audio && button('▶ Play', () => E.hit(i), 'ghost small')),
    waveform(audio, { height: 110 }));
}

function nextButton(to, text) {
  return el('div', { className: 'next' }, button(text, () => go(to), 'ghost'));
}

// ---------- pads rail ----------

function renderBanks() {
  $('#banks').replaceChildren(...'ABCD'.split('').map((L, k) => {
    const b = button(L, () => { bank = k; renderBanks(); renderPads(); });
    b.setAttribute('aria-pressed', k === bank);
    return b;
  }));
}

let padsSig = '';
function renderPads(force = true) {
  const pads = E.pads(), sel = E.selected();
  const sig = JSON.stringify([bank, sel, pads.map(p => [p.name, p.loaded, p.inst])]);
  if (!force && sig === padsSig) return;
  padsSig = sig;
  $('#pads').replaceChildren(...pads.slice(bank * 16, bank * 16 + 16).map(p => {
    const b = el('button', { className: 'pad' + (p.loaded ? '' : ' empty') + (p.i === sel ? ' sel' : '') },
      el('span', { className: 'pad-id', textContent: E.padName(p.i) }),
      el('span', { className: 'pad-name', textContent: p.loaded ? (p.name || 'sound') : 'empty' }),
      p.inst && el('span', { className: 'pad-inst', textContent: p.inst }));
    b.style.setProperty('--c', padColor(p.i));
    b.onclick = () => {
      E.select(p.i);
      if (p.loaded) E.hit(p.i);
      renderPads();
      if (screen !== 'beat') render();
    };
    return b;
  }));
}

// ---------- flow nav ----------

function renderFlow() {
  $('#flow').replaceChildren(...FLOW.map((f, k) => {
    const b = el('button', { className: 'flow-step' },
      el('span', { className: 'flow-n', textContent: k + 1 }),
      el('span', { className: 'flow-t' }, el('b', { textContent: f.title }), el('small', { textContent: f.sub })));
    b.setAttribute('aria-current', f.id === screen ? 'step' : 'false');
    b.onclick = () => go(f.id);
    return b;
  }));
}

function go(id) {
  screen = id;
  if (location.hash.slice(1) !== id) history.pushState(null, '', '#' + id);
  renderFlow();
  render();
  $('#screen').focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

function render() {
  const S = { sound: screenSound, shape: screenShape, chop: screenChop, beat: screenBeat, write: screenWrite }[screen];
  $('#screen').replaceChildren(...[S()].flat());
}

// ---------- 1. SOUND ----------

function screenSound() {
  const i = E.selected();
  const empty = E.firstEmpty();
  const head = sectionHead('Bring in a sound',
    `It goes onto pad ${padTitle(i)}. Pick another pad on the left to choose where.`);
  if (empty >= 0 && empty !== i) {
    head.append(button(`Use the next empty pad (${E.padName(empty)})`, () => { E.select(empty); renderPads(); render(); }, 'ghost small'));
  }

  const importCard = el('div', { className: 'card' },
    el('h2', { textContent: 'From your device' }),
    el('p', { className: 'muted', textContent: 'WAV, MP3, FLAC or a ZIP of sounds. Several files fill pads in a row from this one.' }),
    button('Choose files…', () => { $('#file').value = ''; $('#file').click(); }, 'primary'));

  const presets = E.J.presets();
  const cats = [...new Set(presets.map(p => p.cat))];
  let cat = cats[0];
  const list = el('div', { className: 'chips wrap' });
  const tabs = el('div', { className: 'seg scroll' });
  const fill = () => {
    tabs.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.cat === cat));
    list.replaceChildren(...presets.filter(p => p.cat === cat).map(p => button(p.name, b => busy(b, 'Making…', async () => {
      await E.J.preset(p.id, E.selected());
      E.hit(E.selected());
      renderPads();
      render();
      toast(`${p.name} is on ${E.padName(E.selected())}.`);
    }))));
  };
  cats.forEach(c => { const b = button(c.toLowerCase(), () => { cat = c; fill(); }); b.dataset.cat = c; tabs.append(b); });
  fill();
  const builtIn = el('div', { className: 'card' },
    el('h2', { textContent: 'Built-in sounds' }),
    el('p', { className: 'muted', textContent: 'Synthesised on this device, nothing to download.' }),
    tabs, list);

  return [head, soundPanel(i), el('div', { className: 'grid2' }, importCard, builtIn), nextButton('shape', 'Next: shape it →')];
}

async function importFiles(files) {
  if (!files.length) return;
  const i = E.selected();
  E.select(i);
  toast('Loading ' + (files.length === 1 ? files[0].name : files.length + ' files') + '…');
  try {
    await E.W.importItems(files.map(f => ({ name: f.name, file: f })));
    renderPads();
    render();
    if (E.padAudio(E.selected())) E.hit(E.selected());
  } catch (e) { toast('Could not load that: ' + e.message); }
}

// ---------- 2. SHAPE ----------

const TOOLS = [
  { id: 'btnToolResynth', name: 'Rebuild', text: 'Rebuilds this sound out of pieces of your other pads. A real transformation: new material, not a filter. Needs a few pads loaded.' },
  { id: 'btnToolFreeze', name: 'Freeze', text: 'Holds one instant of the sound so it sustains like a pad.' },
  { id: 'btnToolTape', name: 'Run to tape', text: 'Wow and flutter: a pitch that will not hold still.' },
  { id: 'btnToolPaint', name: 'Paint', text: 'Paints a new sound from inharmonic partials, using this pad as the guide.' },
];

// The engine's own plain-language pass turns API wording into control names.
const plain = t => {
  try { t = E.W.plainly ? E.W.plainly(t) : t; } catch (e) { /* keep the original */ }
  return String(t)
    .replace(/:?\s*pass \{[^}]*\}[^.]*\./g, '.')
    .replace(/\s*is seed \d+/g, '')
    .replace(/The chord box on the SEQ tab writes them\./g, 'Set them in step 1, Key and chords, above.')
    .replace(/\bon the SEQ tab\b/g, 'under Beat')
    .replace(/OFFER writes one\./g, 'Try it writes one.')
    .replace(/\.\./g, '.');
};

function toolOutput() {
  return el('pre', { className: 'log', textContent: plain(E.$('toolLog')?.textContent.trim() || '') });
}

function screenShape() {
  const i = E.selected();
  const loaded = !!E.padAudio(i);
  const head = sectionHead('Shape the sound', `Working on pad ${padTitle(i)}.`);
  if (!loaded) return [head, soundPanel(i), el('p', { className: 'muted', textContent: 'Bring a sound onto this pad first, or pick a pad that has one.' }), nextButton('sound', '← Back to Sound')];

  const out = el('div');
  const keep = el('div', { className: 'keep', hidden: true });
  const showKeep = () => {
    const row = E.$('mutKeepRow');
    const open = row && row.style.display !== 'none';
    keep.hidden = !open;
    if (!open) return;
    keep.replaceChildren(
      el('p', { innerHTML: '<b>Keep it?</b> ' + esc(plain(E.$('mutKeepWhat')?.textContent || '')) }),
      el('div', { className: 'chips' },
        button('Keep as a new pad', b => busy(b, '…', async () => { await E.press('btnMutNew'); afterTool(out); keep.hidden = true; }), 'primary'),
        button('Replace this pad', b => busy(b, '…', async () => { await E.press('btnMutOver'); afterTool(out); keep.hidden = true; E.hit(E.selected()); })),
        button('Discard', async () => { await E.press('btnMutDrop'); keep.hidden = true; }, 'ghost')));
  };

  const mutate = el('div', { className: 'card feature' },
    el('h2', { textContent: 'Mutate' }),
    el('p', { className: 'muted', textContent: 'Makes sixteen versions of this pad by turning its own knobs (filter, drive, envelope, EQ, pitch, start) and keeps the one that measures most different. About half a minute. Nothing changes until you choose.' }),
    button('Make variations', b => busy(b, 'Working…', async () => {
      const live = setInterval(() => { out.replaceChildren(toolOutput()); }, 250);
      try { await E.press('btnToolMutate'); } finally { clearInterval(live); }
      out.replaceChildren(toolOutput());
      showKeep();
    }), 'primary'),
    keep, out);

  const tools = el('div', { className: 'grid2' }, ...TOOLS.map(t => el('div', { className: 'card' },
    el('h3', { textContent: t.name }),
    el('p', { className: 'muted', textContent: t.text }),
    button('Run ' + t.name.toLowerCase(), b => busy(b, 'Working…', async () => {
      await E.press(t.id);
      afterTool(out);
    })))));

  return [head, soundPanel(i), mutate, el('h2', { className: 'sub-head', textContent: 'Other ways to change it' }), tools,
    el('p', { className: 'muted small', textContent: 'Mutate only turns the pad’s knobs, so the result is your sound, filtered. For something genuinely different, use Rebuild.' }),
    nextButton('chop', 'Next: chop it →')];
}

function afterTool(out) {
  out.replaceChildren(toolOutput());
  renderPads();
  const panel = document.querySelector('.sound-now');
  if (panel) panel.replaceWith(soundPanel(E.selected()));
}

// ---------- 3. CHOP ----------

function screenChop() {
  const i = E.selected();
  const audio = E.padAudio(i);
  const head = sectionHead('Chop it into slices', `Cutting pad ${padTitle(i)}. Tap a slice in the picture to hear it.`);
  if (!audio) return [head, soundPanel(i), nextButton('sound', '← Back to Sound')];

  const slices = (E.get('slices') || []).map(s => [s.s, s.e]);
  let picked = -1;
  const waveBox = el('div');
  const drawWave = () => waveBox.replaceChildren(waveform(audio, {
    slices, height: 170,
    onPick: k => { picked = k; E.run(`selSlice=${k}`); const [s, e] = slices[k]; E.audition(audio.buf, s, e); },
  }));
  drawWave();

  const count = slices.length ? `${slices.length} slices` : 'Not cut yet';
  const how = el('div', { className: 'seg' });
  [['even', 'Evenly'], ['hits', 'At the hits']].forEach(([m, label]) => {
    const b = button(label, () => { chopMode = m; render(); });
    b.setAttribute('aria-pressed', chopMode === m);
    how.append(b);
  });
  const opts = chopMode === 'even'
    ? segmented('chopN', 'How many', {})
    : (() => {
        const r = el('input', { type: 'range', min: 1.2, max: 4, step: 0.05, value: E.$('chopSens').value });
        r.oninput = () => E.setControl('chopSens', r.value);
        return el('label', { className: 'pick' }, el('span', { textContent: 'Sensitivity' }),
          el('div', { className: 'range-labels' }, el('small', { textContent: 'more slices' }), r, el('small', { textContent: 'fewer' })));
      })();
  const cut = button('Find the slices', b => busy(b, 'Cutting…', async () => {
    E.select(i);
    await E.press(chopMode === 'even' ? 'btnEqual' : 'btnTrans');
    render();
  }), 'primary');

  let to = E.firstEmpty() >= 0 ? E.firstEmpty() : (i + 1) % 64;
  const assign = el('div', { className: 'card' },
    el('h2', { textContent: 'Put the slices on pads' }),
    el('p', { className: 'muted', textContent: 'Each slice becomes its own pad, in order. Pads already holding sounds are replaced (undo brings them back).' }),
    el('div', { className: 'controls' },
      el('label', { className: 'pick' }, el('span', { textContent: 'Starting at' }), padSelect(to, 'First pad for the slices', v => { to = v; })),
      button('Put them on pads', b => busy(b, 'Placing…', async () => {
        if (!slices.length) throw new Error('Find the slices first.');
        E.setControl('assignFrom', to);
        await E.press('btnAssign');
        bank = Math.floor(to / 16);
        renderBanks(); renderPads();
        render();
        toast(`${slices.length} slices are on pads from ${E.padName(to)}.`);
      }), 'primary')));

  let kitAt = E.firstEmpty() >= 0 ? E.firstEmpty() : (i + 1) % 64;
  const kit = el('div', { className: 'card' },
    el('h2', { textContent: 'Or grow a whole kit from it' }),
    el('p', { className: 'muted', textContent: 'Kick, snare, hats and more, each derived from this sound so the kit shares its character.' }),
    el('div', { className: 'controls' },
      mirror('kbSize', 'Kit size'),
      slices.length ? mirror('kbSrc', 'Made from') : null,
      el('label', { className: 'pick' }, el('span', { textContent: 'Starting at' }), padSelect(kitAt, 'First pad for the kit', v => { kitAt = v; })),
      (() => {
        const c = el('input', { type: 'checkbox', checked: E.$('kbBeat').checked });
        c.onchange = () => E.setControl('kbBeat', c.checked);
        return el('label', { className: 'check' }, c, ' Lay a starter beat too');
      })()),
    button('Build the kit', b => busy(b, 'Building…', async () => {
      if (!E.get('workBuf')) E.select(i);
      if (picked >= 0) E.run(`selSlice=${picked}`);
      E.run(`S.editPad=${kitAt}`);
      await E.press('btnKitBuild');
      bank = Math.floor(kitAt / 16);
      E.select(kitAt);
      renderBanks(); renderPads();
      toast('Kit built. Press play to hear it, or go to Beat.');
    }), 'primary'));

  return [head,
    el('div', { className: 'card' },
      el('div', { className: 'row-between' }, el('div', { innerHTML: padTitle(i) }), el('span', { className: 'muted', textContent: count })),
      waveBox,
      el('div', { className: 'controls' }, el('div', { className: 'pick' }, el('span', { textContent: 'Cut' }), how), opts, cut)),
    el('div', { className: 'grid2' }, assign, kit),
    nextButton('beat', 'Next: lay out a beat →')];
}

// ---------- 4. BEAT ----------

function pattern() {
  const S = E.S;
  return { S, pat: S.patterns[S.pattern], index: S.pattern, plen: E.W.patLen(S.patterns[S.pattern]) };
}

function screenBeat() {
  const { pat, index, plen } = pattern();
  const bars = Math.max(1, Math.ceil(plen / 16));
  if (beatBar >= bars) beatBar = 0;
  const used = p => pat.steps[p.i].some(v => v > 0);
  const loaded = E.pads().filter(p => p.loaded || used(p));
  const sel = E.selected();
  const pads = showAllPads ? loaded : loaded.filter(p => used(p) || p.i === sel);
  const hidden = loaded.length - pads.length;

  const patRow = el('div', { className: 'seg' });
  for (let k = 0; k < E.S.patterns.length; k++) {
    const b = button(String(k + 1), () => { E.J.pattern(k, { select: true }); beatBar = 0; render(); });
    b.setAttribute('aria-pressed', k === index);
    patRow.append(b);
  }
  const lenRow = el('div', { className: 'seg' });
  [16, 32, 48, 64].forEach(L => {
    const b = button(L / 16 + (L === 16 ? ' bar' : ' bars'), () => { E.J.pattern(index, { plen: L }); render(); });
    b.setAttribute('aria-pressed', L === plen);
    lenRow.append(b);
  });
  const barRow = el('div', { className: 'seg' });
  if (bars > 1) for (let k = 0; k < bars; k++) {
    const b = button('Bar ' + (k + 1), () => { beatBar = k; render(); });
    b.setAttribute('aria-pressed', k === beatBar);
    barRow.append(b);
  }

  const board = el('div', { className: 'board' });
  board.append(el('div', { className: 'ruler', 'aria-hidden': 'true' }, el('div'),
    el('div', { className: 'ruler-steps' }, ...[1, 2, 3, 4].map(n => el('span', { textContent: beatBar * 4 + n })))));
  for (const p of pads) board.append(beatRow(p, pat, plen));
  if (hidden > 0 || showAllPads) {
    board.append(button(showAllPads ? 'Show only the sounds in use' : `+ Show ${hidden} more loaded sound${hidden === 1 ? '' : 's'}`,
      () => { showAllPads = !showAllPads; render(); }, 'add'));
  }
  if (!pads.length) board.append(el('p', { className: 'muted', textContent: 'No sounds yet. Bring some in under Sound, or build a kit under Chop.' }));

  return [sectionHead('Lay out the beat', 'Tap a square to add a hit, tap again to remove it. Drag to paint. Hold a square (or Shift-click) for a louder hit.'),
    el('div', { className: 'controls' },
      el('div', { className: 'pick' }, el('span', { textContent: 'Pattern' }), patRow),
      el('div', { className: 'pick' }, el('span', { textContent: 'Length' }), lenRow),
      bars > 1 && el('div', { className: 'pick' }, el('span', { textContent: 'Showing' }), barRow)),
    board,
    nextButton('write', 'Next: write parts →')];
}

function beatRow(p, pat, plen) {
  const row = el('div', { className: 'track' });
  row.style.setProperty('--c', padColor(p.i));
  const name = el('button', { className: 'sound', title: 'Hear it' },
    el('span', { className: 'dot' }),
    el('span', { className: 'label', textContent: `${E.padName(p.i)} · ${p.name || 'sound'}` }),
    p.inst && el('span', { className: 'tag', textContent: p.inst }));
  name.onclick = () => { E.select(p.i); E.hit(p.i); renderPads(); };
  const clear = button('Clear', () => {
    for (let s = 0; s < plen; s++) if (pat.steps[p.i][s] > 0) E.J.step(p.i, s, 0, null);
    render();
  }, 'ghost small');

  const steps = el('div', { className: 'steps' });
  for (let g = 0; g < 4; g++) {
    const group = el('div', { className: 'group' });
    for (let k = 0; k < 4; k++) {
      const s = beatBar * 16 + g * 4 + k;
      const v = s < plen ? pat.steps[p.i][s] : 0;
      const lock = pat.locks[p.i + ':' + s];
      const b = el('button', { className: 'step', disabled: s >= plen });
      b.dataset.i = s;
      setStepLook(b, v, lock);
      b.setAttribute('aria-label', `${p.name || E.padName(p.i)}, step ${s + 1}`);
      group.append(b);
    }
    steps.append(group);
  }
  wireSteps(steps, p.i, pat);
  row.append(el('div', { className: 'head' }, name, clear), steps);
  return row;
}

function setStepLook(b, v, lock) {
  b.dataset.v = v <= 0 ? 0 : v >= 0.95 ? 2 : 1;
  b.style.setProperty('--a', v > 0 ? 0.45 + v * 0.55 : 0);
  b.textContent = v > 0 && lock && lock.pitch ? (lock.pitch > 0 ? '+' : '') + lock.pitch : '';
}

function wireSteps(box, pad, pat) {
  let paint = null, origin = null, holdTimer = null;
  const set = (b, v) => {
    const i = +b.dataset.i;
    if ((pat.steps[pad][i] > 0) === (v > 0) && v !== 1) return;
    E.J.step(pad, i, v, v > 0 ? undefined : null);
    setStepLook(b, pat.steps[pad][i], pat.locks[pad + ':' + i]);
    if (v > 0 && !E.playing) E.hit(pad, v);
  };
  box.addEventListener('pointerdown', e => {
    const b = e.target.closest('.step');
    if (!b || b.disabled || e.button > 0) return;
    e.preventDefault();
    const i = +b.dataset.i;
    if (e.shiftKey) { set(b, pat.steps[pad][i] >= 0.95 ? 0.8 : 1); return; }
    origin = b;
    paint = pat.steps[pad][i] > 0 ? 0 : 0.8;
    set(b, paint);
    holdTimer = setTimeout(() => { if (origin) { set(origin, 1); paint = null; navigator.vibrate?.(10); } }, HOLD_MS);
  });
  box.addEventListener('pointermove', e => {
    if (paint === null) return;
    const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('.step');
    if (!b || b.disabled || !box.contains(b) || b === origin) return;
    clearTimeout(holdTimer); origin = null;
    set(b, paint);
  });
  const end = () => { clearTimeout(holdTimer); holdTimer = null; paint = null; origin = null; };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  box.addEventListener('contextmenu', e => e.preventDefault());
  box.addEventListener('keydown', e => {
    const b = e.target.closest('.step');
    if (!b || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault(); e.stopPropagation();
    const i = +b.dataset.i;
    set(b, e.shiftKey ? 1 : pat.steps[pad][i] > 0 ? 0 : 0.8);
  });
}

// ---------- 5. WRITE ----------

function refreshWritePanel() {
  try { E.W.drawMusicalLayer(); } catch (e) { /* drawn on next change */ }
}

function info(id) {
  const t = E.$(id)?.textContent.trim();
  return t ? el('p', { className: 'info', textContent: plain(t) }) : null;
}

function screenWrite() {
  refreshWritePanel();
  const i = E.selected();

  // 1 — key and chords
  const chordsIn = el('input', { type: 'text', value: E.$('mlChords').value, placeholder: 'e.g. Am, F, C, G', spellcheck: false });
  chordsIn.setAttribute('aria-label', 'Chords, one per bar');
  const keyCard = el('div', { className: 'card' },
    el('h2', {}, el('span', { className: 'num', textContent: '1' }), 'Key and chords'),
    el('p', { className: 'muted', textContent: 'Everything written is checked against these. One chord per bar of the pattern.' }),
    el('div', { className: 'controls' },
      mirror('mlTonic', 'Key', { onChange: () => render() }),
      mirror('mlMode', 'Mode', { onChange: () => render() }),
      E.options('mlProgPick').length > 1
        ? mirror('mlProgPick', 'Start from', { onChange: () => { chordsIn.value = E.$('mlChords').value; } })
        : el('p', { className: 'muted small hint-inline', textContent: 'Choose a key to get suggested progressions.' }),
      mirror('mlProgKind', 'Chords as')),
    el('div', { className: 'controls' },
      el('label', { className: 'pick grow' }, el('span', { textContent: 'Chords' }), chordsIn),
      button('Set chords', b => busy(b, 'Setting…', async () => {
        E.setControl('mlChords', chordsIn.value);
        await E.press('mlSet');
        render();
      }), 'primary')),
    E.$('mlKeyChords')?.textContent ? el('p', { className: 'muted small', textContent: E.$('mlKeyChords').textContent }) : null);

  // 2 — instruments
  const tagged = E.pads().filter(p => p.inst);
  const groups = {};
  tagged.forEach(p => (groups[p.inst] ||= []).push(E.padName(p.i)));
  const name = el('input', { type: 'text', placeholder: 'bass, lead, keys…', maxLength: 16, value: '' });
  name.setAttribute('aria-label', 'Instrument name');
  name.setAttribute('list', 'instNames');
  let tagPad = i;
  const instCard = el('div', { className: 'card' },
    el('h2', {}, el('span', { className: 'num', textContent: '2' }), 'Choose your instruments'),
    el('p', { className: 'muted', textContent: 'Writing is for instruments: a pad with a name. Its pitch decides its register, so the lowest becomes the bass.' }),
    Object.keys(groups).length
      ? el('div', { className: 'chips' }, ...Object.entries(groups).map(([n, ps]) => el('span', { className: 'chip', textContent: `${n} · ${ps.join(', ')}` })))
      : el('p', { className: 'muted small', textContent: 'No instruments yet.' }),
    el('div', { className: 'controls' },
      el('label', { className: 'pick' }, el('span', { textContent: 'Pad' }), padSelect(tagPad, 'Pad to make an instrument', v => { tagPad = v; })),
      el('label', { className: 'pick grow' }, el('span', { textContent: 'Call it' }), name,
        el('datalist', { id: 'instNames' }, ...['bass', 'lead', 'keys', 'pad', 'arp', 'pluck', 'strings'].map(v => el('option', { value: v })))),
      button('Make it an instrument', b => busy(b, 'Tagging…', async () => {
        if (!name.value.trim()) throw new Error('Give it a name first, like bass or lead.');
        E.select(tagPad);
        E.setControl('mlTagName', name.value.trim());
        await E.press('mlTagGo');
        refreshWritePanel();
        renderPads();
        render();
        const msg = E.$('mlTagInfo')?.textContent.trim();
        if (msg) toast(msg);
      }), 'primary')));

  // 3 — write a part
  const insts = E.options('mlInst').filter(o => o.value);
  const allOn = E.$('mlAll')?.checked;
  const forRow = el('div', { className: 'seg wrap' });
  insts.forEach(o => {
    const b = button(o.label, () => { E.setControl('mlAll', false); E.setControl('mlInst', o.value); ideas = null; render(); });
    b.setAttribute('aria-pressed', !allOn && E.$('mlInst').value === o.value);
    forRow.append(b);
  });
  if (insts.length >= 2) {
    const b = button('All together', () => { E.setControl('mlAll', true); ideas = null; render(); });
    b.setAttribute('aria-pressed', !!allOn);
    forRow.append(b);
  }
  const more = el('details', { className: 'more-opts' }, el('summary', { textContent: 'More options' }),
    el('div', { className: 'controls' },
      mirror('mlFeel', 'Feel'), mirror('mlGate', 'Note length'), mirror('mlOct', 'Octave'),
      mirror('mlPoly', 'Cross-tempo'), mirror('mlFrom', 'Start at'), mirror('mlPtn', 'Pattern length'),
      (() => {
        const c = el('input', { type: 'checkbox', checked: !!E.$('mlConverse')?.checked });
        c.onchange = () => E.setControl('mlConverse', c.checked);
        return el('label', { className: 'check' }, c, ' Ask and answer between parts');
      })()));
  const ideasBox = el('div', { className: 'ideas' });
  renderIdeas(ideasBox);

  const writeCard = el('div', { className: 'card feature' },
    el('h2', {}, el('span', { className: 'num', textContent: '3' }), 'Write a part'),
    el('p', { className: 'muted', textContent: 'You get several ideas to choose between. Nothing is written until you try one, and trying another takes the last one back off.' }),
    insts.length
      ? [el('div', { className: 'pick' }, el('span', { textContent: 'For' }), forRow),
        el('div', { className: 'controls' },
          allOn ? null : segmented('mlRole', 'Kind of part'),
          spanControl(),
          segmented('mlDens', 'How busy')),
        more,
        button(allOn ? 'Offer arrangements' : 'Offer ideas', b => busy(b, 'Thinking…', async () => {
          await E.press('mlOffer');
          ideas = { all: !!E.$('mlAll').checked, list: E.options('mlPick'), info: plain(E.$('mlInfo').textContent.trim()) };
          tried = null;
          renderIdeas(ideasBox);
        }), 'primary'),
        ideasBox]
      : el('p', { className: 'muted', textContent: 'Make at least one pad an instrument above to start.' }));

  // 4 — the whole thing
  const trackCard = el('div', { className: 'card' },
    el('h2', { textContent: 'Or build a whole track from my pads' }),
    el('p', { className: 'muted', textContent: 'Picks the tempo, key and chords, tags anything untagged, writes every part and the drums onto the pads you have. Different every time; undo takes it back.' }),
    el('div', { className: 'controls' },
      mirror('mlGenre', 'Style'),
      button('Build me a track', b => busy(b, 'Building…', async () => {
        await E.press('mlDemo');
        refreshWritePanel();
        renderPads();
        render();
        if (!E.playing) E.play();
        const msg = E.$('mlInfo')?.textContent.trim();
        if (msg) toast(msg.slice(0, 200));
      }), 'primary')));

  return [sectionHead('Write parts and chords', 'Your WRITE method, in four steps.'), keyCard, instCard, writeCard, trackCard];
}

// How long a part is. The engine greys out spans the pattern cannot hold
// ("needs PTN 64"); here choosing one lengthens the pattern first, through
// the engine's own pattern-length control, and then selects it.
function spanControl() {
  const cur = E.$('mlSpan').value;
  const row = el('div', { className: 'seg wrap', role: 'group' });
  row.setAttribute('aria-label', 'How long');
  for (const o of E.options('mlSpan')) {
    const plain = o.label.split(' · ')[0];
    const ptn = /needs PTN (\d+)/.exec(o.label);
    const b = button(plain, async () => {
      if (o.disabled && ptn) {
        E.setControl('mlPtn', ptn[1]);
        for (let k = 0; k < 40; k++) {
          await wait(75);
          refreshWritePanel();
          if (!E.options('mlSpan').find(x => x.value === o.value)?.disabled) break;
        }
        toast(`The pattern is now ${+ptn[1] / 16} bars long to fit it.`);
      } else if (o.disabled) {
        const m = /needs (\d+) patterns, (\d+) left/.exec(o.label);
        toast(m ? `${plain} runs across ${m[1]} patterns and only ${m[2]} are left from this one. Choose an earlier pattern under Beat.` : 'That length does not fit here.');
        return;
      }
      E.setControl('mlSpan', o.value);
      ideas = null;
      render();
    });
    b.setAttribute('aria-pressed', o.value === cur);
    if (o.disabled) { b.classList.add('soft'); b.title = ptn ? 'Makes the pattern longer to fit' : o.label; }
    row.append(b);
  }
  return el('div', { className: 'pick' }, el('span', { textContent: 'How long' }), row);
}

function renderIdeas(box) {
  if (!ideas) { box.replaceChildren(); return; }
  const cards = ideas.list.map((o, k) => {
    const on = tried === o.value;
    const label = o.label.replace(/^best on the numbers — /, '');
    return el('div', { className: 'idea' + (on ? ' on' : '') },
      el('div', {}, el('b', { textContent: 'Idea ' + (k + 1) }), k === 0 && el('span', { className: 'tag', textContent: 'best on the numbers' }),
        el('div', { className: 'muted small', textContent: label })),
      on ? el('span', { className: 'now', textContent: 'On the pattern now' })
        : button('Try it', b => busy(b, 'Writing…', async () => {
          if (tried !== null) E.undo();
          E.setControl('mlPick', o.value);
          await E.press('mlApply');
          tried = o.value;
          if (!E.playing) E.play();
          renderIdeas(box);
        }), 'primary small'));
  });
  box.replaceChildren(
    ideas.info ? el('p', { className: 'info', textContent: ideas.info }) : null,
    ...cards,
    tried !== null ? el('p', { className: 'muted small', textContent: 'Happy with it? Just move on, it stays. Want none of them? Undo takes it off.' }) : null);
}

// ---------- header ----------

function syncHeader() {
  const S = E.S;
  if (document.activeElement !== $('#bpm')) $('#bpm').value = Math.round(S.bpm);
  $('#swing').value = S.swing;
  $('#swingOut').textContent = Math.round(S.swing * 100) + '%';
  if (document.activeElement !== $('#name')) $('#name').value = E.$('projName').value;
}

function setBpm(v) {
  const n = Math.max(20, Math.min(300, Math.round(+v || E.S.bpm)));
  E.J.set({ bpm: n });
  syncHeader();
}

function wireHeader() {
  $('#play').onclick = () => (E.playing ? E.stop() : E.play());
  $('#slower').onclick = () => setBpm(E.S.bpm - 1);
  $('#faster').onclick = () => setBpm(E.S.bpm + 1);
  $('#bpm').onchange = e => setBpm(e.target.value);
  $('#swing').oninput = e => { E.setControl('swing', e.target.value); syncHeader(); };
  $('#name').onchange = e => E.setControl('projName', e.target.value.trim() || 'untitled');
  $('#undo').onclick = () => { E.undo(); ideas = null; tried = null; afterHistory(); };
  $('#redo').onclick = () => { E.redo(); afterHistory(); };
  $('#export').onclick = () => busy($('#export'), 'Rendering…', () => E.press('btnBounce'));
  $('#file').onchange = e => importFiles([...e.target.files]);

  document.addEventListener('keydown', e => {
    const typing = e.target.matches('input:not([type=range]):not([type=checkbox]), textarea, select');
    if (typing) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? $('#redo') : $('#undo')).click(); }
    else if (e.code === 'Space' && !e.target.closest('button')) { e.preventDefault(); $('#play').click(); }
  });
  E.onMessage(m => {
    const s = $('#status');
    s.textContent = m;
    s.classList.add('show');
    clearTimeout(s._t);
    s._t = setTimeout(() => s.classList.remove('show'), 4000);
  });
}

function afterHistory() {
  syncHeader();
  renderPads();
  render();
}

// ---------- live loop ----------

let lastStep = -2, tick = 0;
function frame() {
  const playing = E.playing;
  $('#play').classList.toggle('on', playing);
  $('#play').setAttribute('aria-label', playing ? 'Stop' : 'Play');
  if (screen === 'beat') {
    const { plen } = pattern();
    const s = playing ? E.get('curAbsStep') % plen : -1;
    if (s !== lastStep) {
      document.querySelectorAll('.step.now').forEach(b => b.classList.remove('now'));
      if (s >= 0) document.querySelectorAll(`.step[data-i="${s}"]`).forEach(b => b.classList.add('now'));
      lastStep = s;
    }
  }
  if (++tick % 20 === 0) {
    $('#undo').disabled = !E.canUndo();
    $('#redo').disabled = !E.canRedo();
    renderPads(false);
    syncHeader();
  }
  requestAnimationFrame(frame);
}

// ---------- start ----------

async function start() {
  try {
    E = await boot(m => { $('#bootMsg').textContent = m; });
  } catch (e) {
    $('#bootMsg').textContent = 'The engine could not start: ' + e.message;
    return;
  }
  // The engine offers to bring back the last Studio session; take it.
  for (let k = 0; k < 30; k++) {
    const bar = E.$('restoreBar');
    if (bar && bar.style.display !== 'none' && bar.offsetParent !== null) {
      $('#bootMsg').textContent = 'Opening your last session…';
      E.$('btnRestore').click();
      await wait(600);
      break;
    }
    await wait(100);
  }
  bank = Math.floor(E.selected() / 16);
  wireHeader();
  renderBanks();
  renderPads();
  renderFlow();
  syncHeader();
  render();
  $('#boot').classList.add('done');
  requestAnimationFrame(frame);
  // The back button and links move between steps too.
  addEventListener('hashchange', () => {
    const id = location.hash.slice(1);
    if (id !== screen && FLOW.some(f => f.id === id)) go(id);
  });
  window.studio = { E, go };
}

start();

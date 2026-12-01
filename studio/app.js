import { euclid } from '../src/pure/euclid.js';
import { SOUNDS, STARTERS, soundById } from './sounds.js';
import { Engine, STEPS, loadSound, renderWav } from './engine.js';

const STORE = 'jbh-studio-v1';
const COLORS = ['#ff6b5b', '#ffb020', '#9bd94a', '#2ec4b6', '#4aa8ff', '#8b7bff', '#ff6fb5', '#d9b38c'];
const MAX_TRACKS = 12;
const HOLD_MS = 380;

const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids) if (k != null) n.append(k);
  return n;
};

const engine = new Engine();
let song = load();
const history = { past: [], future: [] };
let saved = JSON.stringify(song);

// ---------- state ----------

function newId() { return Math.random().toString(36).slice(2, 9); }

function fromStarter(st, name) {
  return {
    name: name ?? (st.id === 'empty' ? 'Untitled beat' : st.name + ' beat'),
    bpm: st.bpm, swing: st.swing, master: 0.9,
    tracks: st.rows.map(([sound, pat]) => ({
      id: newId(), sound, vol: 0.8, mute: false, solo: false,
      steps: [...pat].map(c => (c === 'x' ? 2 : c === 'o' ? 1 : 0)),
    })),
  };
}

function valid(s) {
  return s && Array.isArray(s.tracks) && s.tracks.every(t => Array.isArray(t.steps) && t.steps.length === STEPS);
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (valid(s)) return s;
  } catch (e) { /* fall through to a starter */ }
  return fromStarter(STARTERS.find(s => s.id === 'house'), 'My first beat');
}

// Every finished edit goes through here: one undo step, one save.
function commit() {
  const now = JSON.stringify(song);
  if (now === saved) return;
  history.past.push(saved);
  if (history.past.length > 200) history.past.shift();
  history.future = [];
  saved = now;
  persist();
}

function persist() {
  try { localStorage.setItem(STORE, saved); } catch (e) { toast('Could not save — storage is full or blocked.'); }
  engine.setSong(song);
  syncUndo();
}

function restore(json) {
  song = JSON.parse(json);
  saved = json;
  persist();
  render();
}

function undo() {
  if (!history.past.length) return;
  history.future.push(saved);
  restore(history.past.pop());
}

function redo() {
  if (!history.future.length) return;
  history.past.push(saved);
  restore(history.future.pop());
}

function syncUndo() {
  $('#undo').disabled = !history.past.length;
  $('#redo').disabled = !history.future.length;
}

// ---------- rendering ----------

const colorOf = i => COLORS[i % COLORS.length];

function render() {
  $('#name').value = song.name;
  $('#bpm').value = song.bpm;
  $('#swing').value = song.swing;
  $('#swingOut').textContent = song.swing + '%';
  const box = $('#tracks');
  box.replaceChildren(...song.tracks.map(renderTrack));
  $('#add').hidden = song.tracks.length >= MAX_TRACKS;
  markSilent();
  song.tracks.forEach(t => loadSound(t.sound).catch(() => toast('Could not load a sound.')));
}

function renderTrack(t, i) {
  const snd = soundById(t.sound);
  const row = el('div', { className: 'track' });
  row.style.setProperty('--c', colorOf(i));
  row.dataset.id = t.id;

  const soundBtn = el('button', { className: 'sound', title: 'Change sound' },
    el('span', { className: 'dot' }), el('span', { className: 'label', textContent: snd.name }),
    el('span', { className: 'chev', textContent: '▾' }));
  soundBtn.onclick = () => openPicker(t);

  const mute = el('button', { className: 'toggle mute', textContent: 'M', title: 'Mute' });
  const solo = el('button', { className: 'toggle solo', textContent: 'S', title: 'Solo — hear only this' });
  mute.setAttribute('aria-pressed', t.mute);
  solo.setAttribute('aria-pressed', t.solo);
  mute.onclick = () => { t.mute = !t.mute; mute.setAttribute('aria-pressed', t.mute); markSilent(); commit(); };
  solo.onclick = () => { t.solo = !t.solo; solo.setAttribute('aria-pressed', t.solo); markSilent(); commit(); };

  const vol = el('input', { type: 'range', className: 'vol', min: 0, max: 1, step: 0.01, value: t.vol, title: 'Volume' });
  vol.setAttribute('aria-label', snd.name + ' volume');
  vol.oninput = () => { t.vol = +vol.value; engine.setSong(song); };
  vol.onchange = commit;

  const more = el('button', { className: 'more', textContent: '⋯', title: 'More' });
  more.setAttribute('aria-label', 'More for ' + snd.name);
  more.onclick = e => { e.stopPropagation(); openTrackMenu(t, more); };

  const steps = el('div', { className: 'steps' });
  for (let g = 0; g < STEPS / 4; g++) {
    const group = el('div', { className: 'group' });
    for (let s = g * 4; s < g * 4 + 4; s++) {
      const b = el('button', { className: 'step' });
      b.dataset.i = s;
      b.dataset.v = t.steps[s];
      b.setAttribute('aria-label', `${snd.name}, step ${s + 1}`);
      group.append(b);
    }
    steps.append(group);
  }
  wireSteps(steps, t);

  row.append(el('div', { className: 'head' }, soundBtn, mute, solo, vol, more), steps);
  return row;
}

function markSilent() {
  const solo = song.tracks.some(t => t.solo);
  for (const row of document.querySelectorAll('.track')) {
    const t = song.tracks.find(x => x.id === row.dataset.id);
    row.classList.toggle('silent', t.mute || (solo && !t.solo));
  }
}

// ---------- step painting ----------

function wireSteps(box, t) {
  let paint = null, holdTimer = null, origin = null;

  const set = (b, v) => {
    const i = +b.dataset.i;
    if (t.steps[i] === v) return;
    t.steps[i] = v;
    b.dataset.v = v;
    if (v && !engine.playing) engine.preview(t.sound, v === 2 ? 1 : 0.62);
  };

  box.addEventListener('pointerdown', e => {
    const b = e.target.closest('.step');
    if (!b || e.button > 0) return;
    e.preventDefault();
    const i = +b.dataset.i;
    if (e.shiftKey) { set(b, t.steps[i] === 2 ? 1 : 2); commit(); return; }
    origin = b;
    paint = t.steps[i] ? 0 : 1;
    set(b, paint);
    // Holding a square makes it an accent instead.
    holdTimer = setTimeout(() => {
      if (origin) { set(origin, 2); paint = null; navigator.vibrate?.(10); }
    }, HOLD_MS);
  });

  box.addEventListener('pointermove', e => {
    if (paint === null) return;
    const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('.step');
    if (!b || !box.contains(b) || b === origin) return;
    clearTimeout(holdTimer); origin = null;
    set(b, paint);
  });

  const end = () => {
    if (paint === null && origin === null && holdTimer === null) return;
    clearTimeout(holdTimer);
    holdTimer = null; paint = null; origin = null;
    commit();
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  box.addEventListener('lostpointercapture', end);
  box.addEventListener('contextmenu', e => e.preventDefault());
  box.addEventListener('keydown', e => {
    const b = e.target.closest('.step');
    if (!b || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault(); e.stopPropagation();
    const i = +b.dataset.i;
    set(b, e.shiftKey ? (t.steps[i] === 2 ? 1 : 2) : (t.steps[i] ? 0 : 1));
    commit();
  });
}

// ---------- playhead ----------

let lastStep = -1;
function frame() {
  const s = engine.currentStep();
  if (s !== lastStep) {
    document.querySelectorAll('.step.now').forEach(b => b.classList.remove('now'));
    if (s >= 0) document.querySelectorAll(`.step[data-i="${s}"]`).forEach(b => b.classList.add('now'));
    lastStep = s;
  }
  requestAnimationFrame(frame);
}

// ---------- transport ----------

async function togglePlay() {
  if (engine.playing) engine.stop();
  else {
    try { await engine.start(); } catch (e) { toast('Audio could not start on this device.'); }
  }
  $('#play').classList.toggle('on', engine.playing);
  $('#play').setAttribute('aria-label', engine.playing ? 'Stop' : 'Play');
}

function setBpm(v) {
  song.bpm = Math.max(40, Math.min(240, Math.round(+v || song.bpm)));
  $('#bpm').value = song.bpm;
  engine.setSong(song);
}

// ---------- sound picker ----------

function openPicker(t) {
  const list = $('#pickerList');
  const groups = [...new Set(SOUNDS.map(s => s.group))];
  list.replaceChildren(...groups.map(g => el('section', {},
    el('h3', { textContent: g }),
    el('div', { className: 'grid' }, ...SOUNDS.filter(s => s.group === g).map(s => {
      const b = el('button', { type: 'button', textContent: s.name, className: s.id === t.sound ? 'current' : '' });
      b.onclick = () => {
        t.sound = s.id;
        list.querySelectorAll('.current').forEach(x => x.classList.remove('current'));
        b.classList.add('current');
        engine.preview(s.id);
        commit();
        render();
      };
      return b;
    })))));
  $('#picker').showModal();
}

// ---------- starters ----------

function openStarters() {
  const list = $('#startList');
  list.replaceChildren(...STARTERS.map(st => {
    const mini = el('div', { className: 'mini' }, ...st.rows.slice(0, 5).map(([, pat]) =>
      el('div', {}, ...[...pat].map(c => el('i', { className: c === '.' ? '' : 'on' })))));
    const b = el('button', { type: 'button' }, el('strong', { textContent: st.name }), mini,
      el('span', { className: 'meta', textContent: `${st.bpm} BPM · ${st.rows.length} sounds` }));
    b.onclick = () => {
      song = fromStarter(st);
      commit();
      render();
      $('#startDialog').close();
      toast(`Loaded ${st.name}. Undo to go back.`);
    };
    return b;
  }));
  $('#startDialog').showModal();
}

// ---------- track menu ----------

function openTrackMenu(t, anchor) {
  const menu = $('#menu');
  const close = () => { menu.hidden = true; document.removeEventListener('pointerdown', outside, true); };
  const outside = e => { if (!menu.contains(e.target)) close(); };
  const act = (label, fn, cls) => {
    const b = el('button', { textContent: label, className: cls || '' });
    b.setAttribute('role', 'menuitem');
    b.onclick = () => { fn(); close(); };
    return b;
  };
  const spread = el('div', { className: 'row' }, ...[2, 3, 4, 5, 6, 7, 8].map(n => {
    const b = el('button', { textContent: n, title: `${n} hits, evenly spaced` });
    b.onclick = () => { t.steps = euclid(n, STEPS).map(on => (on ? 1 : 0)); commit(); render(); close(); };
    return b;
  }));
  const idx = song.tracks.indexOf(t);
  menu.replaceChildren(
    el('div', { className: 'label', textContent: 'Spread hits evenly' }), spread,
    el('hr'),
    act('Preview sound', () => engine.preview(t.sound)),
    act('Shift right', () => { t.steps.unshift(t.steps.pop()); commit(); render(); }),
    act('Shift left', () => { t.steps.push(t.steps.shift()); commit(); render(); }),
    act('Duplicate', () => {
      if (song.tracks.length >= MAX_TRACKS) return toast('That is the most sounds a beat can hold.');
      song.tracks.splice(idx + 1, 0, { ...structuredClone(t), id: newId() }); commit(); render();
    }),
    act('Clear hits', () => { t.steps.fill(0); commit(); render(); }),
    el('hr'),
    act('Remove sound', () => { song.tracks.splice(idx, 1); commit(); render(); toast('Removed. Undo to bring it back.'); }, 'danger'),
  );
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = menu.offsetWidth, h = menu.offsetHeight;
  menu.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
  menu.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', outside, true));
}

// ---------- export ----------

async function exportWav() {
  const btn = $('#export');
  if (!song.tracks.some(t => t.steps.some(Boolean))) return toast('Add some hits first.');
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Rendering…';
  try {
    const blob = await renderWav(song, 4);
    const a = el('a', { href: URL.createObjectURL(blob), download: (song.name.trim() || 'beat').replace(/[\\/:*?"<>|]+/g, '-') + '.wav' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast('Exported 4 bars as WAV.');
  } catch (e) {
    toast('Export failed: ' + e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

// ---------- toast ----------

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------- wiring ----------

$('#play').onclick = togglePlay;
$('#slower').onclick = () => { setBpm(song.bpm - 1); commit(); };
$('#faster').onclick = () => { setBpm(song.bpm + 1); commit(); };
$('#bpm').onchange = e => { setBpm(e.target.value); commit(); };
$('#swing').oninput = e => { song.swing = +e.target.value; $('#swingOut').textContent = song.swing + '%'; engine.setSong(song); };
$('#swing').onchange = commit;
$('#name').onchange = e => { song.name = e.target.value.trim() || 'Untitled beat'; e.target.value = song.name; commit(); };
$('#undo').onclick = undo;
$('#redo').onclick = redo;
$('#starters').onclick = openStarters;
$('#starters2').onclick = openStarters;
$('#export').onclick = exportWav;
$('#add').onclick = () => {
  const used = new Set(song.tracks.map(t => t.sound));
  const next = SOUNDS.find(s => !used.has(s.id)) || SOUNDS[0];
  song.tracks.push({ id: newId(), sound: next.id, vol: 0.8, mute: false, solo: false, steps: Array(STEPS).fill(0) });
  commit();
  render();
  openPicker(song.tracks.at(-1));
};
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
}

document.addEventListener('keydown', e => {
  const typing = e.target.matches('input:not([type=range]), textarea');
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) {
    e.preventDefault(); redo();
  } else if (e.code === 'Space' && !typing && !e.target.closest('button, dialog')) {
    e.preventDefault(); togglePlay();
  } else if (e.key === 'Escape') {
    $('#menu').hidden = true;
  }
});

engine.song = song;
render();
syncUndo();
requestAnimationFrame(frame);

// For tests and for driving the studio from the console.
window.studio = { get song() { return song; }, engine, togglePlay, undo, redo };

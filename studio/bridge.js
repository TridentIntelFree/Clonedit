// The Studio does not have an engine of its own. It runs the real JBH-88
// (../index.html, unchanged) in a hidden frame and drives it, so every
// method (chop, mutate, the tools, the written layer) is the original code.
//
// Isolation: the hidden copy's storage is renamed with a "studio:" prefix
// before any of its code runs, so it can never read or overwrite the
// sessions of the JBH-88 you open directly. It also gets no service worker.

const PREFIX = 'studio:';

const SHIM = `<base href="../"><script>
(() => {
  const P = ${JSON.stringify(PREFIX)};
  const open = indexedDB.open.bind(indexedDB);
  indexedDB.open = (name, v) => open(P + name, v);
  const del = indexedDB.deleteDatabase.bind(indexedDB);
  indexedDB.deleteDatabase = name => del(P + name);
  const S = Storage.prototype, g = S.getItem, s = S.setItem, r = S.removeItem;
  S.getItem = function (k) { return g.call(this, P + k); };
  S.setItem = function (k, v) { return s.call(this, P + k, v); };
  S.removeItem = function (k) { return r.call(this, P + k); };
  S.key = function () { return null; };
  try { Object.defineProperty(navigator, 'serviceWorker', { value: undefined }); } catch (e) {}
  // The Studio asks its own questions; the engine's dialogs would be invisible.
  window.confirm = () => true;
  window.alert = () => {};
  // The tour is the old app's onboarding, not the Studio's.
  try { localStorage.setItem('jbh_tour_v1', 'skipped'); } catch (e) {}
})();
<\/script>`;

const wait = ms => new Promise(r => setTimeout(r, ms));

export async function boot(onStatus = () => {}) {
  onStatus('Loading the engine…');
  const res = await fetch('../index.html', { cache: 'no-cache' });
  if (!res.ok) throw new Error('Could not load the engine (HTTP ' + res.status + ')');
  const html = await res.text();
  const frame = document.createElement('iframe');
  frame.title = 'JBH-88 engine';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  // Off screen but rendered: a display:none frame stops its animation
  // frames, and parts of the engine pace themselves on those.
  frame.style.cssText = 'position:fixed;left:-30000px;top:0;width:1280px;height:900px;border:0;pointer-events:none';
  frame.srcdoc = html.replace(/<head[^>]*>/i, m => m + SHIM);
  document.body.append(frame);
  await new Promise(r => frame.addEventListener('load', r, { once: true }));
  const W = frame.contentWindow;
  const t0 = performance.now();
  while (!W.JBH && performance.now() - t0 < 20000) await wait(50);
  if (!W.JBH) throw new Error('The engine did not start');
  return new Engine(frame, W);
}

class Engine {
  constructor(frame, W) {
    this.frame = frame;
    this.W = W;
    this.J = W.JBH;
    this.listeners = new Set();
    // Save sooner. The engine autosaves 1.5s after an edit, and a reload
    // inside that window loses the edit; in the Studio a reload is one
    // keypress away, so the wait is cut to 0.4s. Audio is stored apart from
    // the session document, so an autosave is cheap. Only timing changes.
    W.eval(`dirty=function(){ clearTimeout(dirtyT); dirtyT=setTimeout(autosave,400); scheduleUndo(); coachSoon(); }`);
    // Every message the engine shows on its display is passed on.
    const lcd = W.lcd;
    W.lcd = (...a) => { try { this.listeners.forEach(f => f(String(a[0] ?? ''))); } catch (e) {} return lcd.apply(W, a); };
  }

  onMessage(fn) { this.listeners.add(fn); }

  // Reads one of the engine's own top-level variables.
  get(expr) { return this.W.eval(expr); }
  run(code) { return this.W.eval(code); }
  get S() { return this.W.eval('S'); }

  $(id) { return this.W.document.getElementById(id); }

  // Sets a control in the engine's own panel the way a person would.
  setControl(id, value) {
    const el = this.$(id);
    if (!el) throw new Error('missing control ' + id);
    if (el.type === 'checkbox') el.checked = !!value; else el.value = String(value);
    el.dispatchEvent(new this.W.Event('input', { bubbles: true }));
    el.dispatchEvent(new this.W.Event('change', { bubbles: true }));
  }

  options(id) {
    const el = this.$(id);
    return el ? [...el.options].map(o => ({ value: o.value, label: o.textContent.trim(), disabled: o.disabled })) : [];
  }

  // Presses one of the engine's buttons and waits for whatever it started
  // to finish: its handlers disable the button while they work.
  async press(id, timeout = 180000) {
    const b = this.$(id);
    if (!b) throw new Error('missing button ' + id);
    if (b.disabled) throw new Error('That is not available right now.');
    b.click();
    await wait(30);
    const t0 = performance.now();
    while ((b.disabled || this.busy?.(id)) && performance.now() - t0 < timeout) await wait(80);
    await wait(30);
  }

  // ---- pads ----
  pads() {
    const S = this.S;
    return S.pads.map((p, i) => ({ i, name: p.name || '', loaded: p.bufId >= 0 && !!S.buffers[p.bufId], inst: p.inst || '' }));
  }

  padName(i) { return this.W.padName(i); }

  select(i) {
    this.run(`S.editPad=${i|0}; S.seqPad=${i|0}; S.bank=Math.floor(${i|0}/16); manualPad=true;
      { const p=S.pads[${i|0}]; workBuf = (p.bufId>=0 && S.buffers[p.bufId]) ? S.buffers[p.bufId] : null; slices=[]; selSlice=-1; }
      try{ drawPads(); drawEdit(); }catch(e){}`);
  }

  selected() { return this.S.editPad | 0; }

  firstEmpty() { return this.W.firstEmptyPad(); }

  // The audio a pad plays, and the part of it that sounds.
  padAudio(i) {
    const S = this.S, p = S.pads[i];
    if (!p || p.bufId < 0) return null;
    const buf = S.buffers[p.bufId];
    return buf ? { buf, start: p.start ?? 0, end: p.end ?? 1 } : null;
  }

  hit(i, vel = 0.9) { this.J.hit(i, vel); }

  // Plays part of the working sample, for auditioning a slice.
  audition(buf, s, e) {
    this.W.ensureAudio();
    const AC = this.get('AC');
    const src = AC.createBufferSource();
    src.buffer = buf;
    src.connect(AC.destination);
    src.start(0, s * buf.duration, Math.max(0.01, (e - s) * buf.duration));
  }

  // ---- transport ----
  get playing() { return !!this.get('playing'); }
  play() { this.J.play(); }
  stop() { this.J.stop(); }
  currentStep() { return this.playing ? this.get('curStep') | 0 : -1; }

  undo() { this.W.undo(); }
  redo() { this.W.redo(); }
  canUndo() { return this.get('undoStack.length') > 0; }
  canRedo() { return this.get('redoStack.length') > 0; }
}

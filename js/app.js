import { GameTimer, formatTime, isTenthsMode } from './timer.js';
import { createDisplay } from './segments.js';
import { AudioEngine, SOUNDS, SOUND_IDS } from './audio.js';
import { AmbienceEngine, AMBIENCE_SCENARIOS } from './ambience.js';
import { KeepAwake, createKeepAwakeVideo, iosVersion, wakeLockReliable } from './keepawake.js';
import { KEEPAWAKE_VIDEO } from './keepawake-video.js';
import {
  loadSettings, saveSettings, COLOR_PRESETS, BACKGROUND_PRESETS, TIME_PRESETS_MIN, PERIOD_COUNTS, RECORDING_ID,
  getFlag, setFlag, TIP_KEY, isCustomDuration, tooSimilar, isLight,
} from './settings.js';
import {
  BuzzerRecorder, recordingSupported, hasRecording, loadRecording, deleteRecording,
} from './recorder.js';

const LONG_PRESS_MS = 1000;
const MOVE_TOLERANCE_PX = 24;

const $ = (id) => document.getElementById(id);
const els = {
  body: document.body,
  face: $('face'), clock: $('clock'), gear: $('gear'), panel: $('panel'), backdrop: $('backdrop'),
  close: $('close'), startstop: $('startstop'), reset: $('reset'), presets: $('presets'),
  min: $('min'), sec: $('sec'), swatches: $('swatches'), sound: $('sound'), soundPlay: $('sound-play'),
  timeControls: $('time-controls'), timeLock: $('time-lock'), ambGroup: $('amb-group'), ambDesc: $('amb-desc'),
  volume: $('volume'), volumeOut: $('volume-out'), tip: $('tip'), tipOk: $('tip-ok'),
  ambOn: $('amb-on'), ambList: $('amb-list'), ambVolume: $('amb-volume'), ambVolumeOut: $('amb-volume-out'),
  awake: $('awake-status'),
  period: $('period'), ctlPlay: $('ctl-play'), ctlReset: $('ctl-reset'),
  periods: $('periods'), periodNow: $('period-now'), periodNext: $('period-next'), periodFirst: $('period-first'),
  bgSwatches: $('bg-swatches'), colorWarning: $('color-warning'),
  rec: $('rec'), recDelete: $('rec-delete'), recMsg: $('rec-msg'),
};

const settings = loadSettings(SOUND_IDS);
let recordingLoaded = false;
const audio = new AudioEngine(SOUNDS);
audio.setVolume(settings.volume);
const ambience = new AmbienceEngine(() => audio.ctx);
ambience.setScenario(settings.ambience);
ambience.setVolume(settings.ambienceVolume);

/** Audio may only start after a user gesture, so call this from gestures and state changes. */
function unlockAudio() {
  audio.unlock();
  if (!recordingLoaded && audio.ctx) {
    recordingLoaded = true;
    loadRecording().then((data) => data && audio.setRecording(data, RECORDING_ID));
  }
  syncAmbience();
  keepAwake.poke(); // every gesture is a chance to re-acquire a lost wake lock / restart the video
}

const timer = new GameTimer({ durationMs: settings.durationMs, onExpire: buzz });

// ---------------------------------------------------------------- display
const displays = { long: createDisplay('88:88'), short: createDisplay('88.8') };
const periodDisplay = createDisplay('8');
els.period.replaceChildren(periodDisplay.svg);
const aspect = (svg) => svg.viewBox.baseVal.width / svg.viewBox.baseVal.height;
document.documentElement.style.setProperty('--period-aspect', String(aspect(periodDisplay.svg)));
let activeLayout = null;
let lastText = null;

function render() {
  const ms = timer.getRemaining();
  const text = formatTime(ms);
  const layout = isTenthsMode(ms) ? 'short' : 'long';
  if (layout !== activeLayout) {
    els.clock.replaceChildren(displays[layout].svg);
    document.documentElement.style.setProperty('--time-aspect', String(aspect(displays[layout].svg)));
    activeLayout = layout;
    lastText = null;
  }
  if (text !== lastText) {
    displays[layout].set(text);
    els.clock.dataset.display = text;
    els.clock.setAttribute('aria-label', text);
    lastText = text;
  }
  updateState();
}

let rafId = 0;
let backupTimeout = 0;
function loop() {
  render();
  rafId = timer.running ? requestAnimationFrame(loop) : 0;
}
function startLoop() {
  if (!rafId) rafId = requestAnimationFrame(loop);
  // rAF pauses in background tabs; a timeout makes sure expiry still happens.
  clearTimeout(backupTimeout);
  const wait = timer.msUntilExpiry();
  if (Number.isFinite(wait)) backupTimeout = setTimeout(render, wait + 5);
}

function updateState() {
  const state = timer.running ? 'running'
    : timer.expired ? 'expired'
    : timer.getRemaining() < timer.durationMs ? 'paused' : 'idle';
  if (els.body.dataset.state !== state) {
    els.body.dataset.state = state;
    const label = timer.running ? 'Pause' : 'Start';
    els.startstop.setAttribute('aria-label', label);
    els.ctlPlay.setAttribute('aria-label', label);
    els.startstop.classList.toggle('stop', timer.running);
    els.startstop.disabled = !timer.running && timer.getRemaining() <= 0;
    els.ctlPlay.disabled = els.startstop.disabled;
    els.ctlReset.disabled = timer.running; // pause first: a tap never resets a running clock
    syncKeepAwake(state);
    syncTimeLock();
    syncAmbience();
  }
}

// ---------------------------------------------------------------- actions
function start() {
  unlockAudio();
  if (!timer.start()) return;
  closePanel();
  startLoop();
  render();
  maybeShowTip();
}
function stop() {
  timer.stop();
  clearTimeout(backupTimeout);
  render();
}
function toggle() { timer.running ? stop() : start(); }
/** After the buzzer at 0.0, Reset also moves on to the next period. */
function reset() {
  const periodOver = timer.expired;
  timer.reset();
  if (periodOver) nextPeriod();
  clearTimeout(backupTimeout);
  els.clock.classList.remove('flash');
  render();
}
function setDuration(ms) {
  if (timer.running) return; // the time is locked while the clock runs
  timer.setDuration(ms);
  settings.durationMs = timer.durationMs;
  saveSettings(settings);
  clearTimeout(backupTimeout);
  els.clock.classList.remove('flash');
  syncTimeInputs();
  render();
}

/** A recording that's gone (or not decoded) falls back to the arena buzzer. */
const effectiveSound = () => (settings.sound === RECORDING_ID && !hasRecording() ? 'buzzer' : settings.sound);

function buzz() {
  clearTimeout(backupTimeout);
  audio.play(effectiveSound());
  ambience.duck();
  els.clock.classList.remove('flash');
  void els.clock.offsetWidth; // restart the animation
  els.clock.classList.add('flash');
}
els.clock.addEventListener('animationend', () => els.clock.classList.remove('flash'));

// ---------------------------------------------------------------- face gestures
// Tap (release without moving) toggles start/stop. Holding 1 s resets.
// A short tap can never reset; a long-press never toggles.
let press = null;
els.face.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary) return;
  unlockAudio();
  const p = { x: e.clientX, y: e.clientY, id: e.pointerId, long: false, timer: 0,
    onPeriod: !!e.target.closest?.('#period') };
  p.timer = setTimeout(() => {
    p.long = true;
    reset();
    els.clock.animate?.([{ opacity: 0.2 }, { opacity: 1 }], { duration: 250 });
  }, LONG_PRESS_MS);
  press = p;
  try { els.face.setPointerCapture(e.pointerId); } catch { /* ignore */ }
});
els.face.addEventListener('pointermove', (e) => {
  if (!press || e.pointerId !== press.id) return;
  if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_TOLERANCE_PX) cancelPress();
});
els.face.addEventListener('pointerup', (e) => {
  if (!press || e.pointerId !== press.id) return;
  const p = press;
  cancelPress();
  if (p.long) return;
  // Tapping the period digit picks the next period; while running it stops the clock like the face.
  if (p.onPeriod && !timer.running) nextPeriod(); else toggle();
});
els.face.addEventListener('pointercancel', cancelPress);
function cancelPress() {
  if (press) clearTimeout(press.timer);
  press = null;
}
els.face.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });

// ---------------------------------------------------------------- panel
const tabs = [...document.querySelectorAll('.tab')];
function selectTab(name) {
  for (const t of tabs) {
    const on = t.dataset.tab === name;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
  }
  els.panel.scrollTop = 0;
}
for (const t of tabs) t.addEventListener('click', () => selectTab(t.dataset.tab));

function openPanel() {
  unlockAudio();
  selectTab('game'); // always open on the game controls
  syncTimeInputs();
  els.panel.hidden = false;
  els.backdrop.hidden = false;
  els.gear.setAttribute('aria-expanded', 'true');
}
function closePanel() {
  // Remember the final custom time (not the in-between values while picking minutes and seconds).
  if (isCustomDuration(timer.durationMs) && settings.lastCustomMs !== timer.durationMs) {
    settings.lastCustomMs = timer.durationMs;
    saveSettings(settings);
  }
  els.panel.hidden = true;
  els.backdrop.hidden = true;
  els.gear.setAttribute('aria-expanded', 'false');
}
els.gear.addEventListener('click', () => (els.panel.hidden ? openPanel() : closePanel()));
els.close.addEventListener('click', closePanel);
els.backdrop.addEventListener('pointerdown', (e) => { e.preventDefault(); closePanel(); });
els.startstop.addEventListener('click', toggle);
els.reset.addEventListener('click', reset);
els.ctlPlay.addEventListener('click', () => { unlockAudio(); toggle(); });
els.ctlReset.addEventListener('click', () => { if (!timer.running) reset(); });

// periods: a single digit under the time, like a gym scoreboard
function showPeriod() {
  periodDisplay.set(String(settings.period));
  els.period.dataset.period = String(settings.period);
  els.period.setAttribute('aria-label', `Period ${settings.period}`);
  els.periodNow.textContent = `Now in period ${settings.period}`;
  els.periodFirst.disabled = settings.period === 1;
  for (const b of els.periods.children) b.setAttribute('aria-checked', String(Number(b.dataset.n) === settings.periods));
}
function setPeriod(n) {
  settings.period = n;
  saveSettings(settings);
  showPeriod();
}
function nextPeriod() { setPeriod((settings.period % settings.periods) + 1); }
for (const n of PERIOD_COUNTS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'period-btn';
  b.setAttribute('role', 'radio');
  b.dataset.n = String(n);
  b.textContent = String(n);
  b.addEventListener('click', () => {
    settings.periods = n;
    if (settings.period > n) settings.period = n;
    saveSettings(settings);
    showPeriod();
  });
  els.periods.appendChild(b);
}
els.periodNext.addEventListener('click', nextPeriod);
els.periodFirst.addEventListener('click', () => setPeriod(1));

// Period length: preset buttons (plus the last custom time), and minute/second pickers that apply
// as soon as a value is chosen. All of it is locked while the clock runs.
const fmtDuration = (ms) => {
  const t = Math.round(ms / 1000);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
function presetButton(ms, label) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn';
  b.dataset.ms = ms;
  b.textContent = label;
  b.addEventListener('click', () => setDuration(ms));
  return b;
}
function renderPresets() {
  const buttons = TIME_PRESETS_MIN.map((m) => presetButton(m * 60_000, `${m} min`));
  if (settings.lastCustomMs) {
    const b = presetButton(settings.lastCustomMs, fmtDuration(settings.lastCustomMs));
    b.classList.add('custom-preset');
    b.title = 'Last custom time';
    buttons.push(b);
  }
  els.presets.replaceChildren(...buttons);
}
function syncTimeInputs() {
  renderPresets();
  const total = Math.round(timer.durationMs / 1000);
  els.min.value = String(Math.floor(total / 60));
  els.sec.value = String(total % 60);
  for (const b of els.presets.children) {
    b.classList.toggle('active', Number(b.dataset.ms) === timer.durationMs);
  }
}
function syncTimeLock() {
  els.timeControls.disabled = timer.running;
  els.timeLock.hidden = !timer.running;
}

function fillSelect(select, max) {
  for (let i = 0; i <= max; i++) select.add(new Option(String(i).padStart(select === els.sec ? 2 : 1, '0'), String(i)));
}
fillSelect(els.min, 59); // under an hour
fillSelect(els.sec, 59);
function applyPickers() {
  const ms = (Number(els.min.value) * 60 + Number(els.sec.value)) * 1000;
  if (ms === 0) return; // 0:00 isn't a period length; keep the pickers as chosen and wait for more
  setDuration(ms);
}
els.min.addEventListener('change', applyPickers);
els.sec.addEventListener('change', applyPickers);

// colors: digits and background, never the same or too close (a warning explains why)
function showColorWarning() {
  if (els.colorWarning.open) return;
  if (typeof els.colorWarning.showModal === 'function') els.colorWarning.showModal();
  else els.colorWarning.setAttribute('open', '');
}
function markSwatches(container, value) {
  for (const sw of container.querySelectorAll('.swatch')) sw.classList.toggle('active', sw.dataset.color === value);
}
function applyColors() {
  const root = document.documentElement.style;
  root.setProperty('--digit', settings.color);
  root.setProperty('--bg', settings.background);
  root.setProperty('--chrome', isLight(settings.background) ? '#000000' : '#ffffff');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', settings.background);
  markSwatches(els.swatches, settings.color);
  markSwatches(els.bgSwatches, settings.background);
  customColor.value = settings.color;
  customBg.value = settings.background;
}
/** Applies a color, or refuses it with the warning. Returns true when applied. */
function trySetColor(key, value, { warn = true } = {}) {
  const digits = key === 'color' ? value : settings.color;
  const background = key === 'background' ? value : settings.background;
  if (tooSimilar(digits, background)) {
    if (warn) showColorWarning();
    return false;
  }
  settings[key] = value;
  saveSettings(settings);
  applyColors();
  return true;
}
function buildSwatches(container, presets, key, label) {
  for (const { name, value } of presets) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.style.background = value;
    b.dataset.color = value;
    b.title = name;
    b.setAttribute('aria-label', name);
    b.addEventListener('click', () => trySetColor(key, value));
    container.appendChild(b);
  }
  const wrap = document.createElement('label');
  wrap.className = 'swatch swatch-custom';
  wrap.title = label;
  const input = document.createElement('input');
  input.type = 'color';
  input.setAttribute('aria-label', label);
  // Live while dragging; a refused color is reported once the picker closes ('change').
  input.addEventListener('input', () => trySetColor(key, input.value.toLowerCase(), { warn: false }));
  input.addEventListener('change', () => {
    if (!trySetColor(key, input.value.toLowerCase(), { warn: false })) {
      showColorWarning();
      applyColors(); // put the picker back on the color in use
    }
  });
  wrap.appendChild(input);
  container.appendChild(wrap);
  return input;
}
const customColor = buildSwatches(els.swatches, COLOR_PRESETS, 'color', 'Custom digit color');
customColor.id = 'custom-color';
const customBg = buildSwatches(els.bgSwatches, BACKGROUND_PRESETS, 'background', 'Custom background color');
customBg.id = 'custom-bg';

// buzzer: one dropdown plus a preview button
for (const snd of SOUNDS) els.sound.add(new Option(snd.name, snd.id));
const recordingOption = new Option('My recording', RECORDING_ID);
function showRecording() {
  const has = hasRecording();
  if (has && !recordingOption.parentNode) els.sound.add(recordingOption);
  if (!has && recordingOption.parentNode) recordingOption.remove();
  els.sound.value = effectiveSound();
  els.recDelete.hidden = !has;
  if (!recorder.recording) els.rec.textContent = has ? '🎙 Record again' : '🎙 Record your own buzzer';
}
els.sound.addEventListener('change', () => {
  settings.sound = els.sound.value;
  saveSettings(settings);
  unlockAudio();
  audio.preview(settings.sound); // hear the choice right away (5 s max)
});
els.soundPlay.addEventListener('click', () => {
  unlockAudio();
  audio.preview(effectiveSound());
});

// record your own buzzer (5 s max, kept on this device)
function recMessage(text) {
  els.recMsg.textContent = text ?? '';
  els.recMsg.hidden = !text;
}
const recorder = new BuzzerRecorder({
  onTick: (left) => { els.rec.textContent = `■ Stop (${left.toFixed(1)} s left)`; },
  onDone: async () => {
    els.rec.classList.remove('recording');
    unlockAudio();
    await audio.setRecording(await loadRecording(), RECORDING_ID);
    settings.sound = RECORDING_ID;
    saveSettings(settings);
    showRecording();
    audio.preview(RECORDING_ID);
  },
  onError: (text) => {
    els.rec.classList.remove('recording');
    recMessage(text);
    showRecording();
  },
});
els.rec.addEventListener('click', () => {
  unlockAudio();
  if (recorder.recording) { recorder.stop(); return; }
  if (!recordingSupported()) { recMessage('This browser can\'t record sound.'); return; }
  if (timer.running) return;
  recMessage(null);
  audio.stopAll();
  els.rec.classList.add('recording');
  recorder.start();
});
els.recDelete.addEventListener('click', () => {
  deleteRecording();
  audio.setRecording(null, RECORDING_ID);
  if (settings.sound === RECORDING_ID) { settings.sound = 'buzzer'; saveSettings(settings); }
  showRecording();
});

// volume
function showVolume() { els.volumeOut.textContent = `${Math.round(settings.volume * 100)}%`; }
els.volume.value = settings.volume;
showVolume();
els.volume.addEventListener('input', () => {
  settings.volume = Number(els.volume.value);
  audio.setVolume(settings.volume);
  showVolume();
});
els.volume.addEventListener('change', () => saveSettings(settings));

// crowd ambience: plays only while the clock runs, fading out in under a second when it stops
function syncAmbience() {
  const want = settings.ambienceOn && !!audio.ctx && timer.running;
  if (want) ambience.start(); else ambience.stop();
  els.ambGroup.classList.toggle('off', !settings.ambienceOn);
  for (const b of els.ambList.children) {
    b.querySelector('.amb-live').hidden = !(ambience.playing && b.dataset.id === ambience.scenarioId);
  }
}
els.ambOn.checked = settings.ambienceOn;
els.ambOn.addEventListener('change', () => {
  settings.ambienceOn = els.ambOn.checked;
  saveSettings(settings);
  unlockAudio();
});
function showScenario() {
  for (const b of els.ambList.children) b.setAttribute('aria-checked', String(b.dataset.id === settings.ambience));
  els.ambDesc.textContent = AMBIENCE_SCENARIOS.find((sc) => sc.id === settings.ambience)?.description ?? '';
}
for (const sc of AMBIENCE_SCENARIOS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'amb-btn';
  b.setAttribute('role', 'radio');
  b.dataset.id = sc.id;
  b.title = sc.name;
  b.innerHTML = `<span>${sc.short}</span><span class="amb-live" hidden></span>`;
  b.addEventListener('click', () => {
    settings.ambience = sc.id;
    saveSettings(settings);
    ambience.setScenario(sc.id);
    showScenario();
    unlockAudio();
    ambience.preview(sc.id); // a 5-second sample (the live crowd switches instead while running)
  });
  els.ambList.appendChild(b);
}
showScenario();
function showAmbVolume() { els.ambVolumeOut.textContent = `${Math.round(settings.ambienceVolume * 100)}%`; }
els.ambVolume.value = settings.ambienceVolume;
showAmbVolume();
els.ambVolume.addEventListener('input', () => {
  settings.ambienceVolume = Number(els.ambVolume.value);
  ambience.setVolume(settings.ambienceVolume);
  showAmbVolume();
});
els.ambVolume.addEventListener('change', () => saveSettings(settings));

// ---------------------------------------------------------------- keep the screen on
// The display stays on while a game is in progress: running, or paused mid-game (timeouts).
// See js/keepawake.js for why a wake lock alone isn't enough on iPad.
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
  || matchMedia('(display-mode: fullscreen)').matches;
const isAppleTouch = !!iosVersion(navigator.userAgent, navigator.maxTouchPoints);
const keepAwake = new KeepAwake({
  video: createKeepAwakeVideo(KEEPAWAKE_VIDEO),
  preferVideo: isAppleTouch,
  onChange: showAwakeStatus,
});
const wakeLockOk = keepAwake.supportsWakeLock
  && wakeLockReliable({ ua: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints, standalone });

function syncKeepAwake(state) {
  keepAwake.set(state === 'running' || state === 'paused');
}

function showAwakeStatus(st) {
  const el = els.awake;
  let text;
  let level = 'ok';
  if (!st.wanted) {
    text = 'Screen stays on while a game is running or paused.';
    level = '';
  } else if (st.active) {
    const how = [st.wakeLock && 'wake lock', st.video && 'video'].filter(Boolean).join(' + ');
    text = `Screen stays on (${how}).`;
    if (st.wakeLock && !st.video && !wakeLockOk) level = 'warn';
  } else {
    text = 'Screen may turn off. Tap the clock, or set Auto-Lock to Never.';
    level = 'warn';
  }
  el.textContent = text;
  el.dataset.level = level;
  el.dataset.wakeLock = String(st.wakeLock);
  el.dataset.video = String(st.video);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    render();
    if (timer.running) startLoop();
  }
});

/** Auto-Lock tip, once: on iPhone/iPad as a safety net, and anywhere the wake lock isn't working
 *  (the video fallback can't confirm that it really keeps the display on). */
function maybeShowTip() {
  setTimeout(() => {
    const st = keepAwake.status;
    if (!st.wanted || getFlag(TIP_KEY)) return;
    if (isAppleTouch || !st.wakeLock) els.tip.hidden = false;
  }, 1500);
}
els.tipOk.addEventListener('click', () => { setFlag(TIP_KEY); els.tip.hidden = true; });

// ---------------------------------------------------------------- boot
applyColors();
showPeriod();
showRecording();
syncTimeInputs();
render();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('service-worker.js').catch((err) => console.warn('SW registration failed', err));
}

// Handy for debugging and for the end-to-end tests.
window.gameClock = { timer, audio, ambience, settings, render, keepAwake, recorder };

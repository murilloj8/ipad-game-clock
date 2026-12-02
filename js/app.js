import { GameTimer, formatTime, isTenthsMode } from './timer.js';
import { createDisplay } from './segments.js';
import { AudioEngine, SOUNDS, SOUND_IDS } from './audio.js';
import { AmbienceEngine, AMBIENCE_SCENARIOS } from './ambience.js';
import { KeepAwake, createKeepAwakeVideo, iosVersion, wakeLockReliable } from './keepawake.js';
import { KEEPAWAKE_VIDEO } from './keepawake-video.js';
import {
  loadSettings, saveSettings, COLOR_PRESETS, TIME_PRESETS_MIN, getFlag, setFlag, TIP_KEY,
} from './settings.js';

const LONG_PRESS_MS = 1000;
const MOVE_TOLERANCE_PX = 24;

const $ = (id) => document.getElementById(id);
const els = {
  body: document.body,
  face: $('face'), clock: $('clock'), gear: $('gear'), panel: $('panel'), backdrop: $('backdrop'),
  close: $('close'), startstop: $('startstop'), reset: $('reset'), presets: $('presets'),
  custom: $('custom'), min: $('min'), sec: $('sec'), swatches: $('swatches'), sounds: $('sounds'),
  volume: $('volume'), volumeOut: $('volume-out'), tip: $('tip'), tipOk: $('tip-ok'),
  ambOn: $('amb-on'), ambList: $('amb-list'), ambVolume: $('amb-volume'), ambVolumeOut: $('amb-volume-out'),
  ambRunning: $('amb-running'), awake: $('awake-status'),
};

const settings = loadSettings(SOUND_IDS);
const audio = new AudioEngine(SOUNDS);
audio.setVolume(settings.volume);
const ambience = new AmbienceEngine(() => audio.ctx);
ambience.setScenario(settings.ambience);
ambience.setVolume(settings.ambienceVolume);

/** Audio may only start after a user gesture, so call this from gestures and state changes. */
function unlockAudio() {
  audio.unlock();
  syncAmbience();
  keepAwake.poke(); // every gesture is a chance to re-acquire a lost wake lock / restart the video
}

const timer = new GameTimer({ durationMs: settings.durationMs, onExpire: buzz });

// ---------------------------------------------------------------- display
const displays = { long: createDisplay('88:88'), short: createDisplay('88.8') };
let activeLayout = null;
let lastText = null;

function render() {
  const ms = timer.getRemaining();
  const text = formatTime(ms);
  const layout = isTenthsMode(ms) ? 'short' : 'long';
  if (layout !== activeLayout) {
    els.clock.replaceChildren(displays[layout].svg);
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
    els.startstop.textContent = timer.running ? 'Stop' : 'Start';
    els.startstop.classList.toggle('stop', timer.running);
    els.startstop.disabled = !timer.running && timer.getRemaining() <= 0;
    syncKeepAwake(state);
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
function reset() {
  timer.reset();
  clearTimeout(backupTimeout);
  els.clock.classList.remove('flash');
  render();
}
function setDuration(ms) {
  timer.setDuration(ms);
  settings.durationMs = timer.durationMs;
  saveSettings(settings);
  clearTimeout(backupTimeout);
  els.clock.classList.remove('flash');
  syncTimeInputs();
  render();
}

function buzz() {
  clearTimeout(backupTimeout);
  audio.play(settings.sound);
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
  const p = { x: e.clientX, y: e.clientY, id: e.pointerId, long: false, timer: 0 };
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
  if (!p.long) toggle();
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
function openPanel() {
  unlockAudio();
  syncTimeInputs();
  els.panel.hidden = false;
  els.backdrop.hidden = false;
  els.gear.setAttribute('aria-expanded', 'true');
}
function closePanel() {
  els.panel.hidden = true;
  els.backdrop.hidden = true;
  els.gear.setAttribute('aria-expanded', 'false');
}
els.gear.addEventListener('click', () => (els.panel.hidden ? openPanel() : closePanel()));
els.close.addEventListener('click', closePanel);
els.backdrop.addEventListener('pointerdown', (e) => { e.preventDefault(); closePanel(); });
els.startstop.addEventListener('click', toggle);
els.reset.addEventListener('click', reset);

function syncTimeInputs() {
  const total = Math.round(timer.durationMs / 1000);
  els.min.value = Math.floor(total / 60);
  els.sec.value = total % 60;
  for (const b of els.presets.children) {
    b.classList.toggle('active', Number(b.dataset.min) * 60_000 === timer.durationMs);
  }
}

for (const m of TIME_PRESETS_MIN) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn';
  b.dataset.min = m;
  b.textContent = `${m} min`;
  b.addEventListener('click', () => setDuration(m * 60_000));
  els.presets.appendChild(b);
}

els.custom.addEventListener('submit', (e) => {
  e.preventDefault();
  const m = Math.min(99, Math.max(0, Math.floor(Number(els.min.value) || 0)));
  const s = Math.min(59, Math.max(0, Math.floor(Number(els.sec.value) || 0)));
  if (m === 0 && s === 0) { syncTimeInputs(); return; }
  setDuration((m * 60 + s) * 1000);
  els.min.blur(); els.sec.blur();
});

// colors
function applyColor(c) {
  document.documentElement.style.setProperty('--digit', c);
  for (const sw of els.swatches.querySelectorAll('.swatch')) {
    sw.classList.toggle('active', sw.dataset.color === c);
  }
  customColor.value = c;
}
for (const { name, value } of COLOR_PRESETS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'swatch';
  b.style.background = value;
  b.dataset.color = value;
  b.title = name;
  b.setAttribute('aria-label', name);
  b.addEventListener('click', () => setColor(value));
  els.swatches.appendChild(b);
}
const customWrap = document.createElement('label');
customWrap.className = 'swatch swatch-custom';
customWrap.title = 'Custom color';
const customColor = document.createElement('input');
customColor.type = 'color';
customColor.id = 'custom-color';
customColor.setAttribute('aria-label', 'Custom color');
customColor.addEventListener('input', () => setColor(customColor.value.toLowerCase()));
customWrap.appendChild(customColor);
els.swatches.appendChild(customWrap);

function setColor(c) {
  settings.color = c;
  saveSettings(settings);
  applyColor(c);
}

// sounds
for (const s of SOUNDS) {
  const li = document.createElement('li');
  li.innerHTML = `<label><input type="radio" name="sound" value="${s.id}"><span>${s.name}</span></label>`
    + `<button type="button" class="play" aria-label="Preview ${s.name}">▶</button>`;
  const radio = li.querySelector('input');
  radio.checked = s.id === settings.sound;
  radio.addEventListener('change', () => {
    settings.sound = s.id;
    saveSettings(settings);
  });
  li.querySelector('.play').addEventListener('click', () => {
    unlockAudio();
    audio.play(s.id);
  });
  els.sounds.appendChild(li);
}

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

// crowd ambience
function syncAmbience() {
  const want = settings.ambienceOn && !!audio.ctx && (!settings.ambienceOnlyRunning || timer.running);
  if (want) ambience.start(); else ambience.stop();
  els.ambList.classList.toggle('off', !settings.ambienceOn);
  for (const li of els.ambList.children) {
    li.querySelector('.amb-live').hidden = !(ambience.playing && li.dataset.id === ambience.scenarioId);
  }
}
els.ambOn.checked = settings.ambienceOn;
els.ambOn.addEventListener('change', () => {
  settings.ambienceOn = els.ambOn.checked;
  saveSettings(settings);
  unlockAudio();
});
for (const sc of AMBIENCE_SCENARIOS) {
  const li = document.createElement('li');
  li.dataset.id = sc.id;
  li.innerHTML = `<label><input type="radio" name="ambience" value="${sc.id}">`
    + `<span><span class="amb-name">${sc.name}</span><span class="amb-live" hidden></span>`
    + `<span class="desc">${sc.description}</span></span></label>`;
  const radio = li.querySelector('input');
  radio.checked = sc.id === settings.ambience;
  radio.addEventListener('change', () => {
    settings.ambience = sc.id;
    saveSettings(settings);
    ambience.setScenario(sc.id);
    unlockAudio();
  });
  els.ambList.appendChild(li);
}
function showAmbVolume() { els.ambVolumeOut.textContent = `${Math.round(settings.ambienceVolume * 100)}%`; }
els.ambVolume.value = settings.ambienceVolume;
showAmbVolume();
els.ambVolume.addEventListener('input', () => {
  settings.ambienceVolume = Number(els.ambVolume.value);
  ambience.setVolume(settings.ambienceVolume);
  showAmbVolume();
});
els.ambVolume.addEventListener('change', () => saveSettings(settings));
els.ambRunning.checked = settings.ambienceOnlyRunning;
els.ambRunning.addEventListener('change', () => {
  settings.ambienceOnlyRunning = els.ambRunning.checked;
  saveSettings(settings);
  unlockAudio();
});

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
applyColor(settings.color);
syncTimeInputs();
render();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('service-worker.js').catch((err) => console.warn('SW registration failed', err));
}

// Handy for debugging and for the end-to-end tests.
window.gameClock = { timer, audio, ambience, settings, render, keepAwake };

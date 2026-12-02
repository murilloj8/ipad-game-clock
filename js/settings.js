// Persistent settings (localStorage) with validation and safe defaults.
import { AMBIENCE_IDS } from './ambience.js';

export const STORAGE_KEY = 'gameclock.settings.v1';
export const TIP_KEY = 'gameclock.autolockTipShown';

export const COLOR_PRESETS = [
  { name: 'Scoreboard red', value: '#ff2a1f' },
  { name: 'Amber', value: '#ffb000' },
  { name: 'LED green', value: '#2bff4a' },
  { name: 'White', value: '#ffffff' },
  { name: 'Cyan', value: '#19e6ff' },
  { name: 'Yellow', value: '#ffe600' },
];

export const TIME_PRESETS_MIN = [8, 10, 12, 20];
const MAX_DURATION_MS = (99 * 60 + 59) * 1000;

/** True for a whole-second duration that isn't one of the preset buttons. */
export function isCustomDuration(ms) {
  return Number.isInteger(ms) && ms >= 1000 && ms <= MAX_DURATION_MS && ms % 1000 === 0
    && !TIME_PRESETS_MIN.some((m) => m * 60_000 === ms);
}

export const DEFAULTS = Object.freeze({
  color: '#ff2a1f',
  sound: 'buzzer',
  volume: 0.9,
  durationMs: 12 * 60_000,
  ambienceOn: false,
  ambience: 'excited',
  ambienceVolume: 0.5,
  ambienceOnlyRunning: false,
  lastCustomMs: null, // last custom period length, shown as an extra preset button
});

const HEX = /^#[0-9a-f]{6}$/i;

function storage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function validate(raw, soundIds = null) {
  const s = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object') return s;
  if (typeof raw.color === 'string' && HEX.test(raw.color)) s.color = raw.color.toLowerCase();
  if (typeof raw.sound === 'string' && (!soundIds || soundIds.includes(raw.sound))) s.sound = raw.sound;
  if (typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1) s.volume = raw.volume;
  if (Number.isFinite(raw.durationMs) && raw.durationMs > 0 && raw.durationMs <= MAX_DURATION_MS) {
    s.durationMs = Math.round(raw.durationMs);
  }
  if (typeof raw.ambienceOn === 'boolean') s.ambienceOn = raw.ambienceOn;
  if (typeof raw.ambience === 'string' && AMBIENCE_IDS.includes(raw.ambience)) s.ambience = raw.ambience;
  if (typeof raw.ambienceVolume === 'number' && raw.ambienceVolume >= 0 && raw.ambienceVolume <= 1) {
    s.ambienceVolume = raw.ambienceVolume;
  }
  if (typeof raw.ambienceOnlyRunning === 'boolean') s.ambienceOnlyRunning = raw.ambienceOnlyRunning;
  if (isCustomDuration(raw.lastCustomMs)) s.lastCustomMs = raw.lastCustomMs;
  return s;
}

export function loadSettings(soundIds) {
  try {
    const txt = storage()?.getItem(STORAGE_KEY);
    return validate(txt ? JSON.parse(txt) : null, soundIds);
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s) {
  try { storage()?.setItem(STORAGE_KEY, JSON.stringify(s)); } catch { /* private mode etc. */ }
}

export function getFlag(key) {
  try { return storage()?.getItem(key) === '1'; } catch { return false; }
}

export function setFlag(key) {
  try { storage()?.setItem(key, '1'); } catch { /* ignore */ }
}

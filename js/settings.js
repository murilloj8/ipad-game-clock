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

export const BACKGROUND_PRESETS = [
  { name: 'Black', value: '#000000' },
  { name: 'Charcoal', value: '#1c1c1e' },
  { name: 'Navy', value: '#0b1f4d' },
  { name: 'Forest green', value: '#0d3b1e' },
  { name: 'Maroon', value: '#4a0d0d' },
  { name: 'Purple', value: '#2e1250' },
];

export const TIME_PRESETS_MIN = [8, 10, 12, 20];
export const MAX_DURATION_MS = (59 * 60 + 59) * 1000; // under an hour
export const PERIOD_COUNTS = [1, 2, 3, 4];
/** The user's own recorded buzzer (see js/recorder.js). */
export const RECORDING_ID = 'recording';

/** WCAG relative luminance of a #rrggbb color, 0 (black) … 1 (white). */
export function luminance(hex) {
  const v = parseInt(hex.slice(1), 16);
  const ch = (c) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch((v >> 16) & 255) + 0.7152 * ch((v >> 8) & 255) + 0.0722 * ch(v & 255);
}

/** WCAG contrast ratio, 1 (identical) … 21 (black on white). */
export function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Below 3:1 (WCAG's minimum for large text) the digits are hard to read across a gym. */
export const MIN_CONTRAST = 3;
export const tooSimilar = (digits, background) => contrast(digits, background) < MIN_CONTRAST;
export const isLight = (hex) => luminance(hex) > 0.4;

/** True for a whole-second duration that isn't one of the preset buttons. */
export function isCustomDuration(ms) {
  return Number.isInteger(ms) && ms >= 1000 && ms <= MAX_DURATION_MS && ms % 1000 === 0
    && !TIME_PRESETS_MIN.some((m) => m * 60_000 === ms);
}

export const DEFAULTS = Object.freeze({
  color: '#ff2a1f',
  background: '#000000',
  sound: 'buzzer',
  periods: 4, // periods in a game (4 quarters)
  period: 1, // the current period
  volume: 0.9,
  durationMs: 12 * 60_000,
  ambienceOn: false,
  ambience: 'excited',
  ambienceVolume: 0.5,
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
  if (typeof raw.background === 'string' && HEX.test(raw.background)) s.background = raw.background.toLowerCase();
  if (tooSimilar(s.color, s.background)) s.background = DEFAULTS.background; // never unreadable
  if (typeof raw.sound === 'string'
    && (!soundIds || soundIds.includes(raw.sound) || raw.sound === RECORDING_ID)) s.sound = raw.sound;
  if (PERIOD_COUNTS.includes(raw.periods)) s.periods = raw.periods;
  if (Number.isInteger(raw.period) && raw.period >= 1 && raw.period <= s.periods) s.period = raw.period;
  if (typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1) s.volume = raw.volume;
  if (Number.isFinite(raw.durationMs) && raw.durationMs > 0 && raw.durationMs <= MAX_DURATION_MS) {
    s.durationMs = Math.round(raw.durationMs);
  }
  if (typeof raw.ambienceOn === 'boolean') s.ambienceOn = raw.ambienceOn;
  if (typeof raw.ambience === 'string' && AMBIENCE_IDS.includes(raw.ambience)) s.ambience = raw.ambience;
  if (typeof raw.ambienceVolume === 'number' && raw.ambienceVolume >= 0 && raw.ambienceVolume <= 1) {
    s.ambienceVolume = raw.ambienceVolume;
  }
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

// Record your own buzzer: one recording, up to 5 seconds, kept only on this device
// (localStorage). Uses the microphone through getUserMedia + MediaRecorder.

export const RECORDING_MAX_SECONDS = 5;
export const RECORDING_KEY = 'gameclock.recording.v1';

function storage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export const recordingSupported = () => !!(globalThis.navigator?.mediaDevices?.getUserMedia && globalThis.MediaRecorder);

/** The saved recording as an ArrayBuffer, or null. */
export async function loadRecording() {
  const url = storage()?.getItem(RECORDING_KEY);
  if (!url) return null;
  try {
    return await (await fetch(url)).arrayBuffer();
  } catch {
    return null;
  }
}

export const hasRecording = () => !!storage()?.getItem(RECORDING_KEY);

export function deleteRecording() {
  try { storage()?.removeItem(RECORDING_KEY); } catch { /* ignore */ }
}

async function saveRecording(blob) {
  const url = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  storage()?.setItem(RECORDING_KEY, url);
}

export class BuzzerRecorder {
  constructor({ onTick = () => {}, onDone = () => {}, onError = () => {} } = {}) {
    this.onTick = onTick;
    this.onDone = onDone;
    this.onError = onError;
    this.recording = false;
    this.media = null;
  }

  async start() {
    if (this.recording) return;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      this.onError('Game Clock can\'t use the microphone. Allow microphone access for this site in your browser settings, then try again.');
      return;
    }
    const chunks = [];
    const media = new MediaRecorder(stream);
    this.media = media;
    const started = performance.now();
    media.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    media.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      clearInterval(this.ticker);
      clearTimeout(this.cutoff);
      this.recording = false;
      this.media = null;
      const seconds = (performance.now() - started) / 1000;
      const blob = new Blob(chunks, { type: media.mimeType || 'audio/mp4' });
      if (seconds < 0.2 || !blob.size) {
        this.onError('The recording was too short. Hold the device near the sound and try again.');
        return;
      }
      try {
        await saveRecording(blob);
        this.onDone();
      } catch {
        this.onError('The recording couldn\'t be saved on this device.');
      }
    };
    media.start();
    this.recording = true;
    this.onTick(RECORDING_MAX_SECONDS);
    this.ticker = setInterval(() => {
      this.onTick(Math.max(0, RECORDING_MAX_SECONDS - (performance.now() - started) / 1000));
    }, 100);
    this.cutoff = setTimeout(() => this.stop(), RECORDING_MAX_SECONDS * 1000);
  }

  /** Stops early; the recording so far is kept. */
  stop() {
    if (this.media && this.media.state !== 'inactive') this.media.stop();
  }
}

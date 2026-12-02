// Keeps the display on while the game clock is in use.
//
// Two mechanisms, used together on iPhone/iPad:
//
// 1. Screen Wake Lock API. Re-requested whenever it's lost: the `release`
//    event, returning to the foreground, every tap, and a watchdog.
// 2. A tiny, visible, black video with a silent audio track. iOS/iPadOS WebKit
//    keeps the display awake while such a video plays (unmuted, not looping,
//    visible in the viewport). This is needed because the Wake Lock API does
//    nothing in Home Screen web apps on iPadOS before 18.4 (a WebKit bug),
//    even though `navigator.wakeLock` exists and `request()` succeeds.
//    Standalone web apps don't send a Safari version in their user agent, so
//    the bug can't be detected reliably and the video always runs on iOS.

const WATCHDOG_MS = 10_000;
const LOOP_BEFORE_END_S = 0.5;

/**
 * iOS/iPadOS version from a user agent, or null when it isn't iOS.
 * iPadOS Safari reports a Mac user agent, so a touch-capable "Macintosh" is an iPad.
 * Returns { major: 0, minor: 0 } for iOS with an unknown version (Home Screen apps).
 */
export function iosVersion(ua = '', maxTouchPoints = 0) {
  const mobile = /iPad|iPhone|iPod/.test(ua);
  const ipadAsMac = /Macintosh/.test(ua) && maxTouchPoints > 1;
  if (!mobile && !ipadAsMac) return null;
  let m = mobile && ua.match(/OS (\d+)_(\d+)/);
  if (!m) m = ua.match(/Version\/(\d+)(?:\.(\d+))?/);
  return m ? { major: Number(m[1]), minor: Number(m[2] || 0) } : { major: 0, minor: 0 };
}

/** False when the Wake Lock API is present but known (or likely) not to work. */
export function wakeLockReliable({ ua = '', maxTouchPoints = 0, standalone = false } = {}) {
  const v = iosVersion(ua, maxTouchPoints);
  if (!v) return true;
  if (!standalone) return v.major > 16 || (v.major === 16 && v.minor >= 4);
  return v.major > 18 || (v.major === 18 && v.minor >= 4);
}

export class KeepAwake {
  /**
   * @param {object} o
   * @param {HTMLVideoElement} [o.video] the keep-awake video element (src already set)
   * @param {boolean} [o.preferVideo] always run the video (iOS), not only as a fallback
   * @param {(status: object) => void} [o.onChange]
   */
  constructor({ video = null, preferVideo = false, onChange = () => {}, nav = navigator, doc = document,
    watchdogMs = WATCHDOG_MS } = {}) {
    Object.assign(this, { video, preferVideo, onChange, nav, doc, watchdogMs });
    this.wanted = false;
    this.lock = null;
    this.lockPending = false;
    this.lockError = null;
    this.videoError = null;
    this.watchdog = 0;

    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'visible') this.poke();
      else this.emit();
    });

    if (video) {
      // A looping attribute disables WebKit's sleep blocking, so loop by hand.
      video.addEventListener('timeupdate', () => {
        if (video.duration && video.currentTime > video.duration - LOOP_BEFORE_END_S) video.currentTime = 0;
      });
      video.addEventListener('ended', () => { if (this.wanted) this.playVideo(); });
      video.addEventListener('pause', () => {
        this.emit();
        // Paused by the system (e.g. an audio interruption). Retrying may need a tap,
        // which poke() handles; the watchdog also tries.
        if (this.wanted && doc.visibilityState === 'visible') setTimeout(() => this.playVideo(), 500);
      });
      video.addEventListener('playing', () => this.emit());
    }
  }

  get supportsWakeLock() { return !!this.nav.wakeLock; }

  /** The video runs on iOS, when the Wake Lock API is missing, or after it failed. */
  get useVideo() {
    return !!this.video && (this.preferVideo || !this.supportsWakeLock || !!this.lockError);
  }

  get videoPlaying() { return !!this.video && !this.video.paused && !this.video.ended; }

  get status() {
    const wakeLock = !!this.lock;
    const video = this.videoPlaying;
    return {
      wanted: this.wanted,
      wakeLock,
      video,
      active: wakeLock || video,
      error: (!wakeLock && !video && (this.videoError || this.lockError)) || null,
    };
  }

  /** Turn keeping awake on or off. Call from a user gesture when turning on. */
  set(want) {
    if (want === this.wanted) {
      if (want) this.poke();
      return;
    }
    this.wanted = want;
    if (want) {
      this.engage();
      this.watchdog = setInterval(() => this.poke(), this.watchdogMs);
    } else {
      clearInterval(this.watchdog);
      this.watchdog = 0;
      this.video?.pause();
      const l = this.lock;
      this.lock = null;
      l?.release().catch(() => {});
      this.emit();
    }
  }

  /** Re-acquire anything that was lost. Cheap; call it on every user gesture. */
  poke() {
    if (this.wanted && this.doc.visibilityState === 'visible') this.engage();
    else this.emit();
  }

  engage() {
    // The video first and synchronously: iOS only lets it start inside a user gesture.
    if (this.useVideo) this.playVideo();
    this.requestLock();
  }

  playVideo() {
    const v = this.video;
    if (!v || !this.wanted || this.videoPlaying || this.doc.visibilityState !== 'visible') return;
    let p;
    try { p = v.play(); } catch (err) { p = Promise.reject(err); }
    Promise.resolve(p).then(
      () => { this.videoError = null; this.emit(); },
      (err) => { this.videoError = err; this.emit(); },
    );
  }

  async requestLock() {
    if (!this.supportsWakeLock || this.lock || this.lockPending || this.doc.visibilityState !== 'visible') return;
    this.lockPending = true;
    try {
      const l = await this.nav.wakeLock.request('screen');
      if (!this.wanted) { l.release().catch(() => {}); return; }
      this.lock = l;
      this.lockError = null;
      l.addEventListener('release', () => {
        if (this.lock !== l) return;
        this.lock = null;
        this.emit();
        // Released by the system while still needed: ask again right away.
        if (this.wanted) this.poke();
      });
    } catch (err) {
      this.lockError = err;
      // No wake lock: fall back to the video (it may need the next tap to start).
      if (this.wanted && this.useVideo) this.playVideo();
    } finally {
      this.lockPending = false;
      this.emit();
    }
  }

  emit() {
    try { this.onChange(this.status); } catch (err) { console.warn(err); }
  }
}

/** Creates the keep-awake <video>: 4×4 px, black on black, bottom-left, ignored by taps. */
export function createKeepAwakeVideo(src, doc = document) {
  const v = doc.createElement('video');
  v.className = 'keepawake';
  for (const a of ['playsinline', 'webkit-playsinline', 'disablepictureinpicture', 'disableremoteplayback']) {
    v.setAttribute(a, '');
  }
  v.setAttribute('x-webkit-airplay', 'deny');
  v.setAttribute('aria-hidden', 'true');
  v.setAttribute('tabindex', '-1');
  v.preload = 'auto';
  v.muted = false; // must be unmuted: WebKit doesn't block sleep for muted media
  v.src = src;
  doc.body.appendChild(v);
  return v;
}

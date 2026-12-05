export type EmbedMode = 'private' | 'standard';
export interface PlayerSample { state: number; position: number; loaded: number }

// Times are monotonic milliseconds supplied by the caller (performance.now).
export class PlayerResilience {
  state = -1;
  stateSince = 0;
  lastProgressAt = 0;
  graceUntil = 0;
  private position = 0;
  private loaded = 0;
  private driftSince: number | null = null;
  private lastSeekAt = -Infinity;
  private healthySince: number | null = null;
  private attempts = { private: 0, standard: 0 };
  private lastRetryAt = -Infinity;
  exhausted = false;

  constructor(now = 0) { this.beginAttempt(now); }

  beginAttempt(now: number) {
    this.state = -1;
    this.stateSince = this.lastProgressAt = now;
    this.position = this.loaded = 0;
    this.healthySince = null;
    this.deferSync(now);
  }

  deferSync(now: number) {
    this.graceUntil = now + 3000;
    this.driftSince = null;
  }

  observe(sample: PlayerSample, now: number) {
    if (sample.state !== this.state) {
      this.state = sample.state;
      this.stateSince = now;
      this.healthySince = null;
      if (sample.state === 1) this.deferSync(now);
    }
    const progressing = Math.abs(sample.position - this.position) > 0.25 || sample.loaded > this.loaded + 0.001;
    if (progressing) {
      this.lastProgressAt = now;
      this.position = sample.position;
      this.loaded = sample.loaded;
    }
    if (sample.state === 1 && progressing) {
      this.healthySince ??= now;
      if (now - this.healthySince >= 30000) this.resetRetries();
    } else if (sample.state !== 1 || now - this.lastProgressAt > 5000) this.healthySince = null;
  }

  shouldCorrect(drift: number, now: number, blocked: boolean) {
    if (blocked || this.exhausted || this.state !== 1 || now < this.graceUntil || Math.abs(drift) <= 2.5) {
      this.driftSince = null;
      return false;
    }
    this.driftSince ??= now;
    if (now - this.driftSince < 2000 || now - this.lastSeekAt < 8000) return false;
    this.lastSeekAt = now;
    this.driftSince = null;
    return true;
  }

  retry(mode: EmbedMode, now: number): number | null {
    if (this.exhausted || now - this.lastRetryAt < 5000) return null;
    if (this.attempts[mode] >= 2) { this.exhausted = true; return null; }
    this.lastRetryAt = now;
    return ++this.attempts[mode] === 1 ? 1500 : 4000;
  }

  resetRetries() {
    this.attempts = { private: 0, standard: 0 };
    this.lastRetryAt = -Infinity;
    this.exhausted = false;
  }
}

export const EMBED_PREFERENCE_KEY = 'syncbox:youtube-embed-mode:v2';
export function readEmbedPreference(storage: Pick<Storage, 'getItem'>, now = Date.now()): EmbedMode {
  try {
    const value = JSON.parse(storage.getItem(EMBED_PREFERENCE_KEY) || 'null');
    return value?.mode === 'standard' && Number.isFinite(value.expiresAt) && value.expiresAt > now && value.expiresAt <= now + 30 * 60 * 1000 ? 'standard' : 'private';
  } catch { return 'private'; }
}


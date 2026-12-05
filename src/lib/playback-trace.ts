type TraceValue = string | number | boolean | null;
export interface PlaybackTraceEntry { at: string; event: string; values: Record<string, TraceValue> }
const entries: PlaybackTraceEntry[] = [];
let lastSampleAt = -Infinity;

// Explicit fields only. Never collect URLs, credentials, room names or chat.
export function tracePlayback(event: string, values: Record<string, TraceValue> = {}) {
  if (event === 'sample') {
    if (performance.now() - lastSampleAt < 5000) return;
    lastSampleAt = performance.now();
  }
  entries.push({ at: new Date().toISOString(), event, values });
  if (entries.length > 240) entries.splice(0, entries.length - 240);
}

export function playbackReport() {
  const duration = entries.filter(entry => entry.event === 'buffering_end' || entry.event === 'buffering_interrupted').reduce((sum, entry) => sum + Number(entry.values.milliseconds || 0), 0);
  let previousState = -1, bufferingCount = 0;
  for (const entry of entries) if (entry.event === 'player_state') {
    if (entry.values.state === 3 && previousState !== 3) bufferingCount++;
    previousState = Number(entry.values.state);
  }
  return {
    generatedAt: new Date().toISOString(),
    online: navigator.onLine,
    visibility: document.visibilityState,
    summary: {
      bufferingCount,
      completedBufferingMs: duration,
      automaticSeeks: entries.filter(entry => entry.event === 'seek' && entry.values.reason === 'drift').length,
      playerLoads: entries.filter(entry => entry.event === 'player_load').length,
      roomSocketCloses: entries.filter(entry => entry.event === 'room_socket_closed').length,
    },
    limitations: [
      'Measurements apply only to this browser and network.',
      'Iframe HTTP status and response body are not available to the parent page.',
      'A timeout does not identify a network filter; ready does not mean media playback.',
      'loadedFraction is a player estimate, not buffered seconds or audio bitrate.',
    ],
    events: entries.slice(),
  };
}

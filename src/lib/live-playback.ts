import type { PlaybackState, VideoItem } from '../types';

export function videoMetadata(video: VideoItem): VideoItem {
  return {
    id: video.id, title: video.title, channel: video.channel ?? '', thumbnail: video.thumbnail,
    duration: video.liveStatus === 'live' || video.liveStatus === 'upcoming' ? 0 : video.duration ?? 0,
    ...(video.liveStatus ? { liveStatus: video.liveStatus } : {}),
  };
}

export function followsLiveEdge(video: VideoItem | null, playback: Pick<PlaybackState, 'liveMode'>): boolean {
  return isLiveVideo(video, playback) && playback.liveMode !== 'dvr';
}

export function isLiveVideo(video: VideoItem | null, playback: Pick<PlaybackState, 'liveMode'>): boolean {
  return video?.liveStatus === 'live' || Boolean(video && !video.liveStatus && playback.liveMode);
}

export function timelineEnd(video: VideoItem | null, playerDuration: number, live: boolean): number {
  return Math.max(0, Number.isFinite(playerDuration) && playerDuration > 0 ? playerDuration : live ? 0 : video?.duration || 0);
}

// Some live players keep getDuration() at the value from their initial manifest.
// Only use this clock for confirmed live content; completed VODs stay finite.
export class LiveClock {
  private reported = 0;
  private observedAt = 0;
  private edge: { position: number; at: number } | null = null;
  get anchored() { return this.edge !== null; }
  anchor(position: number, now: number) {
    if (Number.isFinite(position) && position > 0) this.edge = { position: position + 2, at: now };
  }
  duration(reported: number, position: number, now: number): number {
    position = Number.isFinite(position) ? Math.max(0, position) : 0;
    // getDuration can include a pre-event offset or future Premiere content.
    // A fresh native live load establishes the latest playable coordinate.
    if (this.edge) return Math.max(position, this.edge.position + Math.max(0, now - this.edge.at) / 1000);
    if (!Number.isFinite(reported) || reported <= 0) return position;
    if (reported !== this.reported) { this.reported = reported; this.observedAt = now; }
    return Math.max(position || 0, reported + Math.max(0, now - this.observedAt) / 1000);
  }
}

export interface PlaybackStartExpectation { revision: number; videoId: string }
export function canStartQueuedPlayback(value: unknown, expected: PlaybackStartExpectation): boolean {
  const playback = value as { status?: string; reason?: string; revision?: number; video?: { id?: string } } | null;
  return Boolean(playback && playback.status === 'paused' && playback.reason === 'queue' && playback.revision === expected.revision && playback.video?.id === expected.videoId);
}

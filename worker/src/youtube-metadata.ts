export interface YouTubeItem {
  id: string | { videoId?: string };
  snippet: {
    title: string; channelTitle: string; thumbnails: Record<string, { url: string }>;
    resourceId?: { videoId?: string }; liveBroadcastContent?: string;
  };
  contentDetails?: { duration?: string; videoId?: string };
  liveStreamingDetails?: { actualStartTime?: string; actualEndTime?: string };
}

export function durationToSeconds(value?: string): number | undefined {
  if (!value) return undefined;
  const match = value.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!match) return undefined;
  return Number(match[1] ?? 0) * 86400 + Number(match[2] ?? 0) * 3600 + Number(match[3] ?? 0) * 60 + Number(match[4] ?? 0);
}

export function videoFromItem(item: YouTubeItem) {
  const id = typeof item.id === 'string' ? item.id : item.id.videoId ?? item.contentDetails?.videoId ?? item.snippet.resourceId?.videoId;
  if (!id) return null;
  const thumbnails = item.snippet.thumbnails;
  const details = item.liveStreamingDetails;
  const liveStatus = details?.actualEndTime ? 'ended' as const
    : item.snippet.liveBroadcastContent === 'live' || (details?.actualStartTime && item.snippet.liveBroadcastContent !== 'upcoming') ? 'live' as const
      : item.snippet.liveBroadcastContent === 'upcoming' ? 'upcoming' as const : undefined;
  return {
    id, title: item.snippet.title, channel: item.snippet.channelTitle,
    thumbnail: thumbnails.medium?.url ?? thumbnails.high?.url ?? thumbnails.default?.url ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    duration: liveStatus === 'live' || liveStatus === 'upcoming' ? 0 : durationToSeconds(item.contentDetails?.duration),
    ...(liveStatus ? { liveStatus } : {}),
  };
}

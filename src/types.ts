export type Role = 'host' | 'dj' | 'listener';
export type PlaybackStatus = 'playing' | 'paused';
export type LoopMode = 'off' | 'one' | 'all';

export interface VideoItem {
  id: string;
  title: string;
  channel?: string;
  thumbnail: string;
  duration?: number;
  liveStatus?: 'live' | 'upcoming' | 'ended';
}

export interface QueueItem extends VideoItem {
  queueId: string;
  addedAt: number;
  addedBy: string;
  addedByName: string;
  votes?: Record<string, true>;
  playbackIssue?: QueuePlaybackIssue;
}

export interface QueuePlaybackIssue {
  status: 'retrying' | 'failed';
  message: string;
  code?: number;
  embedMode: 'private' | 'standard';
  attempts: number;
  updatedAt: number;
}

export interface QueueHistoryItem extends VideoItem {
  historyId: string;
  playedAt: number;
  playedBy: string;
  addedByName?: string;
}

export interface Member {
  uid: string;
  name: string;
  role: Role;
  joinedAt: number;
  online: boolean;
  musicMuted?: boolean;
}

export interface VoicePresence {
  uid: string;
  name: string;
  sessionId: string;
  trackName: string;
  joinedAt: number;
  muted: boolean;
  forcedMuted?: boolean;
}

export interface BanRecord {
  uid: string;
  name: string;
  bannedAt: number;
  bannedBy: string;
}

export interface PublicRoom {
  roomId: string;
  name: string;
  updatedAt: number;
  ownerUid: string;
}

export interface RoomMeta {
  name: string;
  hostUid: string;
  coHosts?: Record<string, true>;
  createdAt: number;
  isPublic: boolean;
  sponsorBlockEnabled: boolean;
  sponsorCategories: string[];
  loopMode?: LoopMode;
  allowListenersToAdd?: boolean;
  chatEnabled?: boolean;
  expiresAt?: number;
}

export interface PlaybackState {
  video: VideoItem | null;
  status: PlaybackStatus;
  position: number;
  volume: number;
  playbackRate?: number;
  liveMode?: 'edge' | 'dvr';
  updatedAt: number;
  revision: number;
  changedBy: string;
  reason?: 'control' | 'sponsorblock' | 'queue';
}

export interface ChatMessage {
  id: string;
  uid: string;
  name: string;
  text: string;
  sentAt: number;
}

export type ActivityType =
  | 'queue_add'
  | 'queue_remove'
  | 'queue_clear'
  | 'track_change'
  | 'video_error'
  | 'loop_change'
  | 'settings_change'
  | 'owner_transfer'
  | 'role_change'
  | 'moderation';

export interface ActivityLogItem {
  id: string;
  type: ActivityType;
  actorUid: string;
  actorName: string;
  text: string;
  createdAt: number;
}

export interface PlaybackDiagnostic {
  id: string;
  event: 'playing' | 'error' | 'fallback' | 'buffering' | 'api_error' | 'api_timeout' | 'ready_timeout' | 'autoplay_blocked' | 'stalled' | 'recovered';
  videoId: string;
  embedMode: 'private' | 'standard';
  playerState: number;
  startupMs?: number;
  errorCode?: number;
  browser: 'chrome' | 'edge' | 'firefox' | 'safari' | 'other';
  device: 'mobile' | 'desktop';
  clientId: string;
  visibility: 'visible' | 'hidden';
  online: boolean;
  coordinator: boolean;
  createdAt: number;
}

export interface SponsorSegment {
  segment: [number, number];
  category: string;
  actionType: string;
  UUID?: string;
}

export interface ParsedYouTubeInput {
  videoId?: string;
  playlistId?: string;
  startSeconds?: number;
}

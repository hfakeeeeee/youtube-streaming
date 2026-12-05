import type { SponsorSegment, VideoItem } from '../types';
import { getFirebaseAppCheckToken, getFirebaseIdToken } from './firebase';
import { fallbackVideoMetadata } from './youtube';
import { appCheckRequest } from './app-check-request';

const baseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export interface SearchQuota {
  limit: number;
  used: number;
  remaining: number;
  estimated: true;
}

async function getJson<T>(path: string, fresh = false): Promise<T> {
  if (!baseUrl) throw new Error('Chưa cấu hình VITE_API_BASE_URL');
  const headers=import.meta.env.VITE_DATA_BACKEND==='neon'?{Authorization:`Bearer ${await getFirebaseIdToken()}`} : undefined;
  const response = await appCheckRequest(`${baseUrl}${path}`, {headers, ...(fresh ? { cache: 'no-store' as const } : {})}, getFirebaseAppCheckToken);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error ?? 'Yêu cầu thất bại');
  return body as T;
}

export async function postAuthenticatedJson<T>(path: string, payload: unknown): Promise<T> {
  if (!baseUrl) throw new Error('Chưa cấu hình VITE_API_BASE_URL');
  const token = await getFirebaseIdToken();
  const response = await appCheckRequest(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  }, getFirebaseAppCheckToken);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((body as { error?: string }).error ?? 'Yêu cầu voice thất bại');
  return body as T;
}

export async function searchVideos(query: string): Promise<VideoItem[]> {
  return getJson<VideoItem[]>(`/api/search?q=${encodeURIComponent(query)}`);
}

export async function getSearchQuota(): Promise<SearchQuota | null> {
  if (!baseUrl) return null;
  return getJson<SearchQuota | null>('/api/quota').catch(() => null);
}

export async function getVideo(videoId: string, fresh = false): Promise<VideoItem> {
  try {
    return await getJson<VideoItem>(`/api/videos/${encodeURIComponent(videoId)}`, fresh);
  } catch {
    return fallbackVideoMetadata(videoId);
  }
}

export async function getPlaylist(playlistId: string): Promise<VideoItem[]> {
  return getJson<VideoItem[]>(`/api/playlists/${encodeURIComponent(playlistId)}`);
}

export async function getSponsorSegments(videoId: string, categories: string[]): Promise<SponsorSegment[]> {
  if (!baseUrl) return [];
  return getJson<SponsorSegment[]>(
    `/api/sponsor/${encodeURIComponent(videoId)}?categories=${encodeURIComponent(categories.join(','))}`,
  ).catch(() => []);
}

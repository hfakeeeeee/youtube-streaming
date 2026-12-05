import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { tracePlayback } from '../lib/playback-trace';
import { LiveClock } from '../lib/live-playback';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface PlayerHandle {
  play: () => void;
  pause: () => void;
  seek: (seconds: number) => void;
  currentTime: () => number;
  duration: () => number;
  reportedDuration: () => number;
  state: () => number;
  videoId: () => string;
  loadedFraction: () => number;
  goLive: () => void;
  setVolume: (volume: number) => void;
  activate: () => void;
}

interface Props {
  videoId?: string;
  startSeconds?: number;
  autoPlay?: boolean;
  live?: boolean;
  followLive?: boolean;
  playbackRate?: number;
  embedMode?: 'private' | 'standard';
  onReady?: () => void;
  onPlaybackRates?: (rates: number[]) => void;
  onCued?: (videoId: string) => void;
  onPlaying?: (videoId: string) => void;
  onState?: (state: number, videoId: string) => void;
  onEnded?: () => void;
  onError?: (code: number) => void;
  onAutoplayBlocked?: () => void;
  onUnavailable?: (reason: 'api_error' | 'api_timeout' | 'ready_timeout') => void;
}

let apiPromise: Promise<any> | null = null;
const YOUTUBE_API_SRC = 'https://www.youtube.com/iframe_api';
const API_LOAD_TIMEOUT_MS = 20000;

function loadApi(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    let settled = false;
    const previous = window.onYouTubeIframeAPIReady;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      script?.removeEventListener('error', handleError);
      callback();
    };
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      finish(() => resolve(window.YT));
    };
    let script = document.querySelector<HTMLScriptElement>(`script[src="${YOUTUBE_API_SRC}"]`);
    const handleError = () => finish(() => {
      script?.remove();
      reject(new Error('api_error'));
    });
    if (!script) {
      script = document.createElement('script');
      script.src = YOUTUBE_API_SRC;
      script.async = true;
      document.head.appendChild(script);
    }
    script.addEventListener('error', handleError, { once: true });
    const timeout = window.setTimeout(() => finish(() => {
      script?.remove();
      reject(new Error('api_timeout'));
    }), API_LOAD_TIMEOUT_MS);
  }).catch((error) => {
    // A failed singleton must not poison all later player remounts.
    apiPromise = null;
    throw error;
  });
  return apiPromise;
}

function buildEmbedUrl(videoId: string | undefined, startSeconds: number, embedMode: 'private' | 'standard'): string {
  const params = new URLSearchParams({
    enablejsapi: '1',
    autoplay: '0',
    controls: '0',
    playsinline: '1',
    rel: '0',
    origin: window.location.origin,
  });
  if (startSeconds > 0) params.set('start', String(Math.floor(startSeconds)));
  const host = embedMode === 'private' ? 'www.youtube-nocookie.com' : 'www.youtube.com';
  return `https://${host}/embed/${encodeURIComponent(videoId ?? '')}?${params}`;
}

export const YouTubePlayer = forwardRef<PlayerHandle, Props>(function YouTubePlayer(
  { videoId, startSeconds = 0, autoPlay = false, live = false, followLive = true, playbackRate = 1, embedMode = 'private', onReady, onCued, onPlaying, onState, onEnded, onError, onAutoplayBlocked, onUnavailable, onPlaybackRates },
  forwardedRef,
) {
  const mountRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const iframeId = useRef(`syncbox-youtube-${Math.random().toString(36).slice(2)}`).current;
  const latestCallbacks = useRef({ onReady, onCued, onPlaying, onState, onEnded, onError, onAutoplayBlocked, onUnavailable, onPlaybackRates });
  const initialVideo = useRef({ videoId, startSeconds, embedMode });
  const latestStartSeconds = useRef(startSeconds);
  const latestPlaybackRate = useRef(playbackRate);
  const latestLive = useRef(live);
  latestLive.current = live;
  const latestFollowLive = useRef(followLive);
  latestFollowLive.current = followLive;
  const awaitingLiveReload = useRef(false);
  const liveClock = useRef(new LiveClock());
  const playRequestedAt = useRef<number | undefined>(undefined);
  latestPlaybackRate.current = playbackRate;
  const [ready, setReady] = useState(false);
  latestCallbacks.current = { onReady, onCued, onPlaying, onState, onEnded, onError, onAutoplayBlocked, onUnavailable, onPlaybackRates };
  latestStartSeconds.current = startSeconds;

  useImperativeHandle(forwardedRef, () => ({
    play: () => { playRequestedAt.current ??= performance.now(); playerRef.current?.playVideo?.(); },
    pause: () => playerRef.current?.pauseVideo?.(),
    seek: (seconds) => playerRef.current?.seekTo?.(Math.max(0, seconds), true),
    currentTime: () => Number(playerRef.current?.getCurrentTime?.() ?? 0),
    duration: () => {
      const reported = Number(playerRef.current?.getDuration?.() ?? 0);
      const position = Number(playerRef.current?.getCurrentTime?.() ?? 0);
      if (latestLive.current && latestFollowLive.current && !awaitingLiveReload.current && !liveClock.current.anchored && playerRef.current?.getPlayerState?.() === 1) liveClock.current.anchor(position, performance.now());
      return latestLive.current ? liveClock.current.duration(reported, position, performance.now()) : reported;
    },
    reportedDuration: () => Number(playerRef.current?.getDuration?.() ?? 0),
    state: () => Number(playerRef.current?.getPlayerState?.() ?? -1),
    videoId: () => String(playerRef.current?.getVideoData?.()?.video_id ?? ''),
    loadedFraction: () => Number(playerRef.current?.getVideoLoadedFraction?.() ?? 0),
    goLive: () => {
      const id = String(playerRef.current?.getVideoData?.()?.video_id ?? '');
      if (!id) return;
      // Request a fresh live manifest without a saved start timestamp. Seeking
      // to getDuration() can otherwise land on the old submit-time snapshot.
      liveClock.current = new LiveClock();
      awaitingLiveReload.current = true;
      playerRef.current?.loadVideoById?.({ videoId: id });
      playRequestedAt.current ??= performance.now();
      playerRef.current?.playVideo?.();
      tracePlayback('go_live', { reload: true });
    },
    setVolume: (volume) => playerRef.current?.setVolume?.(Math.min(100, Math.max(0, volume))),
    activate: () => {
      playRequestedAt.current ??= performance.now();
      playerRef.current?.unMute?.();
      playerRef.current?.playVideo?.();
    },
  }), []);

  useEffect(() => {
    let disposed = false;
    let playerReady = false;
    let readyTimeout: number | undefined;
    const startedAt = performance.now();
    let bufferingAt: number | undefined;
    let reportedPlaying = false;
    const mount = mountRef.current;
    if (!mount) return undefined;

    tracePlayback('player_load', { mode: initialVideo.current.embedMode });
    const iframe = document.createElement('iframe');
    iframe.id = iframeId;
    iframe.title = 'YouTube video player';
    iframe.width = '100%';
    iframe.height = '100%';
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
    iframe.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; fullscreen; web-share');
    iframe.setAttribute('allowfullscreen', '');
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.src = buildEmbedUrl(initialVideo.current.videoId, initialVideo.current.startSeconds, initialVideo.current.embedMode);
    mount.replaceChildren(iframe);

    loadApi().then((YT) => {
      if (disposed || !mountRef.current || playerRef.current) return;
      tracePlayback('api_ready', { milliseconds: Math.round(performance.now() - startedAt) });
      readyTimeout = window.setTimeout(() => {
        if (!disposed && !playerReady) {
          tracePlayback('iframe_unavailable', { reason: 'ready_timeout' });
          latestCallbacks.current.onUnavailable?.('ready_timeout');
        }
      }, 25000);
      playerRef.current = new YT.Player(iframeId, {
        events: {
          onReady: () => {
            if (disposed) return;
            playerReady = true;
            tracePlayback('iframe_ready', { milliseconds: Math.round(performance.now() - startedAt) });
            window.clearTimeout(readyTimeout);
            latestCallbacks.current.onPlaybackRates?.(playerRef.current?.getAvailablePlaybackRates?.() ?? [1]);
            setReady(true);
            playerRef.current?.setPlaybackRate?.(latestPlaybackRate.current);
            latestCallbacks.current.onReady?.();
            const cuedId = String(playerRef.current?.getVideoData?.()?.video_id ?? '');
            if (cuedId) latestCallbacks.current.onCued?.(cuedId);
          },
          onStateChange: (event: { data: number }) => {
            if (disposed) return;
            const currentId = String(playerRef.current?.getVideoData?.()?.video_id ?? '');
            if (currentId !== initialVideo.current.videoId) return;
            const now = performance.now();
            if (event.data === 1) {
              awaitingLiveReload.current = false;
              if (latestLive.current && latestFollowLive.current && !liveClock.current.anchored) liveClock.current.anchor(Number(playerRef.current?.getCurrentTime?.() ?? 0), now);
            }
            tracePlayback('player_state', { state: event.data });
            if (event.data === 3) bufferingAt ??= now;
            else if (bufferingAt !== undefined) {
              tracePlayback('buffering_end', { milliseconds: Math.round(now - bufferingAt) });
              bufferingAt = undefined;
            }
            if (event.data === 1 && !reportedPlaying) {
              reportedPlaying = true;
              tracePlayback('first_playing', { milliseconds: Math.round(now - startedAt), playToPlayingMs: Math.round(now - (playRequestedAt.current ?? startedAt)) });
            }
            latestCallbacks.current.onState?.(event.data, currentId);
            // YouTube resets the rate when loading/cueing another video.
            if (event.data === YT.PlayerState.CUED || event.data === YT.PlayerState.PLAYING) {
              latestCallbacks.current.onPlaybackRates?.(playerRef.current?.getAvailablePlaybackRates?.() ?? [1]);
              if (playerRef.current?.getPlaybackRate?.() !== latestPlaybackRate.current) {
                playerRef.current?.setPlaybackRate?.(latestPlaybackRate.current);
              }
            }
            if (event.data === YT.PlayerState.CUED) {
              const cuedId = String(playerRef.current?.getVideoData?.()?.video_id ?? '');
              if (cuedId) latestCallbacks.current.onCued?.(cuedId);
            }
            if (event.data === YT.PlayerState.PLAYING) {
              const playingId = String(playerRef.current?.getVideoData?.()?.video_id ?? '');
              if (playingId) latestCallbacks.current.onPlaying?.(playingId);
            }
            if (event.data === YT.PlayerState.ENDED) latestCallbacks.current.onEnded?.();
          },
          onError: (event: { data: number }) => {
            if (disposed) return;
            tracePlayback('player_error', { code: Number(event.data) });
            latestCallbacks.current.onError?.(Number(event.data));
          },
          onAutoplayBlocked: () => {
            if (disposed) return;
            tracePlayback('autoplay_blocked');
            latestCallbacks.current.onAutoplayBlocked?.();
          },
        },
      });
    }).catch((error) => {
      if (disposed) return;
      tracePlayback('api_failure', { reason: error instanceof Error ? error.message : 'api_error' });
      latestCallbacks.current.onUnavailable?.(error instanceof Error && error.message === 'api_timeout' ? 'api_timeout' : 'api_error');
    });
    return () => {
      disposed = true;
      tracePlayback('player_dispose');
      if (bufferingAt !== undefined) tracePlayback('buffering_interrupted', { milliseconds: Math.round(performance.now() - bufferingAt) });
      window.clearTimeout(readyTimeout);
      playerRef.current?.destroy?.();
      playerRef.current = null;
      mount.replaceChildren();
    };
  }, [iframeId]);

  useEffect(() => {
    if (!ready || !videoId) return;
    if (autoPlay) playRequestedAt.current ??= performance.now();
    const loadedId = playerRef.current?.getVideoData?.()?.video_id;
    if (loadedId !== videoId) {
      const nextStart = latestStartSeconds.current;
      if (autoPlay) playerRef.current?.loadVideoById?.({ videoId, startSeconds: nextStart });
      else playerRef.current?.cueVideoById?.({ videoId, startSeconds: nextStart });
      return;
    }
    const state = Number(playerRef.current?.getPlayerState?.() ?? -1);
    if (autoPlay && state !== 1 && state !== 3) playerRef.current?.playVideo?.();
  }, [autoPlay, ready, videoId]);

  useEffect(() => {
    if (ready) playerRef.current?.setPlaybackRate?.(playbackRate);
  }, [ready, playbackRate]);

  return <div className="youtube-player" ref={mountRef} aria-label="YouTube player" />;
});

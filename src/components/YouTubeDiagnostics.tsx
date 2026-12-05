import { useEffect, useRef, useState } from 'react';
import { Brand } from './Brand';
import { YouTubePlayer, type PlayerHandle } from './YouTubePlayer';
import { parseYouTubeInput } from '../lib/youtube';
import { playbackReport, tracePlayback } from '../lib/playback-trace';
import type { EmbedMode } from '../lib/player-resilience';
import './firebase-connectivity.css';
import './youtube-diagnostics.css';

const states: Record<number, string> = { '-1': 'Chưa bắt đầu', 0: 'Đã kết thúc', 1: 'Đang phát', 2: 'Đã tạm dừng', 3: 'Đang chờ tải', 5: 'Đã nạp video' };
export default function YouTubeDiagnostics() {
  const [input, setInput] = useState('M7lc1UVf-VE');
  const [mode, setMode] = useState<EmbedMode>('private');
  const [live, setLive] = useState(false);
  const [run, setRun] = useState<{ videoId: string; mode: EmbedMode; live: boolean; attempt: number } | null>(null);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('Chưa kiểm tra. Mở trang này chưa kết nối YouTube.');
  const [sample, setSample] = useState({ state: -1, position: 0, loaded: 0, duration: 0, reportedDuration: 0 });
  const player = useRef<PlayerHandle>(null);
  useEffect(() => {
    if (!run) return;
    const timer = window.setInterval(() => {
      const next = { state: player.current?.state() ?? -1, position: player.current?.currentTime() ?? 0, loaded: player.current?.loadedFraction() ?? 0, duration: player.current?.duration() ?? 0, reportedDuration: player.current?.reportedDuration() ?? 0 };
      setSample(next);
      tracePlayback('sample', { state: next.state, position: next.position, loadedFraction: next.loaded, duration: next.duration, reportedDuration: next.reportedDuration });
    }, 500);
    return () => window.clearInterval(timer);
  }, [run]);
  function start() {
    let videoId = input.trim();
    if (!/^[\w-]{11}$/.test(videoId)) {
      try { videoId = parseYouTubeInput(videoId)?.videoId || ''; } catch { videoId = ''; }
    }
    if (!/^[\w-]{11}$/.test(videoId)) { setMessage('Nhập video ID hoặc liên kết YouTube hợp lệ.'); return; }
    setReady(false);
    setMessage('Đang tải player. Khi sẵn sàng, bấm Phát thử để đo đường media.');
    setRun(previous => ({ videoId, mode, live, attempt: (previous?.attempt ?? 0) + 1 }));
  }
  function download() {
    const blob = new Blob([JSON.stringify(playbackReport(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'syncbox-player-diagnostics.json';
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <main className="firebase-connectivity youtube-diagnostics">
    <nav><Brand/><a href="#/diagnostics/firebase">Kết nối Firebase</a><a href="#/">Về Syncbox</a></nav>
    <h1>Chẩn đoán YouTube</h1>
    <p className="fc-muted">Kiểm tra ngay trên thiết bị và mạng đang gặp lỗi. Player thử độc lập với phòng, không tự retry hoặc tua đồng bộ.</p>
    <div className="fc-notice">Player sẵn sàng chưa có nghĩa nhạc phát được. Trang này không đọc được HTTP status của iframe và không thể xác định bộ lọc mạng chỉ từ timeout. Chế độ tương thích có thể bị hạn chế trên mạng công ty.</div>
    <div className="yd-fields">
      <label>Video ID hoặc liên kết<input value={input} onChange={event => setInput(event.target.value)} /></label>
      <label>Chế độ<select value={mode} onChange={event => setMode(event.target.value as EmbedMode)}><option value="private">Riêng tư · nocookie</option><option value="standard">Tương thích · youtube.com</option></select></label>
    </div>
    <label><input type="checkbox" checked={live} onChange={event => setLive(event.target.checked)}/> Kiểm tra livestream</label>
    <div className="fc-actions">
      <button className="primary-button" onClick={start}>Tải player thử</button>
      <button disabled={!ready} onClick={() => { tracePlayback('manual_play'); player.current?.activate(); }}>Phát thử</button>
      <button disabled={!ready} onClick={() => player.current?.pause()}>Tạm dừng</button>
      {run?.live && <button disabled={!ready} onClick={() => player.current?.goLive()}>Về trực tiếp</button>}
      <button disabled={!run} onClick={() => { setRun(null); setReady(false); setMessage('Đã dừng phép thử.'); }}>Dừng phép thử</button>
      <button onClick={download}>Tải báo cáo JSON</button>
    </div>
    <p role="status" aria-live="polite">{message}</p>
    {run && <div className="yd-player"><YouTubePlayer key={`${run.videoId}:${run.mode}:${run.attempt}`} ref={player} videoId={run.videoId} embedMode={run.mode} live={run.live} autoPlay={false}
      onReady={() => { setReady(true); setMessage('Player sẵn sàng. Bấm Phát thử để kiểm tra media.'); }}
      onState={state => setMessage(states[state] || `Trạng thái ${state}`)}
      onError={code => setMessage(`YouTube báo lỗi ${code}. Mã lỗi không tự xác định bên chặn kết nối.`)}
      onAutoplayBlocked={() => setMessage('Trình duyệt cần thao tác trực tiếp. Bấm Phát thử.')}
      onUnavailable={reason => setMessage(`Player chưa sẵn sàng (${reason}). Không tự đổi chế độ; bạn có thể chọn thử lại.`)}
    /></div>}
    <dl className="yd-metrics"><div><dt>Trạng thái</dt><dd>{states[sample.state]}</dd></div><div><dt>Vị trí phát</dt><dd>{sample.position.toFixed(1)} giây</dd></div><div><dt>Tỷ lệ nạp ước tính</dt><dd>{(sample.loaded * 100).toFixed(1)}%</dd></div><div><dt>Độ dài hiện tại</dt><dd>{sample.duration.toFixed(1)} giây</dd></div></dl>
    {run?.live && <p className="fc-muted">YouTube báo độ dài {sample.reportedDuration.toFixed(1)} giây. Mốc live được ước lượng tiến theo thời gian khi giá trị này đứng yên; phạm vi xem lại thực tế vẫn do YouTube và cài đặt DVR của luồng quyết định.</p>}
    <p className="fc-muted">Báo cáo giữ tối đa 240 sự kiện trong bộ nhớ của tab, gồm thời gian tải API/player, buffering và trạng thái phát. Không ghi vào Neon, không xuất cookie, token hay URL media có chữ ký. Để lấy lịch sử lỗi của phòng, dùng nút Sao chép chẩn đoán tại player trong phòng.</p>
  </main>;
}

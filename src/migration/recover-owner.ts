import { readCachedFirebaseSession } from './cached-session';

const button = document.querySelector<HTMLButtonElement>('#recover')!;
const status = document.querySelector<HTMLElement>('#status')!;
const rooms = document.querySelector<HTMLElement>('#rooms')!;
const diagnostics = document.querySelector<HTMLElement>('#diagnostics')!;
const endpoint = 'https://syncbox-neon-pilot.huynguyenquoc-work.workers.dev';

button.addEventListener('click', async () => {
  button.disabled = true;
  fileButton.disabled = true;
  rooms.replaceChildren();
  status.textContent = 'Đang xác minh phiên hiện tại…';
  try {
    const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
    if (!apiKey) throw new Error('Thiếu cấu hình Firebase của trang recovery.');
    const scan = await readCachedFirebaseSession(apiKey);
    diagnostics.textContent = `Recovery v2 · ${location.origin} · ${Object.entries(scan.stores).map(([name, state]) => `${name}: ${state}`).join(' · ')}`;
    if (!scan.session) throw new Error('Chưa đọc được phiên đã lưu. Giữ tab phòng Owner đang mở, không đăng xuất hoặc xóa dữ liệu; gửi mình dòng chẩn đoán bên dưới để kiểm tra tiếp.');
    const expectedUID = scan.session.uid;
    const response = await fetch(`${endpoint}/api/identity/firebase`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: scan.session.idToken, refreshToken: scan.session.refreshToken, expectedUid: expectedUID }),
    });
    const result = await response.json() as { uid?: string; token?: string; ownedRooms?: Array<{ roomId: string; name: string }>; error?: string };
    if (!response.ok) throw new Error(result.error || 'Không xác minh được phiên.');
    if (result.uid !== expectedUID || !result.token || !/^[a-f0-9]{64}$/.test(result.token)) throw new Error('Phiên trả về không khớp tài khoản cũ.');
    localStorage.setItem('syncbox:neon:pilot-session', JSON.stringify({ uid: result.uid, token: result.token, endpoint }));
    status.textContent = `Đã xác minh và giữ danh tính cũ cho bản thử Neon. Tìm thấy ${result.ownedRooms?.length || 0} phòng bạn là Owner trong bản sao.`;
    for (const room of result.ownedRooms || []) { const item = document.createElement('li'); item.textContent = `${room.roomId} — ${room.name}`; rooms.append(item); }
  } catch (error) { status.textContent = error instanceof Error ? error.message : 'Không xác minh được phiên.'; }
  finally { button.disabled = false; fileButton.disabled = false; }
});

const fileButton = document.querySelector<HTMLButtonElement>('#recover-file')!;
const fileInput = document.querySelector<HTMLInputElement>('#recovery-file')!;
fileButton.addEventListener('click', async () => {
  if (fileButton.disabled) return;
  fileButton.disabled = true;
  button.disabled = true;
  try {
    const file = fileInput.files?.[0];
    if (!file || file.size > 16384) throw Error('Chọn đúng tệp khôi phục JSON được cấp cho bạn.');
    const grant = JSON.parse(await file.text()) as { type?: string; endpoint?: string; roomId?: string; token?: string };
    if (grant.type !== 'syncbox-owner-recovery-v1' || grant.endpoint !== endpoint || typeof grant.token !== 'string' || !/^[a-f0-9]{64}$/.test(grant.token)) throw Error('Tệp khôi phục không hợp lệ.');
    // Check browser storage before consuming the single-use grant.
    localStorage.setItem('syncbox:neon:storage-check', '1');
    localStorage.removeItem('syncbox:neon:storage-check');
    status.textContent = 'Đang khôi phục danh tính Owner trên bản thử Neon…';
    const response = await fetch(`${endpoint}/api/identity/recovery`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: grant.token }) });
    const result = await response.json() as { uid?: string; token?: string; error?: string };
    if (!response.ok) throw Error(result.error || 'Khôi phục thất bại.');
    if (!result.uid || !result.token || !/^[a-f0-9]{64}$/.test(result.token)) throw Error('Phản hồi phiên không hợp lệ.');
    localStorage.setItem('syncbox:neon:pilot-session', JSON.stringify({ uid: result.uid, token: result.token, endpoint }));
    status.textContent = `Đã khôi phục danh tính Owner của phòng ${grant.roomId} trên bản thử Neon. Firebase không bị thay đổi.`;
    diagnostics.textContent = 'Phiên Neon đã lưu trên trình duyệt này. Không gửi tệp khôi phục hoặc dữ liệu phiên vào chat.';
    fileInput.value = '';
    rooms.replaceChildren();
  } catch (error) { status.textContent = error instanceof Error ? error.message : 'Không khôi phục được phiên.'; }
  finally { fileButton.disabled = false; button.disabled = false; }
});

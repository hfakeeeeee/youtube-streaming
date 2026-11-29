import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

const button = document.querySelector<HTMLButtonElement>('#recover')!;
const status = document.querySelector<HTMLElement>('#status')!;
const rooms = document.querySelector<HTMLElement>('#rooms')!;
const endpoint = 'https://syncbox-neon-pilot.huynguyenquoc-work.workers.dev';

button.addEventListener('click', async () => {
  button.disabled = true;
  rooms.replaceChildren();
  status.textContent = 'Đang xác minh phiên hiện tại…';
  try {
    const app = initializeApp({ apiKey: import.meta.env.VITE_FIREBASE_API_KEY, authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN, projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID, appId: import.meta.env.VITE_FIREBASE_APP_ID });
    const auth = getAuth(app);
    await auth.authStateReady();
    // Never sign in anonymously here: that could silently manufacture a new
    // identity instead of recovering the existing room owner.
    if (!auth.currentUser) throw new Error('Không tìm thấy phiên cũ. Hãy dùng đúng trình duyệt/hồ sơ đang giữ quyền Owner, trên domain GitHub Pages của Syncbox.');
    const expectedUID = auth.currentUser.uid;
    const response = await fetch(`${endpoint}/api/identity/firebase`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: await auth.currentUser.getIdToken(true) }),
    });
    const result = await response.json() as { uid?: string; token?: string; ownedRooms?: Array<{ roomId: string; name: string }>; error?: string };
    if (!response.ok) throw new Error(result.error || 'Không xác minh được phiên.');
    if (result.uid !== expectedUID || !result.token || !/^[a-f0-9]{64}$/.test(result.token)) throw new Error('Phiên trả về không khớp tài khoản cũ.');
    localStorage.setItem('syncbox:neon:pilot-session', JSON.stringify({ uid: result.uid, token: result.token, endpoint }));
    status.textContent = `Đã xác minh và giữ danh tính cũ cho bản thử Neon. Tìm thấy ${result.ownedRooms?.length || 0} phòng bạn là Owner trong bản sao.`;
    for (const room of result.ownedRooms || []) { const item = document.createElement('li'); item.textContent = `${room.roomId} — ${room.name}`; rooms.append(item); }
  } catch (error) { status.textContent = error instanceof Error ? error.message : 'Không xác minh được phiên.'; }
  finally { button.disabled = false; }
});

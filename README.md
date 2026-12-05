# Syncbox

Phòng nghe YouTube cộng tác theo thời gian thực, kết hợp room/queue đồng bộ với trải nghiệm xem tối giản và SponsorBlock.

## Tính năng MVP

- Tạo và tham gia phòng bằng mã 6 ký tự, không cần tài khoản.
- Owner, Co-host, DJ và Listener với quyền riêng biệt; Co-host vận hành phòng, DJ quản lý queue, play/pause và chuyển bài.
- Dán video, Shorts, playlist hoặc link `youtu.be` để thêm vào queue.
- Chỉ tìm kiếm YouTube sau khi người dùng nhấn Enter.
- Đồng bộ play, pause, seek và skip bằng thời gian Firebase server; âm lượng được lưu riêng trên từng thiết bị.
- Chat, presence và quản lý vai trò trong phòng. Chỉ Owner hiện tại có thể chủ động chuyển quyền Owner; mất kết nối không làm đổi Owner. Co-host/DJ vẫn điều phối phát nhạc khi Owner offline.
- Voice chat dạng Discord qua Cloudflare Realtime SFU: mute, deafen, trạng thái đang nói, tự dọn presence khi rời phòng.
- Browser notification opt-in cho chat mới, quyền DJ/Co-host và force-mute; hỗ trợ tab nền qua Service Worker.
- Kick, ban, unban và rate limit cho chat/thêm bài; Owner và Co-host được bảo vệ theo cấp quyền.
- Danh sách phòng công khai trên trang chủ, đồng bộ qua một Firebase index riêng.
- Ba chế độ loop, queue kéo thả, bình chọn, chống bài trùng bằng transaction, lịch sử 50 bài, tổng thời lượng và xóa toàn bộ queue.
- Dashboard trạng thái Firebase/player/voice với playback diagnostics ẩn danh trong 24 giờ gần nhất.
- Player fallback từ privacy embed sang standard embed; chỉ tự bỏ qua lỗi video chắc chắn và giữ bài lỗi trong queue để Host thử lại.
- PWA cài được trên thiết bị, cache app shell để mở lại khi mạng chập chờn và hỗ trợ safe-area trên mobile.
- Activity log hiển thị 100 thay đổi gần nhất: thêm/xóa/chuyển bài, cài đặt, phân quyền và moderation.
- Firebase App Check (reCAPTCHA Enterprise), Database Rules và Worker rate limit bảo vệ các endpoint dễ bị spam.
- Room settings cho quyền thêm bài, chat, public/private và các nhóm SponsorBlock.
- Phòng hết hạn sau 7 ngày Host không hoạt động và được dọn khi có request truy cập tiếp theo.
- SponsorBlock là thiết lập chung của room để mọi thiết bị cùng bỏ qua một đoạn.
- Giao diện responsive và hash routing tương thích GitHub Pages.

## Kiến trúc

- Frontend: React 19, TypeScript, Vite.
- Hosting: GitHub Pages.
- Realtime/Auth: Firebase Anonymous Auth + Realtime Database.
- API proxy: Cloudflare Worker.
- Voice media: Cloudflare Realtime SFU; Firebase chỉ lưu presence, không vận chuyển âm thanh.
- Player: YouTube IFrame API với `youtube-nocookie.com`.
- Sponsor data: SponsorBlock API.

## 1. Tạo và cấu hình Firebase

### 1.1. Tạo project và đăng ký Web app

1. Mở [Firebase Console](https://console.firebase.google.com/) và chọn **Create a project**.
2. Google Analytics không bắt buộc cho Syncbox; có thể tắt.
3. Trong trang **Project overview**, bấm biểu tượng Web `</>`.
4. Đặt nickname, ví dụ `syncbox-web`, rồi bấm **Register app**.
5. Firebase hiển thị object `firebaseConfig`. Giữ trang này để lấy các giá trị:

```js
const firebaseConfig = {
  apiKey: "...",
  authDomain: "...",
  projectId: "...",
  appId: "..."
};
```

Nếu đã đóng màn hình này: bấm biểu tượng bánh răng cạnh **Project Overview** > **Project settings** > tab **General** > kéo xuống **Your apps** > chọn Web app > **SDK setup and configuration** > **Config**.

### 1.2. Bật Anonymous Authentication

1. Firebase Console > **Build** > **Authentication**.
2. Bấm **Get started** nếu đây là lần đầu.
3. Tab **Sign-in method** > chọn **Anonymous** > bật **Enable** > **Save**.
4. Authentication > **Settings** > **Authorized domains**:
   - Thêm `localhost` để chạy local nếu chưa có.
   - Thêm `YOUR_GITHUB_USERNAME.github.io` để chạy trên GitHub Pages.

Chỉ nhập hostname, không nhập `https://` và không nhập tên repository.

### 1.3. Tạo Realtime Database và lấy `VITE_FIREBASE_DATABASE_URL`

1. Firebase Console > **Build** > **Realtime Database**.
2. Bấm **Create Database**.
3. Chọn location gần người dùng của bạn.
4. Chọn **Locked mode**; rules của dự án sẽ được deploy ở bước sau.
5. Sau khi tạo xong, ở đầu tab **Data** sẽ có URL database, ví dụ:

```text
https://syncbox-demo-default-rtdb.asia-southeast1.firebasedatabase.app
```

Hoặc database tại `us-central1` có thể có dạng:

```text
https://syncbox-demo-default-rtdb.firebaseio.com
```

Sao chép nguyên URL, gồm cả `https://`. Đây chính là `VITE_FIREBASE_DATABASE_URL`.

### 1.4. Tạo `.env.local`

Từ thư mục gốc của dự án, chạy PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Điền `.env.local` như sau:

```dotenv
VITE_FIREBASE_API_KEY=giá_trị_apiKey
VITE_FIREBASE_AUTH_DOMAIN=giá_trị_authDomain
VITE_FIREBASE_DATABASE_URL=https://ten-database.region.firebasedatabase.app
VITE_FIREBASE_PROJECT_ID=giá_trị_projectId
VITE_FIREBASE_APP_ID=giá_trị_appId
VITE_FIREBASE_APPCHECK_SITE_KEY=site_key_recaptcha_enterprise
VITE_API_BASE_URL=http://localhost:8787
```

Không thêm dấu nháy. `.env.local` đã nằm trong `.gitignore`.

### 1.5. Deploy Firebase Security Rules

Chạy tại thư mục gốc:

```powershell
npm install -g firebase-tools
firebase login
Copy-Item .firebaserc.example .firebaserc
firebase use --add
```

Khi `firebase use --add` hỏi, chọn Firebase project vừa tạo và đặt alias là `default`. Sau đó:

```powershell
firebase deploy --only database
```

Lệnh này deploy file `database.rules.json`. Không để database public bằng Test Mode.

## 2. Tạo YouTube API key

1. Mở [Google Cloud Console](https://console.cloud.google.com/).
2. Chọn đúng Google Cloud project được Firebase tạo, hoặc tạo một project riêng.
3. **APIs & Services** > **Library**.
4. Tìm **YouTube Data API v3** > **Enable**.
5. **APIs & Services** > **Credentials** > **Create credentials** > **API key**.
6. Mở API key vừa tạo > **API restrictions** > **Restrict key** > chỉ chọn **YouTube Data API v3** > **Save**.

Không đặt key này trong biến `VITE_...`; key chỉ được lưu trong Cloudflare Worker.

## 3. Cấu hình và deploy Cloudflare Worker

1. Tạo tài khoản Cloudflare nếu chưa có.
2. Mở `worker/wrangler.jsonc` và sửa:

```json
"ALLOWED_ORIGINS": "http://localhost:5173,https://YOUR_GITHUB_USERNAME.github.io"
```

3. Chạy:

```powershell
cd worker
npm install
npx wrangler login
npx wrangler secret put YOUTUBE_API_KEY
npx wrangler kv namespace create SEARCH_QUOTA
```

Khi được hỏi secret, dán YouTube API key. Lệnh tạo KV sẽ in ra một `id`. Thêm binding sau vào `worker/wrangler.jsonc` (thay ID bằng giá trị vừa nhận):

```jsonc
"kv_namespaces": [
  { "binding": "SEARCH_QUOTA", "id": "YOUR_KV_NAMESPACE_ID" }
]
```

KV này lưu bộ đếm tìm kiếm theo ngày để giao diện hiển thị quota ước tính. Sau đó deploy:

```powershell
npm run deploy
```

Cloudflare sẽ trả về URL dạng:

```text
https://syncbox-api.YOUR_SUBDOMAIN.workers.dev
```

Kiểm tra:

```text
https://syncbox-api.YOUR_SUBDOMAIN.workers.dev/api/health
```

Kết quả đúng là `{"ok":true}`. Quay lại thư mục gốc và thay `VITE_API_BASE_URL` trong `.env.local` bằng URL Worker này.

Worker cung cấp:

- `GET /api/search?q=...`
- `GET /api/quota`
- `GET /api/videos/:videoId`
- `GET /api/playlists/:playlistId`
- `GET /api/sponsor/:videoId?categories=sponsor,intro`
- `POST /api/voice/*` (yêu cầu Firebase ID token và capability của phiên)

### Bật voice chat

Voice chat cần một Cloudflare Realtime SFU App. App ID và App Secret chỉ được lưu trong Worker, tuyệt đối không đặt trong biến `VITE_...`:

1. Trong Cloudflare Dashboard, mở **Realtime** > **SFU** và tạo một app.
2. Sao chép **App ID** và **App Secret**.
3. Tại thư mục `worker`, nhập ba secret:

```powershell
npx wrangler secret put CLOUDFLARE_REALTIME_APP_ID
npx wrangler secret put CLOUDFLARE_REALTIME_APP_SECRET
npx wrangler secret put FIREBASE_DATABASE_URL
npm run deploy
```

`FIREBASE_DATABASE_URL` là đúng URL đã dùng cho `VITE_FIREBASE_DATABASE_URL`. Worker dùng Firebase ID token của trình duyệt để xác nhận người gọi đang ở trong room trước khi cấp phiên SFU; Worker không bao giờ gửi App Secret xuống frontend.

Mở endpoint health sau khi deploy:

```text
https://syncbox-api.YOUR_SUBDOMAIN.workers.dev/api/health
```

Kết quả có `"voice":true` nghĩa là đủ ba secret voice. Trường `"appCheck":true` chỉ xuất hiện sau khi Worker có `FIREBASE_APP_ID` hợp lệ. Nếu `voice` là `false`, các tính năng nghe nhạc vẫn chạy nhưng nút tham gia voice sẽ báo chưa cấu hình.

Sau khi sửa `database.rules.json`, nhớ deploy Rules mới:

```powershell
firebase deploy --only database
```

Cloudflare Realtime có 1.000 GB egress miễn phí mỗi tháng theo gói hiện tại. Usage và giới hạn nên được theo dõi trực tiếp trong Cloudflare Dashboard vì chính sách có thể thay đổi.

### Dọn phòng hết hạn tự động

Worker chạy mỗi ngày lúc `03:00 UTC` và xóa đồng thời dữ liệu phòng, danh sách phòng công khai và chỉ mục hết hạn. Để bật tác vụ này:

1. Mở **Firebase Console** > **Project settings** > **Service accounts**.
2. Chọn **Generate new private key** và tải file JSON. Không commit hoặc đưa file này lên GitHub.
3. Trong thư mục `worker`, thêm ba secret từ file JSON:

```powershell
npx wrangler secret put FIREBASE_DATABASE_URL
npx wrangler secret put FIREBASE_CLIENT_EMAIL
npx wrangler secret put FIREBASE_PRIVATE_KEY
```

Giá trị tương ứng là URL Realtime Database (ví dụ `https://PROJECT-default-rtdb.asia-southeast1.firebasedatabase.app`), trường `client_email`, và trường `private_key`. Khi nhập private key, có thể dán nguyên giá trị nhiều dòng bao gồm cả `BEGIN PRIVATE KEY` và `END PRIVATE KEY`.

4. Deploy lại Worker để tạo Cron Trigger:

```powershell
npm run deploy
```

Nếu chưa cấu hình đủ ba secret, các API nghe nhạc/search vẫn hoạt động; Worker chỉ bỏ qua lượt dọn phòng theo lịch.

## 4. Chạy local

Mở terminal tại thư mục gốc:

```powershell
npm install
npm run dev
```

Mở `http://localhost:5173`. Để search và SponsorBlock hoạt động local, `VITE_API_BASE_URL` phải trỏ tới Worker đã deploy, hoặc chạy `npm run dev` trong thư mục `worker` và dùng `http://localhost:8787`.

## 5. Deploy GitHub Pages

### 5.1. Thêm GitHub Actions secrets

Trong GitHub repository:

1. **Settings** > **Secrets and variables** > **Actions**.
2. Chọn **New repository secret**.
3. Tạo đúng 7 secret sau, dùng giá trị từ `.env.local`:

```text
VITE_FIREBASE_API_KEY
VITE_FIREBASE_AUTH_DOMAIN
VITE_FIREBASE_DATABASE_URL
VITE_FIREBASE_PROJECT_ID
VITE_FIREBASE_APP_ID
VITE_FIREBASE_APPCHECK_SITE_KEY
VITE_API_BASE_URL
```

`VITE_API_BASE_URL` phải là URL Worker đã deploy, không phải `localhost`.

### 5.2. Bật Firebase App Check

Syncbox dùng reCAPTCHA Enterprise dạng score-based nên người dùng không phải giải CAPTCHA. Hãy bật theo thứ tự dưới đây để không vô tình chặn website hoặc voice chat:

1. Google Cloud Console > **Security** > **reCAPTCHA Enterprise** > tạo key loại **Website**, không bật checkbox challenge. Thêm domain GitHub Pages của bạn.
2. Firebase Console > **App Check** > chọn Web app > đăng ký **reCAPTCHA Enterprise** bằng site key vừa tạo.
3. Điền site key công khai vào `VITE_FIREBASE_APPCHECK_SITE_KEY` trong `.env.local` và GitHub Actions secret cùng tên, sau đó deploy frontend.
4. Lấy **Project number** tại Firebase **Project settings > General**. Trong thư mục `worker`, thêm cấu hình bảo vệ custom API:

```powershell
npx wrangler secret put FIREBASE_APP_ID
npm run deploy
```

`FIREBASE_APP_ID` ở Worker dùng cùng giá trị với `VITE_FIREBASE_APP_ID`. Worker tự lấy Project Number từ App ID này, sau đó bắt buộc và xác minh chữ ký App Check cho mọi API trừ `/api/health`; nếu chưa cấu hình, Worker vẫn chạy ở chế độ tương thích để bạn rollout an toàn.

5. Kiểm tra Firebase App Check metrics. Khi request hợp lệ đã xuất hiện ổn định, mới bấm **Enforce** cho **Realtime Database**.

Để chạy local sau khi bật enforcement, đặt `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN=true`, mở DevTools để lấy debug token rồi đăng ký token đó tại Firebase Console > App Check > menu Web app > **Manage debug tokens**. Không commit debug token và không thêm biến debug này vào GitHub Pages production.

**Nếu thường xuyên thấy “App Check không hợp lệ”:**

- Local: `DEBUG_TOKEN=true` chỉ sinh debug token, không tự đăng ký token với Firebase. Mỗi hồ sơ trình duyệt hoặc phiên thử nghiệm có thể dùng token khác. Khi `exchangeDebugToken` trả 403, kiểm tra token của đúng trình duyệt tại **Manage debug tokens** của đúng Web app. Không chia sẻ token trong ảnh chụp hoặc commit.
- Production: kiểm tra domain thực tế trong cấu hình reCAPTCHA Enterprise, provider đăng ký tại App Check, site key khi build frontend và App ID frontend/Worker phải khớp. Thay biến `VITE_*` cần build/deploy lại; debug provider chỉ dùng ở local.
- Code không còn nuốt lỗi cấp token và gửi request thiếu token. Nếu Worker trả 401 với thông báo App Check, frontend làm mới token và thử đúng một lần. Lỗi quyền truy cập khác hoặc lỗi mạng không tự gửi lại POST.
- Làm mới token không sửa được site key, domain, debug token chưa đăng ký hoặc App ID sai. Cần sửa cấu hình gốc; không tắt enforcement để che lỗi.

Tham khảo: [App Check với reCAPTCHA Enterprise](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider), [debug provider](https://firebase.google.com/docs/app-check/web/debug-provider), [xác minh custom backend](https://firebase.google.com/docs/app-check/custom-resource-backend).

Rate limit hiện tại gồm 12 lượt search/phút, 60 request metadata/phút và 120 request voice/phút trên mỗi dấu vân tay mạng; Realtime Database giới hạn chat 1 tin/1,5 giây và listener thêm queue 1 lượt/1,5 giây. Giao diện giữ queue ở tối đa 100 bài. Đây là lớp giảm spam, không thay thế quota chính thức của YouTube/Firebase/Cloudflare.

### 5.3. Bật GitHub Pages

1. Repository **Settings** > **Pages**.
2. Trong **Build and deployment**, tại **Source**, chọn **GitHub Actions**.
3. Push source code lên GitHub. Push sẽ không tự động deploy.
4. Mở tab **Actions** > chọn workflow **Deploy GitHub Pages** > **Run workflow** > chọn nhánh cần deploy > **Run workflow**.
5. Chờ cả `build` lẫn `deploy` chuyển màu xanh.
5. Website sẽ có dạng `https://YOUR_GITHUB_USERNAME.github.io/REPOSITORY_NAME/`.

Workflow đã nằm tại `.github/workflows/deploy-pages.yml`. Vite tự đặt base path theo tên repository. App dùng URL `/#/room/ABC123`, nên refresh room không bị GitHub Pages trả về 404.

## 6. Kiểm tra dự án

```powershell
npm test
npm run lint
npm run build
cd worker
npm run typecheck
```

## Lỗi setup thường gặp

- **Firebase chưa được cấu hình:** có ít nhất một biến `VITE_FIREBASE_...` đang trống; restart `npm run dev` sau khi sửa `.env.local`.
- **auth/unauthorized-domain:** thêm `localhost` hoặc `YOUR_GITHUB_USERNAME.github.io` vào Firebase Authentication > Settings > Authorized domains.
- **PERMISSION_DENIED:** Anonymous Auth chưa bật hoặc chưa chạy `firebase deploy --only database`.
- **Search báo lỗi/CORS:** kiểm tra `VITE_API_BASE_URL` và `ALLOWED_ORIGINS`, rồi deploy Worker lại.
- **Search báo quota:** YouTube Search API đã hết quota trong ngày; dán link video vẫn tiếp tục hoạt động.
- **Video không phát:** video có thể giới hạn tuổi, theo vùng hoặc đã tắt embedding.

## Lưu ý

- YouTube IFrame có thể vẫn hiển thị quảng cáo do YouTube phân phối.
- SponsorBlock là dữ liệu cộng đồng và có thể không tồn tại cho mọi video.
- Firebase config phía frontend không phải server secret; quyền truy cập dữ liệu được bảo vệ bằng Authentication và Database Rules.

## Player trên mạng chậm hoặc có bộ lọc

Bản production dùng Neon; xem `neon/PRODUCTION_REPORT.md` và workflow thay vì
chỉ dựa vào hướng dẫn Firebase phía trên. Khi chạy local với Neon, dùng
`npm run dev:neon` cùng cấu hình public trong `.env.neon.local`.

- Player mặc định dùng nocookie. Giá trị mode cũ trong sessionStorage được bỏ
  qua; lựa chọn tương thích chủ động mới có hiệu lực tối đa 30 phút trong phiên.
- Tải lại giữ nguyên chế độ. Player riêng tư không tự chuyển sang youtube.com
  vì buffering/timeout. Chế độ tương thích có nút quay lại riêng tư và có thể
  tự quay lại khi lỗi khởi tạo; đây không phải bảo đảm vượt bộ lọc mạng.
- Tự đồng bộ chỉ khi đang phát: chờ ổn định 3 giây, lệch hơn 2,5 giây liên tục
  2 giây, cách nhau ít nhất 8 giây giữa các lần sửa. Lệnh tua của người dùng và
  SponsorBlock vẫn áp dụng riêng. Không đổi tốc độ phát để sửa độ lệch.
- Recovery chờ 30 giây không tiến triển cả vị trí lẫn tỷ lệ nạp; tối đa hai
  lần tự thử lại mỗi chế độ, backoff 1,5/4 giây. Chỉ phát ổn định 30 giây mới
  reset ngân sách tự retry. Lỗi local không tự bỏ bài cho cả phòng.
- Coordinator xác nhận lúc bắt đầu bài. Neon Worker kiểm tra video/revision
  trong hàng đợi xử lý tuần tự của phòng; Firebase fallback dùng transaction.
  Khi phát hành, cần cập nhật Worker trước frontend để kích hoạt guard này.
  Không cần migration SQL, thay đổi schema hay di chuyển dữ liệu.

Chẩn đoán:

- Giữ `#/diagnostics/firebase` để đo endpoint Firebase trên mạng đang dùng.
- `#/diagnostics/youtube` chỉ tải player sau khi bấm **Tải player thử**; bấm
  **Phát thử** để kiểm tra media, rồi tải báo cáo JSON. Trang không join phòng,
  tạo danh tính hay ghi Neon. HTTP status/body của iframe không thể đọc từ
  parent; timeout không được tự gán là chặn Music.
- Trong phòng, mở trạng thái kết nối để **Sao chép chẩn đoán player** của đúng
  tab gặp lỗi. Báo cáo có thời gian API/player, buffering, drift/seek/reload và
  độ trễ request/WebSocket Neon. Bộ nhớ vòng tối đa 240 sự kiện, lấy mẫu vị trí
  mỗi 5 giây; không lưu cookie, token, nội dung chat hay signed media URLs.
- Báo cáo chỉ phản ánh tab và mạng đang đo. Phát được ở máy nhà không chứng
  minh máy công ty đã hết chặn; `ready` cũng chưa chứng minh media đã phát.

Kiểm thử local:

```powershell
npm test
npm run test:migration
npm run test:player
npm run lint
npm run typecheck --prefix worker
npm run build:neon
node scripts/verify-backend-build.mjs neon dist-neon
npm run build
node scripts/verify-backend-build.mjs firebase dist
```

`test:player` tự chạy Vite Neon trên localhost:5173 (cổng cần trống), mock toàn
bộ YouTube/HTTP/WebSocket của phòng, không ghi dữ liệu production. Windows dùng
Chrome tại đường dẫn mặc định; Linux/macOS cần `npx playwright install chromium`.
Test handler Durable Object dùng runtime/database giả, thực thi handler thật để
kiểm tra concurrent/stale startup và quyền truy cập.

Phép thử YouTube thật là tùy chọn: chạy `npm run dev:neon`, rồi ở terminal khác
chạy `node scripts/probe-youtube-player.mjs`. Script chỉ mở trang chẩn đoán,
phát video mẫu và lưu báo cáo/ảnh vào `.migration/`; không kiểm chứng chất lượng
âm thanh trên phần cứng hoặc kết nối của mạng công ty.

## Livestream và DVR

- Worker nhận diện video đang live, sắp phát và đã kết thúc bằng metadata YouTube;
  metadata live được cache 15 giây. Khi mở bài, frontend làm mới metadata để nhận
  diện cả những mục cũ trong hàng đợi; kiểm tra lại mỗi 30 giây khi live hoặc sắp phát.
- Live mặc định mở tại điểm trực tiếp do YouTube cung cấp, không dùng vị trí 0
  hoặc thời lượng lưu lúc thêm vào. Timeline tiếp tục tăng khi `getDuration()` của
  iframe đứng yên. Đây là ước lượng dựa trên vị trí phát sau lần tải live mới;
  không phải API xác định chính xác cửa sổ DVR của YouTube.
- Tua hoặc tạm dừng chuyển sang DVR; **Về trực tiếp** tải lại live không kèm
  timestamp cũ. YouTube quyết định độ trễ, phần được tua lại và nội dung đã phát
  của livestream/Premiere; app không mở được nội dung chưa được YouTube cho xem.
- Không tự chuyển bài vì chạm thời lượng snapshot hoặc một sự kiện ENDED local
  trong lúc metadata vẫn xác nhận live. Video thường vẫn dùng đồng bộ và thời
  lượng hữu hạn như trước.
- Khi phát hành cần cập nhật Worker phục vụ metadata (bao gồm media bridge của
  bản Neon), rồi frontend. Không cần migration SQL.

Trong `#/diagnostics/youtube`, bật **Kiểm tra livestream** để đo vị trí, thời lượng
YouTube báo và timeline ước lượng mà không tham gia phòng. Khi Vite đang chạy,
có thể đo link cụ thể bằng:

```powershell
node scripts/probe-youtube-player.mjs "https://www.youtube.com/watch?v=zdU2gp85pys" --live
```

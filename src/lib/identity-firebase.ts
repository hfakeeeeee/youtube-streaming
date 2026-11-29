import { initializeApp } from 'firebase/app';
import { getToken, initializeAppCheck, ReCaptchaEnterpriseProvider, type AppCheck } from 'firebase/app-check';
import { getAuth, onAuthStateChanged, signInAnonymously, type User } from 'firebase/auth';
import {getDatabase,type Database} from 'firebase/database';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const firebaseConfigured = Object.values(config).every(Boolean);
const app = firebaseConfigured ? initializeApp(config) : null;
const appCheckSiteKey = import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY?.trim();
if (app && appCheckSiteKey && import.meta.env.DEV && import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN) {
  (globalThis as typeof globalThis & { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
    import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN === 'true' ? true : import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN;
}
const appCheck: AppCheck | null = app && appCheckSiteKey
  ? initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey), isTokenAutoRefreshEnabled: true })
  : null;
const auth = app ? getAuth(app) : null;
export const database: Database | null = app ? getDatabase(app) : null;

function requireFirebase(): { db: Database; auth: NonNullable<typeof auth> } {
  if (!database || !auth) throw new Error('Firebase chưa được cấu hình. Hãy kiểm tra file .env.local.');
  return { db: database, auth };
}

export async function ensureUser(): Promise<User> {
  const { auth: firebaseAuth } = requireFirebase();
  if (firebaseAuth.currentUser) return firebaseAuth.currentUser;
  return new Promise<User>((resolve, reject) => {
    let settled = false;
    const unsubscribe = onAuthStateChanged(firebaseAuth, async (user) => {
      if (settled) return;
      if (user) {
        settled = true;
        unsubscribe();
        resolve(user);
        return;
      }
      try {
        const credential = await signInAnonymously(firebaseAuth);
        settled = true;
        unsubscribe();
        resolve(credential.user);
      } catch (error) {
        settled = true;
        unsubscribe();
        reject(error);
      }
    });
  });
}

export async function getFirebaseIdToken(): Promise<string> {
  return (await ensureUser()).getIdToken();
}

export async function getFirebaseAppCheckToken(forceRefresh = false): Promise<string> {
  if (!appCheck) return '';
  try {
    return (await getToken(appCheck, forceRefresh)).token;
  } catch (cause) {
    const message = import.meta.env.DEV && import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN
      ? 'Không cấp được App Check token cho môi trường local. Hãy đăng ký debug token của trình duyệt này tại Firebase Console → App Check → Manage debug tokens, rồi tải lại trang.'
      : 'Không xác minh được ứng dụng qua App Check. Kiểm tra kết nối hoặc tiện ích chặn reCAPTCHA; nếu lỗi tiếp diễn, cần kiểm tra cấu hình App Check của website.';
    throw new Error(message, { cause });
  }
}


import { ensureNeonSession } from './neon-session';
import { getDatabase } from './neon-database';
export const firebaseConfigured = Boolean(import.meta.env.VITE_API_BASE_URL);
export const database = getDatabase();
export async function ensureUser() {
  const session = await ensureNeonSession();
  return { uid: session.uid, getIdToken: async () => session.token };
}
export async function getFirebaseIdToken() {
  return (await ensureNeonSession()).token;
}
export async function getFirebaseAppCheckToken() {
  return '';
}

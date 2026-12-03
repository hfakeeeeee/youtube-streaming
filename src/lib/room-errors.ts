export function roomFailure(error: Error): 'access' | 'session' | 'temporary' {
  const code = (error as Error & {code?: string}).code?.toLowerCase().replace(/-/g,'_');
  if (code === 'permission_denied' || code === 'database/permission_denied' || error.message === 'Permission denied') return 'access';
  if (code === 'session_expired') return 'session';
  return 'temporary';
}

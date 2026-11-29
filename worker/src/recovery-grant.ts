// One atomic statement consumes an administrator-issued grant and creates the
// session. Replays, expiry and a changed imported owner cannot issue a session.
export const redeemGrantSQL = `
WITH consumed AS (
  UPDATE syncbox_private.recovery_grants g SET used_at=now()
  WHERE g.token_hash=$1 AND g.used_at IS NULL AND g.expires_at>now()
    AND EXISTS (SELECT 1 FROM syncbox_private.documents d
      WHERE d.path='rooms/'||g.room_id||'/meta' AND d.data->>'hostUid'=g.uid)
  RETURNING g.uid
)
INSERT INTO syncbox_private.sessions(token_hash,uid,source,expires_at)
SELECT $2,uid,'admin_recovery',now()+interval '30 days' FROM consumed
RETURNING uid`;

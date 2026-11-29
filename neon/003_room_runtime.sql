CREATE TABLE syncbox_private.room_versions (
  room_id text PRIMARY KEY,
  revision bigint NOT NULL DEFAULT 0
);
ALTER TABLE syncbox_private.room_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON syncbox_private.room_versions FROM PUBLIC;
CREATE INDEX documents_path_prefix ON syncbox_private.documents(path text_pattern_ops);
ALTER TABLE syncbox_private.documents ADD COLUMN event_time bigint GENERATED ALWAYS AS
  (CASE split_part(path,'/',3)
    WHEN 'messages' THEN (data->>'sentAt')::bigint
    WHEN 'history' THEN (data->>'playedAt')::bigint
    WHEN 'activity' THEN (data->>'createdAt')::bigint
    WHEN 'diagnostics' THEN (data->>'createdAt')::bigint END) STORED;
CREATE INDEX documents_recent_log ON syncbox_private.documents
  (split_part(path,'/',2),split_part(path,'/',3),event_time DESC,path DESC)
  WHERE split_part(path,'/',1)='rooms' AND split_part(path,'/',3) IN ('messages','history','activity','diagnostics');
CREATE FUNCTION syncbox_private.apply_room_documents(
  target_room text, expected_revision bigint, replacements jsonb, deletions jsonb
) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE current_revision bigint;
BEGIN
  IF target_room !~ '^[A-Z2-9]{6}$' OR jsonb_array_length(replacements)>500
    OR jsonb_array_length(deletions)>500 THEN RAISE EXCEPTION 'Invalid room operation'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(replacements) r
    WHERE NOT (starts_with(r->>'path','rooms/'||target_room||'/')
      OR r->>'path' IN ('publicRooms/'||target_room,'roomExpirations/'||target_room)))
    OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(deletions) p
    WHERE NOT (p='rooms/'||target_room OR starts_with(p,'rooms/'||target_room||'/')
      OR p IN ('publicRooms/'||target_room,'roomExpirations/'||target_room)))
    THEN RAISE EXCEPTION 'Cross-room operation'; END IF;
  INSERT INTO syncbox_private.room_versions(room_id) VALUES(target_room) ON CONFLICT DO NOTHING;
  SELECT revision INTO current_revision FROM syncbox_private.room_versions WHERE room_id=target_room FOR UPDATE;
  IF current_revision<>expected_revision THEN RETURN false; END IF;
  DELETE FROM syncbox_private.documents d USING jsonb_array_elements_text(deletions) p
    WHERE d.path=p OR starts_with(d.path,p||'/');
  INSERT INTO syncbox_private.documents(path,data)
    SELECT r.path,r.data FROM jsonb_to_recordset(replacements) r(path text,data jsonb)
    ON CONFLICT(path) DO UPDATE SET data=excluded.data,version=syncbox_private.documents.version+1,updated_at=now();
  UPDATE syncbox_private.room_versions SET revision=revision+1 WHERE room_id=target_room;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION syncbox_private.apply_room_documents(text,bigint,jsonb,jsonb) FROM PUBLIC;

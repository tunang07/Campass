-- =============================================================================
-- CamPass v6.0 — Migration 0018: 60-Day Chat Media & 30-Day Closed Listing Media GC
-- Chuyển media_assets quá hạn sang PENDING_DELETE + đẩy MEDIA_STORAGE_PURGE vào Outbox
-- để giữ tổng dung lượng S3 luôn nằm gọn trong 30 GB Free Tier (20GB OCI + 10GB R2)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.campass_stage_expired_media_gc(
  p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_chat_staged INT := 0;
  v_listing_staged INT := 0;
  v_rec RECORD;
BEGIN
  -- 1. Ảnh đính kèm trong Chat (CHAT_MESSAGE) cũ hơn 60 ngày -> PENDING_DELETE + Outbox purge
  FOR v_rec IN
    SELECT ma.id, ma.storage_key
    FROM public.media_assets ma
    WHERE ma.status = 'ATTACHED'
      AND ma.attached_entity_type = 'CHAT_MESSAGE'
      AND ma.created_at < (p_now - interval '60 days')
    ORDER BY ma.created_at ASC
    LIMIT 200
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.media_assets
    SET status = 'PENDING_DELETE',
        deleted_at = p_now
    WHERE id = v_rec.id;

    INSERT INTO public.outbox_events (
      topic,
      aggregate_id,
      idempotency_key,
      payload,
      status,
      next_retry_at,
      created_at
    )
    VALUES (
      'MEDIA_STORAGE_PURGE',
      v_rec.id::text,
      'media-gc-chat60d:' || v_rec.id::text,
      jsonb_build_object('assetId', v_rec.id::text, 'storageKey', v_rec.storage_key),
      'PENDING',
      p_now,
      p_now
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    v_chat_staged := v_chat_staged + 1;
  END LOOP;

  -- 2. Ảnh tin đăng đã PASSED hoặc REMOVED quá 30 ngày -> PENDING_DELETE + Outbox purge
  FOR v_rec IN
    SELECT ma.id, ma.storage_key
    FROM public.media_assets ma
    INNER JOIN public.listings l
      ON ma.attached_entity_type = 'LISTING'
     AND ma.attached_entity_id = l.id
    WHERE ma.status = 'ATTACHED'
      AND l.status IN ('PASSED', 'REMOVED')
      AND l.updated_at < (p_now - interval '30 days')
    ORDER BY ma.created_at ASC
    LIMIT 200
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.media_assets
    SET status = 'PENDING_DELETE',
        deleted_at = p_now
    WHERE id = v_rec.id;

    INSERT INTO public.outbox_events (
      topic,
      aggregate_id,
      idempotency_key,
      payload,
      status,
      next_retry_at,
      created_at
    )
    VALUES (
      'MEDIA_STORAGE_PURGE',
      v_rec.id::text,
      'media-gc-listing30d:' || v_rec.id::text,
      jsonb_build_object('assetId', v_rec.id::text, 'storageKey', v_rec.storage_key),
      'PENDING',
      p_now,
      p_now
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    v_listing_staged := v_listing_staged + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'staged_expired_chat_media', v_chat_staged,
    'staged_closed_listing_media', v_listing_staged
  );
END;
$$;

REVOKE ALL ON FUNCTION public.campass_stage_expired_media_gc(timestamptz) FROM PUBLIC, anon, authenticated;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'campass_runtime') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.campass_stage_expired_media_gc(timestamptz) TO campass_runtime';
  END IF;
END $$;

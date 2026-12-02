CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_conversation_logs_api_key_created_id
    ON conversation_logs (api_key_id, created_at DESC, id DESC);

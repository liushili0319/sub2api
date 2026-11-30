ALTER TABLE conversation_log_config
    DROP CONSTRAINT IF EXISTS conversation_log_config_max_body_bytes_check,
    ADD CONSTRAINT conversation_log_config_max_body_bytes_check
        CHECK (max_body_bytes BETWEEN 16384 AND 8388608);

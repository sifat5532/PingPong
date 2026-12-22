CREATE TABLE media_blobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id INTEGER NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    uploader_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    size_bytes BIGINT,
    mime_type VARCHAR(127),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '30 days',
    CONSTRAINT media_blobs_size_check CHECK (size_bytes IS NULL OR size_bytes >= 0),
    CONSTRAINT media_blobs_mime_format CHECK (
        mime_type IS NULL
        OR mime_type ~ '^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*$'
    ),
    CONSTRAINT media_blobs_expiry_check CHECK (expires_at > created_at)
   
);

CREATE INDEX media_blobs_expires_at_idx ON media_blobs (expires_at);
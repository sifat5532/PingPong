-- =====================================================================
-- PingPong: PostgreSQL schema
-- (db_migration is created by migrate.js, not here)
-- =====================================================================

-- ---------------------------------------------------------------------
-- ACCOUNTS
-- ---------------------------------------------------------------------
CREATE TABLE users (
    id serial PRIMARY KEY,
    email VARCHAR(254) NOT NULL UNIQUE CONSTRAINT chk_user_email CHECK (
        email ~* '^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$'
    ),
    username VARCHAR(50) NOT NULL UNIQUE CONSTRAINT chk_user_username CHECK (username ~ '^[a-z][a-z0-9_]{0,49}$'),
    password_hash VARCHAR(255) NOT NULL,
    name VARCHAR(100) NOT NULL,
    bio VARCHAR(250),
    profile_pic_url VARCHAR(2048),
    last_seen_at TIMESTAMPTZ,
    settings JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- UNIQUE already creates indexes on username and email, so no extra indexes needed.

CREATE TABLE devices (
    id serial PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    device_name VARCHAR(100),
    platform VARCHAR(16) NOT NULL DEFAULT 'android',
    fcm_token VARCHAR(1024), -- NULL on logout   
    revoked_at TIMESTAMPTZ,
    public_key VARCHAR(64) NOT NULL, -- libsodium crypto_box public key (32 bytes: base64 = 44 chars, hex = 64)
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_active_at TIMESTAMPTZ NOT NULL DEFAULT now(), 
    CONSTRAINT devices_uq_fcm_token UNIQUE (fcm_token) ,
    CONSTRAINT devices_platform_check CHECK (platform IN ('android', 'ios', 'web')),
    CONSTRAINT devices_revoked_check CHECK (
        revoked_at IS NULL
        OR revoked_at >= created_at
    ),
    CONSTRAINT devices_fcm_token_not_blank CHECK (
        fcm_token IS NULL
        OR char_length(btrim(fcm_token)) > 0
    )
);

CREATE TABLE REFRESH_TOKENS (
    id serial PRIMARY KEY,
    device_id INTEGER NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL, -- SHA256 hex
    refresh_expires_at TIMESTAMPTZ NOT NULL,
    token_used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT refresh_tokens_expiry_check CHECK (refresh_expires_at > created_at),
    CONSTRAINT uq_refresh_tokens_device_token UNIQUE (device_id, token_hash)
);

-- ---------------------------------------------------------------------
-- CONVERSATIONS
-- ---------------------------------------------------------------------
CREATE TABLE conversations (
    id serial PRIMARY KEY,
    type VARCHAR(10) NOT NULL,
    direct_key VARCHAR(21), -- "<smallerUserId>:<largerUserId>", direct only
    name VARCHAR(100), -- group only
    picture_url VARCHAR(2048), -- group only
    created_by INTEGER REFERENCES users (id) ON DELETE SET NULL, -- group only
    settings JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seq BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT conversations_type_check CHECK (type IN ('direct', 'group')),
    CONSTRAINT conversations_direct_key_key UNIQUE (direct_key),
    -- direct: needs a key and has no group fields. group: needs a name and has no key.
    CONSTRAINT conversations_type_fields_check CHECK (
        (
            type = 'direct'
            AND direct_key IS NOT NULL
            AND name IS NULL
            AND picture_url IS NULL
            AND created_by IS NULL
        )
        OR (
            type = 'group'
            AND direct_key IS NULL
            AND name IS NOT NULL
            AND name = btrim(name)
            AND char_length(name) >= 1
        )
    ) ,
    CONSTRAINT conversations_direct_key_format_check CHECK (
    direct_key IS NULL
    OR (
        direct_key ~ '^[1-9][0-9]*:[1-9][0-9]*$'
        AND CASE
            WHEN direct_key ~ '^[1-9][0-9]*:[1-9][0-9]*$'
            THEN split_part(direct_key, ':', 1)::bigint
               < split_part(direct_key, ':', 2)::bigint
            ELSE false
        END
    )
)
);

CREATE TABLE conversation_members (
    conversation_id INTEGER NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role VARCHAR(10) NOT NULL DEFAULT 'member',
    muted_until TIMESTAMPTZ, -- server skips FCM push while muted
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    left_at TIMESTAMPTZ, -- rejoining = set back to NULL, the row is reused
    CONSTRAINT conversation_members_pkey PRIMARY KEY (conversation_id, user_id),
    CONSTRAINT conversation_members_role_check CHECK (role IN ('admin', 'member')),
    CONSTRAINT conversation_members_left_check CHECK (
        left_at IS NULL
        OR left_at >= joined_at
    )
);
CREATE INDEX conversation_members_user_id_idx ON conversation_members (user_id);

-- A direct conversation may only contain the two users named in its direct_key.
-- Together with the primary key this also caps it at 2 members.
CREATE FUNCTION enforce_direct_membership () RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    c_type varchar(10);
    c_key  text;
BEGIN
    SELECT type, direct_key INTO c_type, c_key
    FROM conversations WHERE id = NEW.conversation_id;

    IF c_type = 'direct'
       AND NEW.user_id::text NOT IN (split_part(c_key, ':', 1), split_part(c_key, ':', 2))
    THEN
        RAISE EXCEPTION 'user % is not a participant of direct conversation %',
            NEW.user_id, NEW.conversation_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER conversation_members_direct_guard
BEFORE INSERT OR UPDATE OF user_id, conversation_id ON conversation_members
FOR EACH ROW
EXECUTE FUNCTION enforce_direct_membership ();

-- A group that still has active members must always have at least one active admin.
-- Deferred to commit, so you can insert the group and its members in any order
-- inside one transaction.
CREATE FUNCTION enforce_group_has_admin () RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_conversation_id integer;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_conversation_id := OLD.conversation_id;
    ELSE
        v_conversation_id := NEW.conversation_id;
    END IF;

    IF EXISTS (SELECT 1 FROM conversations
               WHERE id = v_conversation_id AND type = 'group')
       AND EXISTS (SELECT 1 FROM conversation_members
                   WHERE conversation_id = v_conversation_id AND left_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM conversation_members
                       WHERE conversation_id = v_conversation_id
                         AND left_at IS NULL AND role = 'admin')
    THEN
        RAISE EXCEPTION 'group % must keep at least one active admin', v_conversation_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER conversation_members_group_admin_guard
AFTER INSERT OR UPDATE OR DELETE ON conversation_members
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
EXECUTE FUNCTION enforce_group_has_admin ();

-- ---------------------------------------------------------------------
-- RELAY QUEUE (temporary)
-- One row per (envelope, recipient device), including the sender's OTHER devices.
-- insert -> push via WS (or FCM) -> device ACK -> DELETE
-- ---------------------------------------------------------------------
CREATE TABLE pending_messages (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id UUID NOT NULL, -- unique per envelope
    conversation_id INTEGER NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    sender_device_id INTEGER NOT NULL,  
    recipient_device_id INTEGER NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
    ciphertext bytea NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    conversation_seq BIGINT NOT NULL CONSTRAINT pending_messages_conversation_seq_check CHECK (conversation_seq >= 0),
    -- the sender device must really belong to the sender
    CONSTRAINT pending_messages_sender_device_fk FOREIGN KEY (sender_device_id) REFERENCES devices (id) ON DELETE CASCADE,  
    CONSTRAINT pending_messages_ciphertext_size CHECK (octet_length(ciphertext) BETWEEN 1 AND 1048576), -- 1 MiB; media goes in media_blobs
    CONSTRAINT pending_messages_expiry_check CHECK (expires_at > created_at),
    CONSTRAINT pending_messages_event_recipient_key UNIQUE (sender_device_id, event_id, recipient_device_id)
);

CREATE INDEX pending_messages_recipient_idx ON pending_messages (recipient_device_id, id);
CREATE INDEX pending_messages_expires_at_idx ON pending_messages (expires_at);


CREATE TABLE blocks (
    blocker_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    blocked_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT blocks_pkey PRIMARY KEY (blocker_id, blocked_id),
    CONSTRAINT blocks_no_self_block CHECK (blocker_id <> blocked_id)
);

CREATE INDEX blocks_blocked_id_idx ON blocks (blocked_id);

-- Deliberately NOT indexed: conversation_id, sender_id, sender_device_id.
-- The table is small and short-lived and cascades from those parents are rare,
-- so the extra write cost on every insert is not worth it.
-- ---------------------------------------------------------------------
-- HISTORY TRANSFER (old device -> new device)
-- ---------------------------------------------------------------------
-- CREATE TABLE history_transfers (
--     id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
--     user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
--     new_device_id UUID NOT NULL,
--     old_device_id UUID, -- set when the old device accepts
--     old_ephemeral_pub VARCHAR(64), -- set when the old device accepts
--     status VARCHAR(16) NOT NULL DEFAULT 'waiting',
--     chunk_count INTEGER,
--     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
--     expires_at TIMESTAMPTZ NOT NULL,
--     -- both devices must belong to the same user as the transfer
--     CONSTRAINT history_transfers_new_device_fk FOREIGN KEY (new_device_id, user_id) REFERENCES devices (id, user_id) ON DELETE CASCADE,
--     CONSTRAINT history_transfers_old_device_fk FOREIGN KEY (old_device_id, user_id) REFERENCES devices (id, user_id) ON DELETE CASCADE,
--     CONSTRAINT history_transfers_status_check CHECK (
--         status IN (
--             'waiting',
--             'accepted',
--             'uploading',
--             'ready',
--             'done',
--             'expired',
--             'failed'
--         )
--     ),
--     CONSTRAINT history_transfers_distinct_devices CHECK (
--         old_device_id IS NULL
--         OR old_device_id <> new_device_id
--     ),
--     CONSTRAINT history_transfers_ephemeral_pub_format CHECK (
--         old_ephemeral_pub IS NULL
--         OR old_ephemeral_pub ~ '^[A-Za-z0-9+/_=-]{43,64}$'
--     ),
--     CONSTRAINT history_transfers_chunk_count_check CHECK (
--         chunk_count IS NULL
--         OR chunk_count >= 0
--     ),
--     CONSTRAINT history_transfers_expiry_check CHECK (expires_at > created_at),
--     -- once accepted, the old device and its ephemeral key must be known
--     CONSTRAINT history_transfers_accepted_check CHECK (
--         status IN ('waiting', 'expired', 'failed')
--         OR (
--             old_device_id IS NOT NULL
--             AND old_ephemeral_pub IS NOT NULL
--         )
--     ),
--     -- ready/done means the chunks were uploaded
--     CONSTRAINT history_transfers_ready_check CHECK (
--         status NOT IN ('ready', 'done')
--         OR coalesce(chunk_count, 0) > 0
--     )
-- );

-- CREATE UNIQUE INDEX history_transfers_one_active_per_device_key ON history_transfers (new_device_id)
-- WHERE
--     status IN ('waiting', 'accepted', 'uploading', 'ready');


-- CREATE INDEX history_transfers_waiting_idx ON history_transfers (user_id)
-- WHERE
--     status = 'waiting';


-- CREATE INDEX history_transfers_expires_at_idx ON history_transfers (expires_at);


-- -- ---------------------------------------------------------------------
-- -- TEMPORARY FILES (encrypted media + history transfer chunks)
-- -- ---------------------------------------------------------------------
-- CREATE TABLE media_blobs (
--     id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
--     uploader_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
--     url VARCHAR(2048) NOT NULL,
--     size_bytes BIGINT,
--     mime_type VARCHAR(127), -- 127 is the RFC 6838 maximum
--     transfer_id UUID REFERENCES history_transfers (id) ON DELETE CASCADE,
--     chunk_index INTEGER, -- order of chunks inside a history transfer
--     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
--     expires_at TIMESTAMPTZ NOT NULL,
--     CONSTRAINT media_blobs_url_format CHECK (url ~ '^https?://'),
--     CONSTRAINT media_blobs_size_check CHECK (
--         size_bytes IS NULL
--         OR size_bytes >= 0
--     ),
--     CONSTRAINT media_blobs_mime_format CHECK (
--         mime_type IS NULL
--         OR mime_type ~ '^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]*$'
--     ),
--     CONSTRAINT media_blobs_expiry_check CHECK (expires_at > created_at),
--     -- chunk_index exists exactly when the blob is a history transfer chunk
--     CONSTRAINT media_blobs_chunk_check CHECK ((transfer_id IS NULL) = (chunk_index IS NULL)),
--     CONSTRAINT media_blobs_chunk_index_check CHECK (
--         chunk_index IS NULL
--         OR chunk_index >= 0
--     ),
--     CONSTRAINT media_blobs_transfer_chunk_key UNIQUE (transfer_id, chunk_index)
-- );


-- CREATE INDEX media_blobs_expires_at_idx ON media_blobs (expires_at);


-- -- Deliberately NOT indexed: uploader_id (no per-user listing or quota query; user deletion is rare).
-- -- ---------------------------------------------------------------------
-- -- CALLS & BLOCKS
-- -- ---------------------------------------------------------------------
-- CREATE TABLE calls (
--     id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
--     conversation_id UUID NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
--     initiator_id UUID REFERENCES users (id) ON DELETE SET NULL, -- keep the call log if the account is deleted
--     type VARCHAR(5) NOT NULL,
--     status VARCHAR(10) NOT NULL DEFAULT 'ringing',
--     started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
--     answered_at TIMESTAMPTZ,
--     ended_at TIMESTAMPTZ,
--     CONSTRAINT calls_type_check CHECK (type IN ('voice', 'video')),
--     CONSTRAINT calls_status_check CHECK (
--         status IN (
--             'ringing',
--             'accepted',
--             'rejected',
--             'missed',
--             'ended',
--             'failed'
--         )
--     ),
--     CONSTRAINT calls_answered_after_start CHECK (
--         answered_at IS NULL
--         OR answered_at >= started_at
--     ),
--     CONSTRAINT calls_ended_after_start CHECK (
--         ended_at IS NULL
--         OR ended_at >= started_at
--     ),
--     CONSTRAINT calls_ended_after_answer CHECK (
--         ended_at IS NULL
--         OR answered_at IS NULL
--         OR ended_at >= answered_at
--     ),
--     CONSTRAINT calls_ringing_open CHECK (
--         status <> 'ringing'
--         OR (
--             answered_at IS NULL
--             AND ended_at IS NULL
--         )
--     ),
--     CONSTRAINT calls_unanswered_status CHECK (
--         status NOT IN ('rejected', 'missed')
--         OR answered_at IS NULL
--     ),
--     CONSTRAINT calls_ended_has_time CHECK (
--         status <> 'ended'
--         OR ended_at IS NOT NULL
--     )
-- );

-- CREATE INDEX calls_conversation_started_idx ON calls (conversation_id, started_at DESC);


-- CREATE INDEX calls_ringing_idx ON calls (started_at)
-- WHERE
--     status = 'ringing';

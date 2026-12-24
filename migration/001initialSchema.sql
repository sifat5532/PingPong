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
ALTER TABLE conversation_members
ADD COLUMN last_seen_msg_seq_num BIGINT NOT NULL DEFAULT 0,
ADD CONSTRAINT conversation_members_last_seen_check CHECK (last_seen_msg_seq_num >= 0);

ALTER TABLE conversation_members
ADD COLUMN last_delivered_msg_seq_num BIGINT NOT NULL DEFAULT 0,
ADD CONSTRAINT conversation_members_last_delivered_check CHECK (last_delivered_msg_seq_num >= 0);
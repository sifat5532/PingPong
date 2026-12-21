// Locks the group row so two membership changes on the same group (e.g. two admins
// leaving at once) run one after the other. Returns null if it is not a group.
export async function lockGroup(db, { conversation_id }) {
    const { rows } = await db.query(
        `SELECT id, name, picture_url, created_by FROM conversations
         WHERE id = $1 AND type = 'group' FOR UPDATE`,
        [conversation_id]
    );
    return rows[0] ?? null;
}

export async function getGroup(db, { conversation_id }) {
    const { rows } = await db.query(
        `SELECT id, name, picture_url, created_by FROM conversations
         WHERE id = $1 AND type = 'group'`,
        [conversation_id]
    );
    return rows[0] ?? null;
}

// the member row, only if the user is still in the group (left_at IS NULL)
export async function getActiveMember(db, { conversation_id, user_id }) {
    const { rows } = await db.query(
        `SELECT user_id, role, joined_at FROM conversation_members
         WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL`,
        [conversation_id, user_id]
    );
    return rows[0] ?? null;
}

export async function getActiveMemberIds(db, { conversation_id }) {
    const { rows } = await db.query(
        `SELECT user_id FROM conversation_members
         WHERE conversation_id = $1 AND left_at IS NULL`,
        [conversation_id]
    );
    return rows.map((r) => r.user_id);
}

export async function getMembers(db, { conversation_id }) {
    const { rows } = await db.query(
        `SELECT u.id AS user_id, u.username, u.name, u.profile_pic_url,
                cm.role, cm.joined_at
           FROM conversation_members cm
           JOIN users u ON u.id = cm.user_id
          WHERE cm.conversation_id = $1 AND cm.left_at IS NULL
          ORDER BY (cm.role = 'admin') DESC, cm.joined_at, u.id`,
        [conversation_id]
    );
    return rows;
}

export async function getExistingUserIds(db, { user_ids }) {
    const { rows } = await db.query(
        `SELECT id FROM users WHERE id = ANY($1::int[])`,
        [user_ids]
    );
    return rows.map((r) => r.id);
}

// users (out of user_ids) that have a block with the requester in either direction
export async function getBlockedUserIds(db, { requester_id, user_ids }) {
    const { rows } = await db.query(
        `SELECT DISTINCT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS user_id
           FROM blocks
          WHERE (blocker_id = $1 AND blocked_id = ANY($2::int[]))
             OR (blocked_id = $1 AND blocker_id = ANY($2::int[]))`,
        [requester_id, user_ids]
    );
    return rows.map((r) => r.user_id);
}

// Adds new members, and re-adds people who left or were kicked (the row is reused).
// Users who are already active members are skipped. Returns the user ids really added.
export async function addMembers(db, { conversation_id, user_ids }) {
    const { rows } = await db.query(
        `INSERT INTO conversation_members (conversation_id, user_id, role)
         SELECT $1::int, t.user_id, 'member'
           FROM unnest($2::int[]) AS t(user_id)
         ON CONFLICT (conversation_id, user_id) DO UPDATE
            SET left_at = NULL, joined_at = now(), role = 'member'
          WHERE conversation_members.left_at IS NOT NULL
         RETURNING user_id`,
        [conversation_id, user_ids]
    );
    return rows.map((r) => r.user_id);
}

export async function setRole(db, { conversation_id, user_id, role }) {
    const { rowCount } = await db.query(
        `UPDATE conversation_members SET role = $3
         WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL`,
        [conversation_id, user_id, role]
    );
    return rowCount > 0;
}

// soft remove (leave / kick). role is reset so a rejoin never brings back admin rights
export async function removeMember(db, { conversation_id, user_id }) {
    const { rowCount } = await db.query(
        `UPDATE conversation_members
            SET left_at = now(), role = 'member'
          WHERE conversation_id = $1 AND user_id = $2 AND left_at IS NULL`,
        [conversation_id, user_id]
    );
    return rowCount > 0;
}

export async function countActiveAdmins(db, { conversation_id }) {
    const { rows } = await db.query(
        `SELECT COUNT(*) FROM conversation_members
         WHERE conversation_id = $1 AND role = 'admin' AND left_at IS NULL`,
        [conversation_id]
    );
    return parseInt(rows[0].count, 10);
}

// the member who joined first (ties broken by the smaller user id)
export async function getOldestActiveMember(db, { conversation_id }) {
    const { rows } = await db.query(
        `SELECT user_id FROM conversation_members
         WHERE conversation_id = $1 AND left_at IS NULL
         ORDER BY joined_at ASC, user_id ASC
         LIMIT 1`,
        [conversation_id]
    );
    return rows[0] ?? null;
}

// members, pending_messages etc. are removed by ON DELETE CASCADE
export async function deleteGroup(db, { conversation_id }) {
    const { rowCount } = await db.query(
        `DELETE FROM conversations WHERE id = $1 AND type = 'group'`,
        [conversation_id]
    );
    return rowCount > 0;
}

export async function getDevicesOfMembers(db, { user_ids }) {
    const { rows } = await db.query(
        `SELECT d.user_id, d.id AS device_id, d.device_name, d.platform, d.public_key
         FROM devices d
         WHERE d.user_id = ANY($1::int[]) AND d.revoked_at IS NULL`,
        [user_ids]
    );
    return rows;
}

export async function setGroupPicture(db, { conversation_id, picture_url }) {
    const { rowCount } = await db.query(
        `UPDATE conversations SET picture_url = $2, updated_at = now()
         WHERE id = $1 AND type = 'group'`,
        [conversation_id, picture_url]
    );
    return rowCount > 0;
}
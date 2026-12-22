import { pool } from '../db/pool.js';

export async function requireMember(user_id , conversation_id){
const { rows } = await pool.query(
    `SELECT * FROM conversation_members WHERE user_id = $1 AND conversation_id = $2 AND left_at IS NULL`,
    [user_id , conversation_id]
);
return rows.length > 0;
}
export async function insertMedia(files , conversation_id , uploader_id){
    const { rows } =await pool.query(
  `INSERT INTO media_blobs (id, conversation_id, uploader_id, size_bytes)
   SELECT f.id, $1, $2, f.size_bytes
   FROM unnest($3::uuid[], $4::bigint[]) AS f(id, size_bytes)  RETURNING id`,
  [
    conversation_id,
    uploader_id,
    files.map(f => f.filename),
    files.map(f => f.size),
  ]
);
    return rows;
}
export async function getMediaById(user_id , media_id ){
    const { rows } = await pool.query(
        `SELECT mb.* 
        FROM media_blobs mb 
        JOIN conversation_members cm ON mb.conversation_id = cm.conversation_id
        WHERE  cm.user_id = $2 AND mb.id = $1 AND cm.left_at IS NULL AND mb.expires_at > NOW()
        `,
        [user_id , media_id]
    );
    return rows[0];
}
import { pool } from '../db/pool.js';

export async function getLastDeliveredNSeenSeqnum({user_id}){
  const { rows } = await pool.query(
    `SELECT  cm.conversation_id , cm.user_id , cm.last_delivered_msg_seq_num ,
    cm.last_seen_msg_seq_num  
    FROM conversation_members cm 
    JOIN conversation_members me ON me.conversation_id = cm.conversation_id
    WHERE me.user_id = $1 AND cm.user_id <> $1 AND cm.left_at IS null ` ,
    [user_id]
  );
  return rows ? rows : [];
}

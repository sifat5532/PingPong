import { pool }  from "../db/pool.js";

export async function insertUser({ username, name , email, passwordHash }) {
  const { rows } = await pool.query(
    `INSERT INTO users (username, name, email, password_hash)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, username, email, created_at AS "createdAt"` ,
    [username, name,  email, passwordHash]
  );
  return rows[0];
}

export async function findUserByIdentity({identity}){
    const { rows } = await pool.query(
        `SELECT * FROM USERS WHERE username = $1 OR email = $1` ,
        [identity]
    );
      return rows[0] ?? null;
}

export async function findDeviceByDeviceId_UserId({ user_id , device_id }){
    const { rows } = await pool.query(
        `SELECT * FROM devices WHERE  user_id = $1 AND id = $2` ,
        [user_id , device_id ]
    );
      return rows[0] ?? null;
}
export async function insertDevice({user_id , device_name , platform , fcm_token ,
                   refresh_token_hash , refresh_expires_at , public_key }){
    const { rows } = await pool.query(
        `INSERT INTO devices(user_id , device_name , platform , fcm_token , refresh_token_hash  , refresh_expires_at , public_key)
         VALUES($1 , $2 , $3 , $4 , $5 , $6 , $7 ) RETURNING id ,user_id , device_name , platform , fcm_token , refresh_token_hash  , refresh_expires_at , public_key ` ,
         [user_id , device_name , platform , fcm_token ,
                   refresh_token_hash , refresh_expires_at , public_key ]
    );

    return rows[0];

}
export async function updateRefreshToken({device_id , refresh_token_qhash , refresh_expires_at , fcm_token}){
    await pool.query(
         `UPDATE devices SET refresh_token_qhash = $1 , refresh_expires_at = $2 , fcm_token = $3 WHERE id = $4` ,
         [device_id , refresh_token_qhash , fcm_token , device_id ]
    );
    
}
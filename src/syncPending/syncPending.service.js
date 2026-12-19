import { sendWithAck }  from '../ws/ack.js';
import { fetchPending , ackByIds}  from '../delivery/delivery.service.js';


export async function syncPendingMsg(socket){
    if(socket.isSyncing)   return { synced: false, message: 'Syncing is already in progress' };
    socket.isSyncing = true;
    const { device_id, user_id } = socket.session;
    let cursor = 0 , total = 0;
try{

    while(socket.readyState === 1){
        const page = await fetchPending({device_id, after_id : cursor});

        const results = await Promise.all(page.messages.map(async ({ pending_id , ...payload}) =>({
            pending_id,
            ok: await sendWithAck(socket, 'message:receive', payload) 
        })));
        const ids = results.filter(r => r.ok).map(r => r.pending_id);
        await ackByIds({device_id, user_id, ids});
        total += results.length;
        cursor = page.next_cursor ?? cursor;
        if(!page.has_more) break; 
    }
}
finally{
    socket.isSyncing = false;
}
return { synced: true, count: total };
}
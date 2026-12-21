import { pool, withTransaction } from '../db/pool.js';
import { AppError, NotFoundError, AuthorizationError } from '../errors/AppError.js';
import { getSocketsByUserId, getSocketsOfConversation, clearOpenedConversation } from '../ws/connection.manager.js';
import { sendConvoParticipantsInfo } from '../chat/chat.service.js';
import { sendPushToDevices }  from "../firebase/firebase.service.js";
import * as groupRepo from './group.repository.js';

/* ---------- helpers ---------- */

async function notifyUsers(user_ids, event, data, exceptSocket = null) {
    try{
    const msg = JSON.stringify({ type: 'trigger', event, data });
    const devices = await groupRepo.getDevicesOfMembers(pool, { user_ids });
    const pending = new Map(devices.map((d) => [d.device_id, d]));
    if(exceptSocket) pending.delete(exceptSocket.session.device_id);
    for (const id of new Set(user_ids)) {
        getSocketsByUserId(id)?.forEach((s) => {
            if (s.readyState === 1 && s !== exceptSocket) 
                { 
                    s.send(msg);
                    pending.delete(s.session.device_id);
                }
        }
           
    
    );

    }
    if(pending.size === 0) return;
    sendPushToDevices([...pending.keys()],
    { type: 'trigger'  , event, conversation_id :  String(data.conversation_id) });
}
catch(err){
    console.error("Error notifying users:", err);
}
}


// Sockets that have this group open keep a cached participants list (used for typing
// indicator / presence). Refresh it after a membership change, and close the conversation
// for anyone who is no longer a member. Only the sockets of THIS conversation are visited.
function refreshOpenedConversation(conversation_id, memberIds) {
    const sockets = getSocketsOfConversation(conversation_id);
    if (!sockets) return;

    const memberSet = new Set(memberIds);
    for (const s of [...sockets]) { // copy: clearOpenedConversation removes the socket from this set
        const me = s.session.user_id;
        if (!memberSet.has(me)) {
            clearOpenedConversation(s);
        } else {
            s.openedConversation.participants = memberIds.filter((id) => id !== me);
        }
    }
}

async function requireGroup(db, conversation_id) {
    const group = await groupRepo.lockGroup(db, { conversation_id });
    if (!group) throw new NotFoundError('Group');
    return group;
}

async function requireActiveMember(db, conversation_id, user_id) {
    const member = await groupRepo.getActiveMember(db, { conversation_id, user_id });
    if (!member) throw new AuthorizationError('You are not a member of this group');
    return member;
}

async function requireAdmin(db, conversation_id, user_id) {
    const member = await requireActiveMember(db, conversation_id, user_id);
    if (member.role !== 'admin') throw new AuthorizationError('Only a group admin can do this');
    return member;
}

/* ---------- add members (any member) ---------- */

export async function addMembers(socket, { conversation_id, user_ids }) {
    const requester_id = socket.session.user_id;
    const ids = [...new Set(user_ids)].filter((id) => id !== requester_id);
    if (ids.length === 0) throw new AppError(400, 'No valid users to add');

    const { group, added, members , addedDevices, devices } = await withTransaction(async (db) => {
        const group = await requireGroup(db, conversation_id);
        await requireActiveMember(db, conversation_id, requester_id);

        const existing = await groupRepo.getExistingUserIds(db, { user_ids: ids });
        if (existing.length !== ids.length) throw new AppError(404, 'Some users do not exist');

        const blocked = await groupRepo.getBlockedUserIds(db, { requester_id, user_ids: ids });
        if (blocked.length > 0) throw new AppError(403, 'You cannot add some of these users');

        const added = await groupRepo.addMembers(db, { conversation_id, user_ids: ids });
        const addedDevices = await groupRepo.getDevicesOfMembers(db, { user_ids: added });
        const members = await groupRepo.getActiveMemberIds(db, { conversation_id });
        const devices = await groupRepo.getDevicesOfMembers(db, {  user_ids: members });
        return { group , added, members , addedDevices, devices };
    });

    if (added.length > 0) {
        refreshOpenedConversation(conversation_id, members);

        // new members learn about the group (same event the create flow uses)
        sendConvoParticipantsInfo(conversation_id, 'group', requester_id, group.name)
        // old members learn who was added
        const oldMembers = members.filter((id) => !added.includes(id));
        notifyUsers(oldMembers, 'group:members_added', {
            conversation_id,
            added_by: requester_id,
            user_ids: added,
            devices: addedDevices
        });

        // new members learn who else is in the group
        notifyUsers(added, 'group:members_list', {
            conversation_id,
            members: members,
            devices : devices
        }, socket
        );
    }

    return { added: true, conversation_id, user_ids: added };
}

/* ---------- make admin (admin only) ---------- */

export async function makeAdmin(socket, { conversation_id, user_id }) {
    const requester_id = socket.session.user_id;

    const { changed, members } = await withTransaction(async (db) => {
        await requireGroup(db, conversation_id);
        await requireAdmin(db, conversation_id, requester_id);

        const target = await groupRepo.getActiveMember(db, { conversation_id, user_id });
        if (!target) throw new AppError(404, 'That user is not a member of this group');
        if (target.role === 'admin') return { changed: false, members: [] };

        await groupRepo.setRole(db, { conversation_id, user_id, role: 'admin' });
        const members = await groupRepo.getActiveMemberIds(db, { conversation_id });
        return { changed: true, members };
    });

    if (!changed) return { updated: false, message: 'User is already an admin', conversation_id, user_id };

    notifyUsers(members, 'group:admin_changed', {
        conversation_id,
        user_id,
        role: 'admin',
        by: requester_id,
    }, socket);

    return { updated: true, conversation_id, user_id, role: 'admin' };
}

/* ---------- leave group (any member) ---------- */

export async function leaveGroup(socket, { conversation_id }) {
    const user_id = socket.session.user_id;

    const result = await withTransaction(async (db) => {
        await requireGroup(db, conversation_id);
        const me = await requireActiveMember(db, conversation_id, user_id);

        // count admins BEFORE removing, to know if I am the only one
        const adminCount = me.role === 'admin'
            ? await groupRepo.countActiveAdmins(db, { conversation_id })
            : 0;

        await groupRepo.removeMember(db, { conversation_id, user_id });

        const remaining = await groupRepo.getActiveMemberIds(db, { conversation_id });
        if (remaining.length === 0) {
            // last person left: nobody is left to use the group, so remove it
            await groupRepo.deleteGroup(db, { conversation_id });
            return { remaining, new_admin_id: null };
        }

        let new_admin_id = null;
        if (me.role === 'admin' && adminCount === 1) {
            // I was the only admin: the oldest remaining member becomes admin
            const oldest = await groupRepo.getOldestActiveMember(db, { conversation_id });
            await groupRepo.setRole(db, { conversation_id, user_id: oldest.user_id, role: 'admin' });
            new_admin_id = oldest.user_id;
        }
        return { remaining, new_admin_id };
    });

    refreshOpenedConversation(conversation_id, result.remaining);

    // my other devices must close the group too
    notifyUsers([user_id], 'group:removed', { conversation_id, reason: 'left' }, socket);
    // everybody else sees who left (and who is the new admin, if it changed)
    notifyUsers(result.remaining, 'group:member_removed', {
        conversation_id,
        user_id,
        reason: 'left',
        new_admin_id: result.new_admin_id,
    });

    return { left: true, conversation_id, new_admin_id: result.new_admin_id };
}

/* ---------- delete group (admin only) ---------- */

export async function deleteGroup(socket, { conversation_id }) {
    const requester_id = socket.session.user_id;

    const memberIds = await withTransaction(async (db) => {
        await requireGroup(db, conversation_id);
        await requireAdmin(db, conversation_id, requester_id);

        const memberIds = await groupRepo.getActiveMemberIds(db, { conversation_id });
        await groupRepo.deleteGroup(db, { conversation_id });
        return memberIds;
    });

    refreshOpenedConversation(conversation_id, []); // closes it for everyone
    notifyUsers(memberIds, 'group:deleted', { conversation_id, by: requester_id }, socket);

    return { deleted: true, conversation_id };
}

/* ---------- members list (any member) ---------- */

export async function getMembers(socket, { conversation_id }) {
    const group = await groupRepo.getGroup(pool, { conversation_id });
    if (!group) throw new NotFoundError('Group');
    await requireActiveMember(pool, conversation_id, socket.session.user_id);

    const members = await groupRepo.getMembers(pool, { conversation_id });
    return { group, members };
}

/* ---------- kick member (admin only) ---------- */

export async function kickMember(socket, { conversation_id, user_id }) {
    const requester_id = socket.session.user_id;
    if (user_id === requester_id) {
        throw new AppError(400, 'Use group:leave to leave the group');
    }

    const remaining = await withTransaction(async (db) => {
        await requireGroup(db, conversation_id);
        await requireAdmin(db, conversation_id, requester_id);

        const target = await groupRepo.getActiveMember(db, { conversation_id, user_id });
        if (!target) throw new AppError(404, 'That user is not a member of this group');

        await groupRepo.removeMember(db, { conversation_id, user_id });
        return groupRepo.getActiveMemberIds(db, { conversation_id });
    });

    refreshOpenedConversation(conversation_id, remaining); // closes it for the kicked user

    notifyUsers([user_id], 'group:removed', { conversation_id, reason: 'kicked' });
    notifyUsers(remaining, 'group:member_removed', {
        conversation_id,
        user_id,
        reason: 'kicked',
        by: requester_id,
    }, socket);

    return { kicked: true, conversation_id, user_id };
}
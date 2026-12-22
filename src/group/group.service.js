import sharp from 'sharp';
import fs from 'fs';
import path from 'path';
import { pool, withTransaction } from '../db/pool.js';
import { AppError, NotFoundError, AuthorizationError } from '../errors/AppError.js';
import { getSocketsByUserId, getSocketByDeviceId, getSocketsOfConversation, clearOpenedConversation } from '../ws/connection.manager.js';
import { sendWithAck } from '../ws/ack.js';
import { sendConvoParticipantsInfo } from '../chat/chat.service.js';
import * as chatRepo from '../chat/chat.repository.js';
import { sendPushToDevices } from "../firebase/firebase.service.js";
import * as groupRepo from './group.repository.js';

const GROUP_PIC_DIR = 'uploads/groupPic';
const EXT_BY_MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
fs.mkdirSync(GROUP_PIC_DIR, { recursive: true });

/* ---------- helpers ---------- */

// Small group events (group:admin_changed, group:removed, group:member_removed, group:deleted).
// Works like sendConvoParticipantsInfo: every ACTIVE device of the conversation members gets the trigger
// WITH ack. No socket, or no ack in time -> FCM push to that device.
// `data` is small and flat (no arrays); conversation_id is added to it here.
// `user_ids` (optional) = send to the devices of these users instead of the current members. It is needed when
// the people are not (or no longer) members: the one who left / was kicked, or a group that was just deleted.
export async function notifyUsers(event, conversation_id, data = {}, user_ids = null) {
    try {
        const payload = { conversation_id, ...data };

        // FCM data is flat strings and null would become the text "null", so null / undefined keys are left out
        const pushData = { type: event };
        for (const [key, value] of Object.entries(payload)) {
            if (value !== null && value !== undefined) pushData[key] = value;
        }

        const devices = user_ids
            ? await groupRepo.getDevicesOfMembers(pool, { user_ids })
            : await chatRepo.getConvoUserDevices({ conversation_id });

        await Promise.all(devices.map(async (device) => {
            const socket = getSocketByDeviceId(device.device_id);
            if (socket && socket.readyState === 1) {
                const ok = await sendWithAck(socket, event, payload);
                if (ok) return;
            }
            // device has no socket, or it did not ack: push notification
            await sendPushToDevices([device.device_id], pushData);
        }));
    } catch (err) {
        console.error('Error notifying users:', err);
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

    const { group, added, members, addedDevices, devices } = await withTransaction(async (db) => {
        const group = await requireGroup(db, conversation_id);
        await requireActiveMember(db, conversation_id, requester_id);

        const existing = await groupRepo.getExistingUserIds(db, { user_ids: ids });
        if (existing.length !== ids.length) throw new AppError(404, 'Some users do not exist');

        const blocked = await groupRepo.getBlockedUserIds(db, { requester_id, user_ids: ids });
        if (blocked.length > 0) throw new AppError(403, 'You cannot add some of these users');

        const added = await groupRepo.addMembers(db, { conversation_id, user_ids: ids });
        const addedDevices = await groupRepo.getDevicesOfMembers(db, { user_ids: added });
        const members = await groupRepo.getActiveMemberIds(db, { conversation_id });
        const devices = await groupRepo.getDevicesOfMembers(db, { user_ids: members });
        return { group, added, members, addedDevices, devices };
    });

    if (added.length > 0) {
        refreshOpenedConversation(conversation_id, members);

        // notify all
        sendConvoParticipantsInfo(conversation_id, 'group', requester_id, group.name)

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

    notifyUsers('group:admin_changed', conversation_id, {
        user_id,
        role: 'admin',
        by: requester_id,
    });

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
    notifyUsers('group:removed', conversation_id, { reason: 'left' }, [user_id]);
    // everybody else sees who left (and who is the new admin, if it changed)
    notifyUsers('group:member_removed', conversation_id, {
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
    // the group (and its members) is already gone from the database, so the old member ids are given
    notifyUsers('group:deleted', conversation_id, { by: requester_id }, memberIds);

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

    notifyUsers('group:removed', conversation_id, { reason: 'kicked' }, [user_id]);
    notifyUsers('group:member_removed', conversation_id, {
        user_id,
        reason: 'kicked',
        by: requester_id,
    });

    return { kicked: true, conversation_id, user_id };
}

/* ---------- group picture (any active member) ---------- */

export async function updateGroupPicture({ user_id, conversation_id, file }) {
    if (!file) throw new AppError(400, 'No file uploaded');
    const ext = EXT_BY_MIME[file.mimetype];
    if (!ext) throw new AppError(400, 'Only JPEG, PNG, and WEBP images are allowed');

    const group = await groupRepo.getGroup(pool, { conversation_id });
    if (!group) throw new NotFoundError('Group');
    await requireActiveMember(pool, conversation_id, user_id);

    // 5.jpg / 5.png / 5.webp
    const filename = `${conversation_id}.${ext}`;
    try {
        await sharp(file.buffer)
            .rotate()
            .resize(512, 512, { fit: 'cover' })
            .toFormat(ext === 'jpg' ? 'jpeg' : ext, { quality: 80 })
            .toFile(path.join(GROUP_PIC_DIR, filename));
    } catch (err) {
        console.error('Group picture processing failed:', err);
        throw new AppError(500, 'Error processing the image');
    }

    // the file name never changes, so ?v= lets the app cache see that it is a new picture
    const picture_url = `${filename}?v=${Date.now()}`;
    await groupRepo.setGroupPicture(pool, { conversation_id, picture_url });

    // an older picture of this group with another extension must not stay on the disk
    for (const other of Object.values(EXT_BY_MIME)) {
        if (other === ext) continue;
        await fs.promises
            .unlink(path.join(GROUP_PIC_DIR, `${conversation_id}.${other}`))
            .catch((e) => { if (e.code !== 'ENOENT') console.error('Old group picture delete failed:', e); });
    }

    // silent: websocket only (no push notification, nothing about who changed it)
    try {
        const members = await groupRepo.getActiveMemberIds(pool, { conversation_id });
        const msg = JSON.stringify({
            type: 'trigger',
            event: 'group:picture_changed',
            data: { conversation_id, picture_url },
        });
        for (const id of members) {
            getSocketsByUserId(id)?.forEach((s) => { if (s.readyState === 1) s.send(msg); });
        }
    } catch (err) {
        console.error('Group picture notify failed:', err);
    }

    return { conversation_id, picture_url };
}
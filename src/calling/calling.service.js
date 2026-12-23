import * as callingRepo from './calling.repository.js';
import { getActiveDeviceIdsOfUser } from '../chat/chat.repository.js';
import { getSocketByDeviceId } from '../ws/connection.manager.js';
import { sendWithAck } from '../ws/ack.js';
import { sendPushToDevices } from '../firebase/firebase.service.js';
import { AppError, AuthorizationError } from '../errors/AppError.js';
import { getIceServers } from './calling.turn.js';

const RING_TIMEOUT_MS = 45000;
const LOST_DEVICE_GRACE_MS = 15000; // time a device gets to reconnect before its call is ended

// only the running calls, in memory. Nothing is stored in the database.
const calls = new Map(); // call_id -> call

export async function iceServers() {
    return { ice_servers: await getIceServers() };
}

export async function startCall(socket, { call_id, conversation_id, is_video, sdp }) {
    const { user_id, device_id } = socket.session;
    watchSocket(socket);

    const peer = await callingRepo.findCallPeer({ conversation_id, user_id });
    if (!peer) throw new AuthorizationError('You cannot call in this conversation');
    const calleeDeviceIds = await getActiveDeviceIdsOfUser(peer.peer_id);

    // no await from here until calls.set(), so two calls can't both pass the busy check
    if (calls.has(call_id)) throw new AppError(409, 'This call already exists');
    // a device can only be in one call, so anything older from it is dead
    for (const old of calls.values()) {
        if (old.caller_device_id === device_id || old.callee_device_id === device_id) finishCall(old, 'disconnected', device_id);
    }
    if (isUserBusy(user_id) || isUserBusy(peer.peer_id)) return { started: false, reason: 'busy' };

    const call = {
        call_id,
        conversation_id,
        is_video,
        offer: sdp,
        signals: [], // caller's signals, kept until someone answers
        caller_id: user_id,
        caller_device_id: device_id,
        caller_name: peer.my_name,
        caller_pic: peer.my_pic,
        callee_id: peer.peer_id,
        callee_device_ids: calleeDeviceIds,
        callee_device_id: null, // the device that answered
        timer: null,
    };
    call.timer = setTimeout(() => finishCall(call, 'missed'), RING_TIMEOUT_MS);
    calls.set(call_id, call);

    // ring every device of the other person
    for (const id of calleeDeviceIds) {
        deliver(id, 'call:incoming', toIncomingPayload(call), {
            type: 'incoming_call',
            call_id,
            conversation_id,
            is_video,
            caller_id: user_id,
            caller_name: peer.my_name,
        });
    }
    return { started: true };
}

export async function answerCall(socket, { call_id, sdp }) {
    const { user_id, device_id } = socket.session;
    watchSocket(socket);

    const call = calls.get(call_id);
    if (!call || call.callee_id !== user_id || call.callee_device_id !== null) {
        return { answered: false, call_id };
    }
    call.callee_device_id = device_id;
    clearTimeout(call.timer);
    send(call.caller_device_id, 'call:answered', { call_id, sdp });

    // stop ringing on the other devices
    for (const id of call.callee_device_ids) {
        if (id !== device_id) sendEnd(call, id, 'answered_elsewhere');
    }

    const signals = call.signals;
    call.signals = [];
    return { answered: true, call_id, signals };
}

export async function signalCall(socket, { call_id, data }) {
    const { device_id } = socket.session;
    const call = calls.get(call_id);
    if (!call) return { sent: false };

    if (device_id === call.caller_device_id) {
        if (call.callee_device_id === null) {
            if (call.signals.length < 100) call.signals.push(data);
        } else {
            send(call.callee_device_id, 'call:signal', { call_id, data });
        }
    } else if (device_id === call.callee_device_id) {
        send(call.caller_device_id, 'call:signal', { call_id, data });
    } else {
        return { sent: false };
    }
    return { sent: true };
}

export async function endCall(socket, { call_id, reason }) {
    const { user_id, device_id } = socket.session;
    const call = calls.get(call_id);
    if (!call) return { ended: true };

    const isCaller = device_id === call.caller_device_id;
    const isCallee = call.callee_device_id === null
        ? user_id === call.callee_id
        : device_id === call.callee_device_id;
    if (!isCaller && !isCallee) return { ended: false };

    // the caller hanging up before anyone answered is a missed call for the other person
    const finalReason = isCaller && call.callee_device_id === null && reason === 'hangup' ? 'missed' : reason;
    finishCall(call, finalReason, device_id);
    return { ended: true };
}

// asked by the app every time its websocket connects (e.g. it was woken up by the call push)
export async function pendingCall(socket) {
    const { device_id } = socket.session;
    watchSocket(socket);

    let incoming = null;
    let active_call_id = null;
    for (const call of calls.values()) {
        if (call.caller_device_id === device_id || call.callee_device_id === device_id) {
            active_call_id = call.call_id;
        } else if (call.callee_device_id === null && call.callee_device_ids.includes(device_id)) {
            incoming = toIncomingPayload(call);
        }
    }
    return { incoming, active_call_id };
}

/* ---------- helpers ---------- */

function toIncomingPayload(call) {
    return {
        call_id: call.call_id,
        conversation_id: call.conversation_id,
        is_video: call.is_video,
        caller_id: call.caller_id,
        caller_name: call.caller_name,
        caller_pic: call.caller_pic,
        sdp: call.offer,
    };
}

function isUserBusy(user_id) {
    for (const call of calls.values()) {
        if (call.caller_id === user_id || call.callee_id === user_id) return true;
    }
    return false;
}

function send(device_id, event, data) {
    const socket = getSocketByDeviceId(device_id);
    if (socket && socket.readyState === 1) {
        socket.send(JSON.stringify({ type: 'trigger', event, data }));
    }
}

// websocket first, FCM push if the device is offline or doesn't ack
async function deliver(device_id, event, data, pushData) {
    try {
        const socket = getSocketByDeviceId(device_id);
        const ok = socket ? await sendWithAck(socket, event, data) : false;
        if (!ok) await sendPushToDevices([device_id], pushData);
    } catch (err) {
        console.error(`Delivering ${event} failed:`, err);
    }
}

function sendEnd(call, device_id, reason) {
    const data = {
        call_id: call.call_id,
        conversation_id: call.conversation_id,
        is_video: call.is_video,
        caller_id: call.caller_id,
        caller_name: call.caller_name,
        reason,
    };
    deliver(device_id, 'call:end', data, { type: 'call_ended', ...data });
}

// removes the call and tells every device that is part of it, except the one that ended it
function finishCall(call, reason, byDeviceId = null) {
    if (!calls.delete(call.call_id)) return;
    clearTimeout(call.timer);

    const calleeDevices = call.callee_device_id === null ? call.callee_device_ids : [call.callee_device_id];
    const deviceIds = [call.caller_device_id, ...calleeDevices];
    for (const id of deviceIds) {
        if (id !== byDeviceId) sendEnd(call, id, reason);
    }
}

// if the app is killed or loses internet, don't leave the call (and the other person) hanging
function watchSocket(socket) {
    if (socket.isCallWatched) return;
    socket.isCallWatched = true;
    const { device_id } = socket.session;

    socket.on('close', () => {
        setTimeout(() => {
            if (getSocketByDeviceId(device_id)) return; // it reconnected
            for (const call of calls.values()) {
                if (call.caller_device_id === device_id || call.callee_device_id === device_id) {
                    finishCall(call, 'disconnected', device_id);
                }
            }
        }, LOST_DEVICE_GRACE_MS);
    });
}

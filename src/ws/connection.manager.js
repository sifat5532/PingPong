const socketsByDevice = new Map();
const socketsById = new Map();
const socketsByConversation = new Map(); // conversation_id -> Set of sockets that currently have it open

export function addSocketWithDevice(socket) {
  // add to socketsByDevice
  const old = socketsByDevice.get(socket.session.device_id);
  if (old && old !== socket) old.close(4000, 'replaced by newer connection');
  socketsByDevice.set(socket.session.device_id, socket);

  // add to socketsById
  let sockets = socketsById.get(socket.session.user_id);
  if (!sockets) {
    sockets = new Set();
    socketsById.set(socket.session.user_id, sockets);
  }
  sockets.add(socket);
}

export function removeSocketWithDevice(socket) {
  if (socketsByDevice.get(socket.session.device_id) === socket) socketsByDevice.delete(socket.session.device_id);

  const sockets = socketsById.get(socket.session.user_id);
  if (sockets) {
    sockets.delete(socket);
    if (sockets.size === 0) socketsById.delete(socket.session.user_id);
  }

  // a closed socket must not stay in the opened-conversation map
  clearOpenedConversation(socket);
}

export function getSocketsByUserId(user_id) {
  return socketsById.get(user_id) ?? new Set();
}

export function getSocketByDeviceId(device_id) {
  return socketsByDevice.get(device_id);
}

export function isUserOnline(user_id) {
  return socketsById.has(user_id);
}
export function getSockets() {
  return socketsByDevice.values();
}

/* ---------- opened conversation tracking ---------- */

function removeFromConversationMap(conversation_id, socket) {
  const sockets = socketsByConversation.get(conversation_id);
  if (!sockets) return;
  sockets.delete(socket);
  if (sockets.size === 0) socketsByConversation.delete(conversation_id);
}

// Marks conversation_id as the opened conversation of this socket and registers the socket in the map.
// A socket has only one opened conversation, so it is removed from the previous one first.
export function setOpenedConversation(socket, conversation_id) {
  const previous = socket.openedConversation.id;
  if (previous === conversation_id) return;
  removeFromConversationMap(previous, socket);

  socket.openedConversation.id = conversation_id;
  let sockets = socketsByConversation.get(conversation_id);
  if (!sockets) {
    sockets = new Set();
    socketsByConversation.set(conversation_id, sockets);
  }
  sockets.add(socket);
}

// Closes the opened conversation of this socket (exit, kicked, group deleted, socket closed).
export function clearOpenedConversation(socket) {
  const opened = socket.openedConversation;
  if (!opened) return;
  removeFromConversationMap(opened.id, socket);
  opened.id = -1;
  opened.participants = [];
  socket.isTyping = false;
}

// sockets that currently have this conversation open (undefined if none)
export function getSocketsOfConversation(conversation_id) {
  return socketsByConversation.get(conversation_id);
}
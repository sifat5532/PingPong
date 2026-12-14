const socketsByDevice = new Map();
const socketsById = new Map();

export function addSocketWithDevice(socket) {
  // add to socketsByDevice
  const id = socket.session.device_id;
  const old = socketsByDevice.get(id);
  if (old && old !== socket) old.close(4000, 'replaced by newer connection');
  socketsByDevice.set(id, socket);

  // add to socketsById
  let sockets = socketsById.get(id);
  if (!sockets) {
    sockets = new Set();
    socketsById.set(id, sockets);
  }
  sockets.add(socket);
}

export function removeSocketWithDevice(socket) {
  const id = socket.session.device_id;
  if (socketsByDevice.get(id) === socket) socketsByDevice.delete(id);

  const sockets = socketsById.get(id);
  if (sockets) {
    sockets.delete(socket);
    if (sockets.size === 0) socketsById.delete(id);
  }
}

export function getSocketsByUserId(user_id) {
  return socketsById.get(user_id);
}

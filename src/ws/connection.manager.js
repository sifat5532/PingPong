const socketsByDevice = new Map();
const socketsById = new Map();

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
}

export function getSocketsByUserId(user_id) {
  return socketsById.get(user_id);
}

export function getSocketByDeviceId(device_id) {
  return socketsByDevice.get(device_id);
}

export function isUserOnline(user_id){
  return socketsById.has(user_id);
}
export function getSockets(){
  return socketsByDevice.values();
}
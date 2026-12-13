const socketsByDevice = new Map();

export function addSocketWithDevice(socket) {
  const id = socket.session.device_id;
  const old = socketsByDevice.get(id);
  if (old && old !== socket) old.close(4000, 'replaced by newer connection');
  socketsByDevice.set(id, socket);
}

export function removeSocketWithDevice(socket) {
  const id = socket.session.device_id;
  if (socketsByDevice.get(id) === socket) socketsByDevice.delete(id);
}
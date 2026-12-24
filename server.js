const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

// rooms: Map<roomCode, { type: '1to1' | 'group', peers: Set<socketId> }>
const rooms = new Map();

function normalize(code) {
  return (code || '').trim().toUpperCase();
}

io.on('connection', (socket) => {
  console.log('Connected:', socket.id);

  socket.on('create_room', ({ roomCode, type }) => {
    const code = normalize(roomCode);
    rooms.set(code, { type, peers: new Set([socket.id]) });
    socket.join(code);
    socket.emit('room_created', { roomCode: code, type });
    console.log('Room created:', code, type);
  });

  socket.on('join_room', ({ roomCode, displayName }) => {
    const code = normalize(roomCode);
    const room = rooms.get(code);
    if (!room) {
      socket.emit('error_msg', { msg: 'Room not found or burned.' });
      return;
    }
    if (room.type === '1to1' && room.peers.size >= 2 && !room.peers.has(socket.id)) {
      socket.emit('error_msg', { msg: '1-to-1 Room is full & locked.' });
      return;
    }
    room.peers.add(socket.id);
    socket.join(code);
    socket.emit('room_joined', { roomCode: code, type: room.type });
    socket.to(code).emit('peer_joined', { peerId: socket.id, displayName });
    console.log('Joined:', code, 'Peers:', room.peers.size);
  });

  // Zero-knowledge relay: server never reads ciphertext
  socket.on('cipher_msg', (data) => {
    const code = normalize(data.roomCode);
    socket.to(code).emit('cipher_msg', { ...data, roomCode: code });
  });

  // One-click global delete ("Burn Room" or delete from My rooms)
  socket.on('burn_room', ({ roomCode }) => {
    const code = normalize(roomCode);
    io.to(code).emit('room_burned', { roomCode: code });
    rooms.delete(code);
    io.in(code).socketsLeave(code);
    console.log('Burned for everyone:', code);
  });

  // Clear chat for everyone in the room
  socket.on('clear_chat', ({ roomCode }) => {
    const code = normalize(roomCode);
    io.to(code).emit('chat_cleared', { roomCode: code });
    console.log('Chat cleared for everyone:', code);
  });

  // Delete selected messages for everyone in the room
  socket.on('delete_msgs', ({ roomCode, indices }) => {
    const code = normalize(roomCode);
    io.to(code).emit('msgs_deleted', { roomCode: code, indices });
    console.log('Messages deleted for everyone:', code, indices);
  });

  // WebRTC Audio/Video Call signaling
  socket.on('rtc_signal', (data) => {
    const code = normalize(data.roomCode);
    socket.to(code).emit('rtc_signal', { ...data, roomCode: code, from: socket.id });
  });

  socket.on('disconnect', () => {
    for (const [code, room] of rooms.entries()) {
      room.peers.delete(socket.id);
      if (room.peers.size === 0) rooms.delete(code);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('ZeroTrace running on ' + PORT));
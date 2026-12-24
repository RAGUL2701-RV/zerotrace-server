const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

// rooms: Map<roomCode, { type: '1to1' | 'group', peers: Set<socketId> }>
const rooms = new Map();

io.on('connection', (socket) => {
  console.log('Connected:', socket.id);

  socket.on('create_room', ({ roomCode, type }) => {
    rooms.set(roomCode, { type, peers: new Set([socket.id]) });
    socket.join(roomCode);
    socket.emit('room_created', { roomCode, type });
  });

  socket.on('join_room', ({ roomCode, displayName }) => {
    const room = rooms.get(roomCode);
    if (!room) {
      socket.emit('error_msg', 'Room not found or burned.');
      return;
    }
    if (room.type === '1to1' && room.peers.size >= 2) {
      socket.emit('error_msg', '1-to-1 Room is full & locked.');
      return;
    }
    room.peers.add(socket.id);
    socket.join(roomCode);
    socket.emit('room_joined', { roomCode, type: room.type });
    socket.to(roomCode).emit('peer_joined', { peerId: socket.id, displayName });
  });

  // Zero-knowledge relay: server never reads ciphertext
  socket.on('cipher_msg', (data) => {
    socket.to(data.roomCode).emit('cipher_msg', data);
  });

  // One-click global delete ("Burn Room")
  socket.on('burn_room', ({ roomCode }) => {
    io.to(roomCode).emit('room_burned', { roomCode });
    rooms.delete(roomCode);
    io.in(roomCode).socketsLeave(roomCode);
  });

  // WebRTC Audio/Video Call signaling
  socket.on('rtc_signal', (data) => {
    socket.to(data.roomCode).emit('rtc_signal', { ...data, from: socket.id });
  });

  socket.on('disconnect', () => {
    for (const [code, room] of rooms.entries()) {
      room.peers.delete(socket.id);
      if (room.peers.size === 0) rooms.delete(code);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log("ZeroTrace running on " + PORT));
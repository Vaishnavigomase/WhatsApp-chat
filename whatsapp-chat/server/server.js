const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve static files from client folder
app.use(express.static(path.join(__dirname, '../client')));

// In-memory data store for ephemeral sessions
let users = {};

io.on('connection', (socket) => {
    console.log('A user connected:', socket.id);

    // Set Profile
    socket.on('set_profile', (data) => {
        users[socket.id] = { id: socket.id, name: data.name, avatar: data.avatar };
        io.emit('users_update', Object.values(users));
        console.log(`User ${data.name} joined the chat`);
    });

    // Typing events
    socket.on('typing', () => {
        if(users[socket.id]) socket.broadcast.emit('typing', { sender: users[socket.id] });
    });

    socket.on('stop_typing', () => {
        if(users[socket.id]) socket.broadcast.emit('stop_typing', { sender: users[socket.id] });
    });

    // Chat Message
    socket.on('chat_message', (msg) => {
        if(users[socket.id]) {
            const msgId = msg.id || Date.now() + '-' + Math.random().toString(36).substr(2, 9);
            io.emit('chat_message', { 
                id: msgId,
                sender: users[socket.id], 
                type: msg.type || 'text',
                text: msg.text,
                image: msg.image, 
                time: new Date() 
            });
        }
    });

    // Message Delivered
    socket.on('message_delivered', (data) => {
        socket.to(data.senderId).emit('message_delivered', { msgId: data.msgId });
    });

    // WebRTC Signaling
    socket.on('webrtc_offer', (data) => {
        // Broadacast offer to everyone else (since it's a simple room-less app)
        socket.broadcast.emit('webrtc_offer', { senderId: socket.id, offer: data.offer });
    });

    socket.on('webrtc_answer', (data) => {
        socket.to(data.targetId).emit('webrtc_answer', { senderId: socket.id, answer: data.answer });
    });

    socket.on('webrtc_ice_candidate', (data) => {
        socket.broadcast.emit('webrtc_ice_candidate', { senderId: socket.id, candidate: data.candidate });
    });

    socket.on('end_call', () => {
        socket.broadcast.emit('end_call', { senderId: socket.id });
    });

    // Disconnect
    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
        delete users[socket.id];
        io.emit('users_update', Object.values(users));
        // Also tell others to end call just in case they were in one
        socket.broadcast.emit('end_call', { senderId: socket.id });
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});

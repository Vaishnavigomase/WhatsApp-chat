const socket = io();

// State
let myProfile = { name: '', avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=1' };
let onlineUsers = [];
let typingTimeout = null;

// DOM Elements
const overlay = document.getElementById('profile-overlay');
const app = document.getElementById('app');
const usernameInput = document.getElementById('username-input');
const myNameEl = document.getElementById('my-name');
const myAvatarEl = document.getElementById('my-avatar');
const messageInput = document.getElementById('message-input');
const chatMessages = document.getElementById('chat-messages');
const typingStatus = document.getElementById('typing-status');
const profileStatus = document.getElementById('profile-status');
const soundSend = document.getElementById('sound-send');
const soundReceive = document.getElementById('sound-receive');

// Profile Setup
function selectAvatar(imgEl, seed) {
    document.querySelectorAll('.avatar-option').forEach(el => el.classList.remove('selected'));
    imgEl.classList.add('selected');
    myProfile.avatar = `https://api.dicebear.com/7.x/avataaars/svg?seed=${seed}`;
}

function openProfileOverlay() {
    overlay.classList.remove('hidden');
}

function joinChat() {
    const name = usernameInput.value.trim();
    if (!name) return alert('Please enter your name');
    
    myProfile.name = name;
    
    socket.emit('set_profile', myProfile);
    
    myNameEl.innerText = myProfile.name;
    myAvatarEl.src = myProfile.avatar;
    
    overlay.classList.add('hidden');
    app.classList.remove('hidden');
}

// Chat Messaging
function handleKeyPress(e) {
    if (e.key === 'Enter') {
        sendMessage();
    } else {
        // Emit typing event
        socket.emit('typing');
        if (typingTimeout) clearTimeout(typingTimeout);
        typingTimeout = setTimeout(() => {
            socket.emit('stop_typing');
        }, 1500);
    }
}

function sendMessage() {
    const text = messageInput.value.trim();
    if (!text) return;
    
    const msgId = Date.now() + '-' + Math.random().toString(36).substr(2, 9);
    socket.emit('chat_message', { id: msgId, type: 'text', text });
    messageInput.value = '';
    
    // Play send sound
    try { soundSend.play(); } catch(e){}
    socket.emit('stop_typing');
}

// Search Functionality
function toggleSearch() {
    const searchBar = document.getElementById('search-bar');
    const searchInput = document.getElementById('search-input');
    if (searchBar.classList.contains('hidden')) {
        searchBar.classList.remove('hidden');
        searchInput.focus();
    } else {
        searchBar.classList.add('hidden');
        searchInput.value = '';
        performSearch(); // clear search
    }
}

function performSearch() {
    const query = document.getElementById('search-input').value.toLowerCase();
    const messages = document.querySelectorAll('.chat-messages .message');
    messages.forEach(msg => {
        const textEl = msg.querySelector('.text');
        if (textEl) {
            const text = textEl.innerText.toLowerCase();
            msg.style.display = text.includes(query) ? '' : 'none';
        } else {
            msg.style.display = query ? 'none' : '';
        }
    });
}

// Image Upload
function handleImageUpload(e) {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = function(event) {
        const base64Data = event.target.result;
        const msgId = Date.now() + '-' + Math.random().toString(36).substr(2, 9);
        socket.emit('chat_message', { id: msgId, type: 'image', image: base64Data });
        
        try { soundSend.play(); } catch(e){}
    };
    reader.readAsDataURL(file);
    e.target.value = ''; // Reset input
}

function formatTime(dateObj) {
    const d = new Date(dateObj);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function appendMessage(msg) {
    const isMe = msg.sender.id === socket.id;
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${isMe ? 'out' : 'in'}`;
    msgDiv.id = `msg-${msg.id}`;
    
    let contentHtml = '';
    if (msg.type === 'image' && msg.image) {
        contentHtml = `<img src="${msg.image}" class="chat-image" alt="Image" />`;
    } else {
        contentHtml = `<span class="text">${msg.text}</span>`;
    }

    // Ticks only for out messages
    const ticksHtml = isMe ? `<span class="ticks" id="tick-${msg.id}"><i class="fas fa-check"></i></span>` : '';

    msgDiv.innerHTML = `
        <span class="sender">${msg.sender.name}</span>
        ${contentHtml}
        <div style="display: flex; justify-content: flex-end; align-items: center; margin-top: 5px;">
            <span class="time" style="margin:0;">${formatTime(msg.time)}</span>
            ${ticksHtml}
        </div>
    `;
    
    chatMessages.appendChild(msgDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
    
    if (!isMe) {
        // We received a message, tell sender it's delivered
        socket.emit('message_delivered', { msgId: msg.id, senderId: msg.sender.id });
        // Play receive sound
        try { soundReceive.play(); } catch(e){}
    }
}

socket.on('chat_message', (msg) => {
    appendMessage(msg);
});

socket.on('message_delivered', (data) => {
    const tickEl = document.getElementById(`tick-${data.msgId}`);
    if (tickEl) {
        tickEl.innerHTML = '<i class="fas fa-check-double"></i>';
        tickEl.classList.add('delivered');
    }
});

socket.on('typing', (data) => {
    if (data.sender.id !== socket.id) {
        profileStatus.classList.add('hidden');
        typingStatus.classList.remove('hidden');
        typingStatus.innerText = `${data.sender.name} is typing...`;
    }
});

socket.on('stop_typing', (data) => {
    if (data.sender.id !== socket.id) {
        typingStatus.classList.add('hidden');
        profileStatus.classList.remove('hidden');
    }
});

socket.on('users_update', (users) => {
    onlineUsers = users;
});

// WebRTC logic for Calls
let localStream = null;
let peerConnection = null;
const configuration = {
    'iceServers': [
        {'urls': 'stun:stun.l.google.com:19302'}
    ]
};

const videoContainer = document.getElementById('video-container');
const callControls = document.getElementById('call-controls');
const localVideo = document.getElementById('local-video');
const remoteVideo = document.getElementById('remote-video');
const incomingCallModal = document.getElementById('incoming-call-modal');
const callerInfo = document.getElementById('caller-info');

let pendingOffer = null;

async function startCall(type) {
    try {
        localStream = await navigator.mediaDevices.getUserMedia({
            video: type === 'video',
            audio: true
        });
        localVideo.srcObject = localStream;
        
        videoContainer.classList.remove('hidden');
        callControls.classList.remove('hidden');
        document.querySelector('.chat-container').classList.add('in-call');
        
        peerConnection = new RTCPeerConnection(configuration);
        
        localStream.getTracks().forEach(track => {
            peerConnection.addTrack(track, localStream);
        });
        
        peerConnection.ontrack = event => {
            remoteVideo.srcObject = event.streams[0];
        };
        
        peerConnection.onicecandidate = event => {
            if (event.candidate) {
                socket.emit('webrtc_ice_candidate', { candidate: event.candidate });
            }
        };
        
        const offer = await peerConnection.createOffer();
        await peerConnection.setLocalDescription(offer);
        socket.emit('webrtc_offer', { offer, type });
        
    } catch (e) {
        console.error('Error starting call:', e);
        alert('Could not access camera/microphone.');
    }
}

socket.on('webrtc_offer', async (data) => {
    pendingOffer = data;
    callerInfo.innerText = data.type === 'video' ? "Incoming Video Call..." : "Incoming Audio Call...";
    incomingCallModal.classList.remove('hidden');
});

async function acceptCall() {
    incomingCallModal.classList.add('hidden');
    
    try {
        const isVideo = pendingOffer.type === 'video';
        localStream = await navigator.mediaDevices.getUserMedia({ video: isVideo, audio: true });
        localVideo.srcObject = localStream;
        
        videoContainer.classList.remove('hidden');
        callControls.classList.remove('hidden');
        document.querySelector('.chat-container').classList.add('in-call');
        
        peerConnection = new RTCPeerConnection(configuration);
        
        localStream.getTracks().forEach(track => {
            peerConnection.addTrack(track, localStream);
        });
        
        peerConnection.ontrack = event => {
            remoteVideo.srcObject = event.streams[0];
        };
        
        peerConnection.onicecandidate = event => {
            if (event.candidate) {
                socket.emit('webrtc_ice_candidate', { candidate: event.candidate });
            }
        };
        
        await peerConnection.setRemoteDescription(new RTCSessionDescription(pendingOffer.offer));
        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);
        
        socket.emit('webrtc_answer', { 
            answer, 
            targetId: pendingOffer.senderId 
        });
        
        pendingOffer = null;
        
    } catch (e) {
        console.error('Error accepting call:', e);
        alert('Failed to access media devices.');
        rejectCall();
    }
}

function rejectCall() {
    incomingCallModal.classList.add('hidden');
    pendingOffer = null;
    socket.emit('end_call');
}

socket.on('webrtc_answer', async (data) => {
    if (peerConnection) {
        await peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer));
    }
});

socket.on('webrtc_ice_candidate', async (data) => {
    if (peerConnection && data.candidate) {
        try {
            await peerConnection.addIceCandidate(data.candidate);
        } catch (e) {
            console.error('Error adding received ice candidate', e);
        }
    }
});

function endCall() {
    console.log("Ending call locally...");
    try {
        if (peerConnection) {
            peerConnection.close();
            peerConnection = null;
        }
        if (localStream) {
            localStream.getTracks().forEach(track => track.stop());
            localStream = null;
        }
    } catch(e) { console.error("Error closing media:", e); }
    
    videoContainer.classList.add('hidden');
    if(callControls) callControls.classList.add('hidden');
    document.querySelector('.chat-container').classList.remove('in-call');
    localVideo.srcObject = null;
    remoteVideo.srcObject = null;
    
    // Notify the other peer
    socket.emit('end_call');
}

socket.on('end_call', () => {
    console.log("End call signal received.");
    try {
        if (peerConnection) {
            peerConnection.close();
            peerConnection = null;
        }
        if (localStream) {
            localStream.getTracks().forEach(track => track.stop());
            localStream = null;
        }
    } catch(e) { console.error("Error closing media:", e); }
    
    videoContainer.classList.add('hidden');
    if(callControls) callControls.classList.add('hidden');
    document.querySelector('.chat-container').classList.remove('in-call');
    localVideo.srcObject = null;
    remoteVideo.srcObject = null;
    incomingCallModal.classList.add('hidden');
});

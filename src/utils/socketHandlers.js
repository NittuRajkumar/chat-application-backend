const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Room = require('../models/Room');
const Message = require('../models/Message');
const database = require('../config/database');

const JWT_SECRET = process.env.JWT_SECRET || 'your-super-secret-jwt-key';

class SocketHandlers {
  constructor() {
    this.connectedUsers = new Map(); // userId -> socket.id
    this.userSockets = new Map();   // socket.id -> userId
    this.roomUsers = new Map();     // roomId -> Set of userIds
    this.userRooms = new Map();     // userId -> Set of roomIds
    this.typingUsers = new Map();   // roomId/conversationId -> Set of userIds
  }

  // Initialize Socket.io event handlers
  initialize(io) {
    this.io = io;

    // Authentication middleware
    io.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth.token;
        if (!token) {
          return next(new Error('Authentication token required'));
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        const user = await User.findById(decoded.userId);
        
        if (!user) {
          return next(new Error('User not found'));
        }

        socket.userId = user.id;
        socket.user = user;
        next();
      } catch (error) {
        next(new Error('Authentication failed'));
      }
    });

    // Handle connection
    io.on('connection', (socket) => {
      this.handleConnection(socket);
    });

    console.log('Socket.io handlers initialized');
  }

  // Handle new connection
  async handleConnection(socket) {
    const userId = socket.userId;
    const user = socket.user;

    console.log(`User ${user.username} connected with socket ${socket.id}`);

    // Store socket connection
    this.connectedUsers.set(userId, socket.id);
    this.userSockets.set(socket.id, userId);

    // Update user status to online
    await User.updateStatus(userId, 'online');
    
    // Store user session in database
    await this.storeUserSession(userId, socket.id);

    // Join user to their rooms
    await this.joinUserToRooms(socket, userId);

    // Broadcast user online status
    this.broadcastUserStatus(userId, 'online');

    // Set up event handlers
    this.setupEventHandlers(socket);

    // Handle disconnection
    socket.on('disconnect', () => {
      this.handleDisconnection(socket);
    });
  }

  // Store user session in database
  async storeUserSession(userId, socketId) {
    try {
      await database.run(
        'INSERT OR REPLACE INTO user_sessions (user_id, socket_id, is_active, last_activity) VALUES (?, ?, 1, CURRENT_TIMESTAMP)',
        [userId, socketId]
      );
    } catch (error) {
      console.error('Error storing user session:', error);
    }
  }

  // Join user to their rooms
  async joinUserToRooms(socket, userId) {
    try {
      const userRooms = await Room.getUserRooms(userId);
      const roomIds = [];

      for (const room of userRooms) {
        socket.join(`room_${room.id}`);
        roomIds.push(room.id);
        
        // Track room membership
        if (!this.roomUsers.has(room.id)) {
          this.roomUsers.set(room.id, new Set());
        }
        this.roomUsers.get(room.id).add(userId);
      }

      this.userRooms.set(userId, new Set(roomIds));

      // Send initial room data
      socket.emit('rooms_joined', {
        rooms: userRooms,
        onlineUsers: await this.getOnlineUsersInRooms(roomIds)
      });

    } catch (error) {
      console.error('Error joining user to rooms:', error);
    }
  }

  // Get online users in specific rooms
  async getOnlineUsersInRooms(roomIds) {
    const onlineUsers = {};
    
    for (const roomId of roomIds) {
      const roomMemberIds = this.roomUsers.get(roomId) || new Set();
      const onlineMemberIds = Array.from(roomMemberIds).filter(id => this.connectedUsers.has(id));
      
      if (onlineMemberIds.length > 0) {
        const users = await User.findByIds(onlineMemberIds);
        onlineUsers[roomId] = users;
      }
    }

    return onlineUsers;
  }

  // Set up event handlers
  setupEventHandlers(socket) {
    const userId = socket.userId;

    // Join room
    socket.on('join_room', async (data) => {
      await this.handleJoinRoom(socket, data);
    });

    // Leave room
    socket.on('leave_room', async (data) => {
      await this.handleLeaveRoom(socket, data);
    });

    // Send message
    socket.on('send_message', async (data) => {
      await this.handleSendMessage(socket, data);
    });

    // Typing indicators
    socket.on('typing_start', async (data) => {
      await this.handleTypingStart(socket, data);
    });

    socket.on('typing_stop', async (data) => {
      await this.handleTypingStop(socket, data);
    });

    // Mark messages as read
    socket.on('mark_read', async (data) => {
      await this.handleMarkRead(socket, data);
    });

    // User status updates
    socket.on('update_status', async (data) => {
      await this.handleStatusUpdate(socket, data);
    });

    // Private conversation events
    socket.on('join_conversation', async (data) => {
      await this.handleJoinConversation(socket, data);
    });

    socket.on('leave_conversation', async (data) => {
      await this.handleLeaveConversation(socket, data);
    });
  }

  // Handle joining a room
  async handleJoinRoom(socket, data) {
    try {
      const { roomId } = data;
      const userId = socket.userId;

      // Verify user is member of room
      const isMember = await Room.isMember(roomId, userId);
      if (!isMember) {
        socket.emit('error', { message: 'Not a member of this room' });
        return;
      }

      // Join socket room
      socket.join(`room_${roomId}`);

      // Update room membership tracking
      if (!this.roomUsers.has(roomId)) {
        this.roomUsers.set(roomId, new Set());
      }
      this.roomUsers.get(roomId).add(userId);

      if (!this.userRooms.has(userId)) {
        this.userRooms.set(userId, new Set());
      }
      this.userRooms.get(userId).add(roomId);

      // Notify other room members
      socket.to(`room_${roomId}`).emit('user_joined_room', {
        roomId,
        user: socket.user
      });

      // Send room members list to user
      const members = await Room.getMembers(roomId);
      socket.emit('room_members', { roomId, members });

      console.log(`User ${socket.user.username} joined room ${roomId}`);

    } catch (error) {
      console.error('Error joining room:', error);
      socket.emit('error', { message: 'Failed to join room' });
    }
  }

  // Handle leaving a room
  async handleLeaveRoom(socket, data) {
    try {
      const { roomId } = data;
      const userId = socket.userId;

      // Leave socket room
      socket.leave(`room_${roomId}`);

      // Update room membership tracking
      if (this.roomUsers.has(roomId)) {
        this.roomUsers.get(roomId).delete(userId);
      }

      if (this.userRooms.has(userId)) {
        this.userRooms.get(userId).delete(roomId);
      }

      // Notify other room members
      socket.to(`room_${roomId}`).emit('user_left_room', {
        roomId,
        user: socket.user
      });

      console.log(`User ${socket.user.username} left room ${roomId}`);

    } catch (error) {
      console.error('Error leaving room:', error);
      socket.emit('error', { message: 'Failed to leave room' });
    }
  }

  // Handle sending a message
  async handleSendMessage(socket, data) {
    try {
      const { content, roomId = null, conversationId = null, messageType = 'text', parentMessageId = null } = data;
      const userId = socket.userId;

      // Validate message
      if (!content || content.trim().length === 0) {
        socket.emit('error', { message: 'Message content is required' });
        return;
      }

      // Check permissions
      if (roomId) {
        const isMember = await Room.isMember(roomId, userId);
        if (!isMember) {
          socket.emit('error', { message: 'Not a member of this room' });
          return;
        }
      } else if (conversationId) {
        const isParticipant = await User.isConversationParticipant(userId, conversationId);
        if (!isParticipant) {
          socket.emit('error', { message: 'Not a participant in this conversation' });
          return;
        }
      }

      // Create message
      const message = await Message.create({
        content: content.trim(),
        senderId: userId,
        roomId,
        conversationId,
        messageType,
        parentMessageId
      });

      // Process mentions
      const mentions = await this.processMentions(message.id, content);

      // Get complete message data
      const fullMessage = await Message.findById(message.id);

      // Broadcast to appropriate recipients
      if (roomId) {
        this.io.to(`room_${roomId}`).emit('new_message', {
          message: fullMessage,
          mentions
        });
      } else if (conversationId) {
        // Get conversation participants
        const conversation = await database.get(
          'SELECT user1_id, user2_id FROM conversations WHERE id = ?',
          [conversationId]
        );

        if (conversation) {
          const participantIds = [conversation.user1_id, conversation.user2_id];
          for (const participantId of participantIds) {
            const socketId = this.connectedUsers.get(participantId);
            if (socketId) {
              this.io.to(socketId).emit('new_message', {
                message: fullMessage,
                mentions
              });
            }
          }
        }
      }

      // Send mention notifications
      if (mentions.length > 0) {
        this.sendMentionNotifications(mentions, fullMessage);
      }

      console.log(`Message sent by ${socket.user.username} in ${roomId ? `room ${roomId}` : `conversation ${conversationId}`}`);

    } catch (error) {
      console.error('Error sending message:', error);
      socket.emit('error', { message: 'Failed to send message' });
    }
  }

  // Process @mentions in message
  async processMentions(messageId, content) {
    const mentionRegex = /@(\w+)/g;
    const mentions = [];
    let match;

    while ((match = mentionRegex.exec(content)) !== null) {
      const username = match[1];
      const mentionedUser = await User.findByUsername(username);
      
      if (mentionedUser) {
        await Message.addMention(messageId, mentionedUser.id);
        mentions.push({
          username: mentionedUser.username,
          displayName: mentionedUser.displayName,
          userId: mentionedUser.id
        });
      }
    }

    return mentions;
  }

  // Send mention notifications
  sendMentionNotifications(mentions, message) {
    for (const mention of mentions) {
      const socketId = this.connectedUsers.get(mention.userId);
      if (socketId) {
        this.io.to(socketId).emit('mention_notification', {
          message,
          mention
        });
      }
    }
  }

  // Handle typing start
  async handleTypingStart(socket, data) {
    try {
      const { roomId = null, conversationId = null } = data;
      const userId = socket.userId;

      const contextId = roomId || conversationId;
      if (!contextId) return;

      // Add user to typing set
      if (!this.typingUsers.has(contextId)) {
        this.typingUsers.set(contextId, new Set());
      }
      this.typingUsers.get(contextId).add(userId);

      // Store typing indicator in database
      await this.storeTypingIndicator(userId, roomId, conversationId, true);

      // Broadcast typing indicator
      if (roomId) {
        socket.to(`room_${roomId}`).emit('user_typing', {
          roomId,
          user: socket.user,
          isTyping: true
        });
      } else if (conversationId) {
        // Notify conversation participants
        const conversation = await database.get(
          'SELECT user1_id, user2_id FROM conversations WHERE id = ?',
          [conversationId]
        );

        if (conversation) {
          const participantIds = [conversation.user1_id, conversation.user2_id].filter(id => id !== userId);
          for (const participantId of participantIds) {
            const socketId = this.connectedUsers.get(participantId);
            if (socketId) {
              this.io.to(socketId).emit('user_typing', {
                conversationId,
                user: socket.user,
                isTyping: true
              });
            }
          }
        }
      }

      // Auto-stop typing after 5 seconds of inactivity
      setTimeout(() => {
        this.handleTypingStop(socket, data);
      }, 5000);

    } catch (error) {
      console.error('Error handling typing start:', error);
    }
  }

  // Handle typing stop
  async handleTypingStop(socket, data) {
    try {
      const { roomId = null, conversationId = null } = data;
      const userId = socket.userId;

      const contextId = roomId || conversationId;
      if (!contextId) return;

      // Remove user from typing set
      if (this.typingUsers.has(contextId)) {
        this.typingUsers.get(contextId).delete(userId);
      }

      // Update database
      await this.storeTypingIndicator(userId, roomId, conversationId, false);

      // Broadcast typing stop
      if (roomId) {
        socket.to(`room_${roomId}`).emit('user_typing', {
          roomId,
          user: socket.user,
          isTyping: false
        });
      } else if (conversationId) {
        const conversation = await database.get(
          'SELECT user1_id, user2_id FROM conversations WHERE id = ?',
          [conversationId]
        );

        if (conversation) {
          const participantIds = [conversation.user1_id, conversation.user2_id].filter(id => id !== userId);
          for (const participantId of participantIds) {
            const socketId = this.connectedUsers.get(participantId);
            if (socketId) {
              this.io.to(socketId).emit('user_typing', {
                conversationId,
                user: socket.user,
                isTyping: false
              });
            }
          }
        }
      }

    } catch (error) {
      console.error('Error handling typing stop:', error);
    }
  }

  // Store typing indicator in database
  async storeTypingIndicator(userId, roomId, conversationId, isTyping) {
    try {
      await database.run(
        `INSERT OR REPLACE INTO typing_indicators 
         (user_id, room_id, conversation_id, is_typing, last_typing_at) 
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`,
        [userId, roomId, conversationId, isTyping ? 1 : 0]
      );
    } catch (error) {
      console.error('Error storing typing indicator:', error);
    }
  }

  // Handle marking messages as read
  async handleMarkRead(socket, data) {
    try {
      const { roomId = null, conversationId = null } = data;
      const userId = socket.userId;

      if (roomId) {
        await Room.updateLastRead(roomId, userId);
      } else if (conversationId) {
        // Mark all messages in conversation as read for this user
        await database.run(
          `INSERT OR IGNORE INTO message_reads (message_id, user_id)
           SELECT id, ? FROM messages WHERE conversation_id = ? AND sender_id != ?`,
          [userId, conversationId, userId]
        );
      }

      // Send read receipt to other participants
      if (roomId) {
        socket.to(`room_${roomId}`).emit('messages_read', {
          roomId,
          userId,
          timestamp: new Date().toISOString()
        });
      } else if (conversationId) {
        const conversation = await database.get(
          'SELECT user1_id, user2_id FROM conversations WHERE id = ?',
          [conversationId]
        );

        if (conversation) {
          const participantId = conversation.user1_id === userId ? conversation.user2_id : conversation.user1_id;
          const socketId = this.connectedUsers.get(participantId);
          if (socketId) {
            this.io.to(socketId).emit('messages_read', {
              conversationId,
              userId,
              timestamp: new Date().toISOString()
            });
          }
        }
      }

    } catch (error) {
      console.error('Error marking messages as read:', error);
    }
  }

  // Handle status update
  async handleStatusUpdate(socket, data) {
    try {
      const { status } = data;
      const userId = socket.userId;

      const validStatuses = ['online', 'offline', 'away', 'busy'];
      if (!validStatuses.includes(status)) {
        socket.emit('error', { message: 'Invalid status' });
        return;
      }

      await User.updateStatus(userId, status);
      this.broadcastUserStatus(userId, status);

    } catch (error) {
      console.error('Error updating status:', error);
      socket.emit('error', { message: 'Failed to update status' });
    }
  }

  // Handle joining conversation
  async handleJoinConversation(socket, data) {
    try {
      const { conversationId } = data;
      const userId = socket.userId;

      const isParticipant = await User.isConversationParticipant(userId, conversationId);
      if (!isParticipant) {
        socket.emit('error', { message: 'Not a participant in this conversation' });
        return;
      }

      socket.join(`conversation_${conversationId}`);
      socket.emit('conversation_joined', { conversationId });

    } catch (error) {
      console.error('Error joining conversation:', error);
      socket.emit('error', { message: 'Failed to join conversation' });
    }
  }

  // Handle leaving conversation
  async handleLeaveConversation(socket, data) {
    try {
      const { conversationId } = data;
      socket.leave(`conversation_${conversationId}`);
      socket.emit('conversation_left', { conversationId });

    } catch (error) {
      console.error('Error leaving conversation:', error);
    }
  }

  // Broadcast user status
  broadcastUserStatus(userId, status) {
    const user = {
      id: userId,
      status,
      lastSeen: new Date().toISOString()
    };

    this.io.emit('user_status_update', user);
  }

  // Handle disconnection
  async handleDisconnection(socket) {
    const userId = socket.userId;
    const user = socket.user;

    console.log(`User ${user.username} disconnected`);

    // Remove from tracking maps
    this.connectedUsers.delete(userId);
    this.userSockets.delete(socket.id);

    // Remove from room tracking
    const userRooms = this.userRooms.get(userId) || new Set();
    for (const roomId of userRooms) {
      if (this.roomUsers.has(roomId)) {
        this.roomUsers.get(roomId).delete(userId);
      }
    }
    this.userRooms.delete(userId);

    // Update user status to offline
    await User.updateStatus(userId, 'offline');

    // Deactivate user session
    await database.run(
      'UPDATE user_sessions SET is_active = 0 WHERE user_id = ? AND socket_id = ?',
      [userId, socket.id]
    );

    // Broadcast user offline status
    this.broadcastUserStatus(userId, 'offline');

    // Clean up typing indicators
    for (const [contextId, typingSet] of this.typingUsers) {
      if (typingSet.has(userId)) {
        typingSet.delete(userId);
      }
    }
  }
}

// Create singleton instance
const socketHandlers = new SocketHandlers();

module.exports = socketHandlers;

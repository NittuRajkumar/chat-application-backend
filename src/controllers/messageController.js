const Message = require('../models/Message');
const Room = require('../models/Room');
const User = require('../models/User');
const database = require('../config/database');

class MessageController {
  // Send message
  static async sendMessage(req, res) {
    try {
      const { content, roomId = null, conversationId = null, messageType = 'text', parentMessageId = null } = req.body;

      // Validate input
      if (!content || content.trim().length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Message content is required'
        });
      }

      if (content.length > 4000) {
        return res.status(400).json({
          success: false,
          message: 'Message content cannot exceed 4000 characters'
        });
      }

      if (!roomId && !conversationId) {
        return res.status(400).json({
          success: false,
          message: 'Either roomId or conversationId is required'
        });
      }

      if (roomId && conversationId) {
        return res.status(400).json({
          success: false,
          message: 'Cannot specify both roomId and conversationId'
        });
      }

      // Validate message type
      const validTypes = ['text', 'image', 'file', 'system'];
      if (!validTypes.includes(messageType)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid message type'
        });
      }

      // Check permissions
      if (roomId) {
        // Verify room exists and user is member
        const room = await Room.findById(roomId);
        if (!room) {
          return res.status(404).json({
            success: false,
            message: 'Room not found'
          });
        }

        const isMember = await Room.isMember(roomId, req.userId);
        if (!isMember) {
          return res.status(403).json({
            success: false,
            message: 'Access denied - not a member of this room'
          });
        }

        // Check if parent message exists and is in the same room
        if (parentMessageId) {
          const parentMessage = await Message.findById(parentMessageId);
          if (!parentMessage || parentMessage.room_id !== parseInt(roomId)) {
            return res.status(400).json({
              success: false,
              message: 'Invalid parent message'
            });
          }
        }
      } else if (conversationId) {
        // Verify conversation exists and user is participant
        const isParticipant = await User.isConversationParticipant(req.userId, conversationId);
        if (!isParticipant) {
          return res.status(403).json({
            success: false,
            message: 'Access denied - not a participant in this conversation'
          });
        }

        // Check if parent message exists and is in the same conversation
        if (parentMessageId) {
          const parentMessage = await Message.findById(parentMessageId);
          if (!parentMessage || parentMessage.conversation_id !== parseInt(conversationId)) {
            return res.status(400).json({
              success: false,
              message: 'Invalid parent message'
            });
          }
        }
      }

      // Create message
      const newMessage = await Message.create({
        content: content.trim(),
        senderId: req.userId,
        roomId: roomId ? parseInt(roomId) : null,
        conversationId: conversationId ? parseInt(conversationId) : null,
        messageType,
        parentMessageId: parentMessageId ? parseInt(parentMessageId) : null
      });

      // Process mentions (@mentions)
      const mentionRegex = /@(\w+)/g;
      const mentions = [];
      let match;

      while ((match = mentionRegex.exec(content)) !== null) {
        const username = match[1];
        const mentionedUser = await User.findByUsername(username);
        
        if (mentionedUser) {
          await Message.addMention(newMessage.id, mentionedUser.id);
          mentions.push({
            username: mentionedUser.username,
            displayName: mentionedUser.displayName,
            userId: mentionedUser.id
          });
        }
      }

      // Update room's last read timestamp for sender
      if (roomId) {
        await Room.updateLastRead(roomId, req.userId);
      }

      res.status(201).json({
        success: true,
        message: 'Message sent successfully',
        data: {
          message: newMessage,
          mentions
        }
      });
    } catch (error) {
      console.error('Send message error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to send message'
      });
    }
  }

  // Get messages for room
  static async getRoomMessages(req, res) {
    try {
      const { id: roomId } = req.params;
      const { limit = 50, offset = 0, before } = req.query;

      // Verify room exists
      const room = await Room.findById(roomId);
      if (!room) {
        return res.status(404).json({
          success: false,
          message: 'Room not found'
        });
      }

      // Check if user is member (for private rooms) or if room is public
      if (room.is_private) {
        const isMember = await Room.isMember(roomId, req.userId);
        if (!isMember) {
          return res.status(403).json({
            success: false,
            message: 'Access denied - not a member of this private room'
          });
        }
      }

      const messages = await Message.getRoomMessages(
        roomId,
        Math.min(parseInt(limit), 100), // Max 100 messages
        Math.max(parseInt(offset), 0),   // Min 0 offset
        before
      );

      res.json({
        success: true,
        data: {
          messages,
          limit: parseInt(limit),
          offset: parseInt(offset),
          before: before || null
        }
      });
    } catch (error) {
      console.error('Get room messages error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch room messages'
      });
    }
  }

  // Get messages for conversation
  static async getConversationMessages(req, res) {
    try {
      const { id: conversationId } = req.params;
      const { limit = 50, offset = 0, before } = req.query;

      // Verify user is participant
      const isParticipant = await User.isConversationParticipant(req.userId, conversationId);
      if (!isParticipant) {
        return res.status(403).json({
          success: false,
          message: 'Access denied - not a participant in this conversation'
        });
      }

      const messages = await Message.getConversationMessages(
        conversationId,
        Math.min(parseInt(limit), 100), // Max 100 messages
        Math.max(parseInt(offset), 0),   // Min 0 offset
        before
      );

      res.json({
        success: true,
        data: {
          messages,
          limit: parseInt(limit),
          offset: parseInt(offset),
          before: before || null
        }
      });
    } catch (error) {
      console.error('Get conversation messages error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch conversation messages'
      });
    }
  }

  // Get message by ID
  static async getMessage(req, res) {
    try {
      const { id } = req.params;

      const message = await Message.getMessageWithMentions(id);
      if (!message) {
        return res.status(404).json({
          success: false,
          message: 'Message not found'
        });
      }

      // Check permissions
      if (message.room_id) {
        const room = await Room.findById(message.room_id);
        if (room.is_private) {
          const isMember = await Room.isMember(message.room_id, req.userId);
          if (!isMember) {
            return res.status(403).json({
              success: false,
              message: 'Access denied - not a member of this private room'
            });
          }
        }
      } else if (message.conversation_id) {
        const isParticipant = await User.isConversationParticipant(req.userId, message.conversation_id);
        if (!isParticipant) {
          return res.status(403).json({
            success: false,
            message: 'Access denied - not a participant in this conversation'
          });
        }
      }

      res.json({
        success: true,
        data: {
          message
        }
      });
    } catch (error) {
      console.error('Get message error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch message'
      });
    }
  }

  // Edit message
  static async editMessage(req, res) {
    try {
      const { id } = req.params;
      const { content } = req.body;

      // Validate input
      if (!content || content.trim().length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Message content is required'
        });
      }

      if (content.length > 4000) {
        return res.status(400).json({
          success: false,
          message: 'Message content cannot exceed 4000 characters'
        });
      }

      // Check if message exists and user can modify it
      const canModify = await Message.canModify(id, req.userId);
      if (!canModify) {
        return res.status(403).json({
          success: false,
          message: 'Access denied - cannot edit this message'
        });
      }

      const updatedMessage = await Message.update(id, { content: content.trim() });

      res.json({
        success: true,
        message: 'Message updated successfully',
        data: {
          message: updatedMessage
        }
      });
    } catch (error) {
      console.error('Edit message error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to edit message'
      });
    }
  }

  // Delete message
  static async deleteMessage(req, res) {
    try {
      const { id } = req.params;

      // Check if message exists and user can modify it
      const canModify = await Message.canModify(id, req.userId);
      if (!canModify) {
        return res.status(403).json({
          success: false,
          message: 'Access denied - cannot delete this message'
        });
      }

      await Message.delete(id);

      res.json({
        success: true,
        message: 'Message deleted successfully'
      });
    } catch (error) {
      console.error('Delete message error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to delete message'
      });
    }
  }

  // Get message replies
  static async getMessageReplies(req, res) {
    try {
      const { id } = req.params;
      const { limit = 20, offset = 0 } = req.query;

      // Check if parent message exists
      const parentMessage = await Message.findById(id);
      if (!parentMessage) {
        return res.status(404).json({
          success: false,
          message: 'Message not found'
        });
      }

      // Check permissions for parent message
      if (parentMessage.room_id) {
        const room = await Room.findById(parentMessage.room_id);
        if (room.is_private) {
          const isMember = await Room.isMember(parentMessage.room_id, req.userId);
          if (!isMember) {
            return res.status(403).json({
              success: false,
              message: 'Access denied - not a member of this private room'
            });
          }
        }
      } else if (parentMessage.conversation_id) {
        const isParticipant = await User.isConversationParticipant(req.userId, parentMessage.conversation_id);
        if (!isParticipant) {
          return res.status(403).json({
            success: false,
            message: 'Access denied - not a participant in this conversation'
          });
        }
      }

      const replies = await Message.getReplies(
        id,
        Math.min(parseInt(limit), 50), // Max 50 replies
        Math.max(parseInt(offset), 0)   // Min 0 offset
      );

      res.json({
        success: true,
        data: {
          replies,
          limit: parseInt(limit),
          offset: parseInt(offset)
        }
      });
    } catch (error) {
      console.error('Get message replies error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch message replies'
      });
    }
  }

  // Search messages
  static async searchMessages(req, res) {
    try {
      const { q: query, roomId, conversationId, limit = 20, offset = 0 } = req.query;

      if (!query || query.trim().length < 2) {
        return res.status(400).json({
          success: false,
          message: 'Search query must be at least 2 characters long'
        });
      }

      // Validate context
      if (roomId && conversationId) {
        return res.status(400).json({
          success: false,
          message: 'Cannot specify both roomId and conversationId'
        });
      }

      // Check permissions if context is specified
      if (roomId) {
        const room = await Room.findById(roomId);
        if (!room) {
          return res.status(404).json({
            success: false,
            message: 'Room not found'
          });
        }

        if (room.is_private) {
          const isMember = await Room.isMember(roomId, req.userId);
          if (!isMember) {
            return res.status(403).json({
              success: false,
              message: 'Access denied - not a member of this private room'
            });
          }
        }
      } else if (conversationId) {
        const isParticipant = await User.isConversationParticipant(req.userId, conversationId);
        if (!isParticipant) {
          return res.status(403).json({
            success: false,
            message: 'Access denied - not a participant in this conversation'
          });
        }
      }

      const messages = await Message.search(
        query.trim(),
        roomId ? parseInt(roomId) : null,
        conversationId ? parseInt(conversationId) : null,
        Math.min(parseInt(limit), 50), // Max 50 results
        Math.max(parseInt(offset), 0)   // Min 0 offset
      );

      res.json({
        success: true,
        data: {
          messages,
          query: query.trim(),
          roomId: roomId || null,
          conversationId: conversationId || null,
          limit: parseInt(limit),
          offset: parseInt(offset)
        }
      });
    } catch (error) {
      console.error('Search messages error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to search messages'
      });
    }
  }

  // Get unread mentions
  static async getUnreadMentions(req, res) {
    try {
      const { limit = 20 } = req.query;

      const mentions = await Message.getUnreadMentions(
        req.userId,
        Math.min(parseInt(limit), 50) // Max 50 mentions
      );

      res.json({
        success: true,
        data: {
          mentions,
          limit: parseInt(limit)
        }
      });
    } catch (error) {
      console.error('Get unread mentions error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch unread mentions'
      });
    }
  }

  // Mark mention as read
  static async markMentionRead(req, res) {
    try {
      const { messageId } = req.params;

      // Check if mention exists for this user
      const mention = await database.get(
        'SELECT id FROM message_mentions WHERE message_id = ? AND mentioned_user_id = ?',
        [messageId, req.userId]
      );

      if (!mention) {
        return res.status(404).json({
          success: false,
          message: 'Mention not found'
        });
      }

      await Message.markMentionRead(messageId, req.userId);

      res.json({
        success: true,
        message: 'Mention marked as read'
      });
    } catch (error) {
      console.error('Mark mention read error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to mark mention as read'
      });
    }
  }
}

module.exports = MessageController;

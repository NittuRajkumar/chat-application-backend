const database = require('../config/database');

class Message {
  // Create new message
  static async create(messageData) {
    try {
      const { content, senderId, roomId = null, conversationId = null, messageType = 'text', parentMessageId = null } = messageData;
      
      const result = await database.run(
        'INSERT INTO messages (content, sender_id, room_id, conversation_id, message_type, parent_message_id) VALUES (?, ?, ?, ?, ?, ?)',
        [content, senderId, roomId, conversationId, messageType, parentMessageId]
      );
      
      return await this.findById(result.id);
    } catch (error) {
      throw new Error('Error creating message');
    }
  }

  // Find message by ID
  static async findById(id) {
    try {
      const message = await database.get(
        `SELECT m.*, u.username, u.display_name, u.avatar_url,
         CASE 
           WHEN m.room_id IS NOT NULL THEN r.name as room_name
           WHEN m.conversation_id IS NOT NULL THEN 
             CASE 
               WHEN c.user1_id = m.sender_id THEN u2.display_name
               ELSE u1.display_name
             END as conversation_name
         END as context_name
         FROM messages m
         JOIN users u ON m.sender_id = u.id
         LEFT JOIN rooms r ON m.room_id = r.id
         LEFT JOIN conversations c ON m.conversation_id = c.id
         LEFT JOIN users u1 ON c.user1_id = u1.id
         LEFT JOIN users u2 ON c.user2_id = u2.id
         WHERE m.id = ? AND m.is_deleted = 0`,
        [id]
      );
      return message;
    } catch (error) {
      throw new Error('Error finding message by ID');
    }
  }

  // Get messages for room with pagination
  static async getRoomMessages(roomId, limit = 50, offset = 0, before = null) {
    try {
      let query = `
        SELECT m.*, u.username, u.display_name, u.avatar_url
        FROM messages m
        JOIN users u ON m.sender_id = u.id
        WHERE m.room_id = ? AND m.is_deleted = 0
      `;
      const params = [roomId];

      if (before) {
        query += ' AND m.created_at < ?';
        params.push(before);
      }

      query += ' ORDER BY m.created_at DESC LIMIT ? OFFSET ?';
      params.push(limit, offset);

      const messages = await database.all(query, params);
      return messages.reverse(); // Return in chronological order
    } catch (error) {
      throw new Error('Error fetching room messages');
    }
  }

  // Get messages for conversation with pagination
  static async getConversationMessages(conversationId, limit = 50, offset = 0, before = null) {
    try {
      let query = `
        SELECT m.*, u.username, u.display_name, u.avatar_url
        FROM messages m
        JOIN users u ON m.sender_id = u.id
        WHERE m.conversation_id = ? AND m.is_deleted = 0
      `;
      const params = [conversationId];

      if (before) {
        query += ' AND m.created_at < ?';
        params.push(before);
      }

      query += ' ORDER BY m.created_at DESC LIMIT ? OFFSET ?';
      params.push(limit, offset);

      const messages = await database.all(query, params);
      return messages.reverse(); // Return in chronological order
    } catch (error) {
      throw new Error('Error fetching conversation messages');
    }
  }

  // Update message
  static async update(id, updates) {
    try {
      const { content } = updates;
      
      await database.run(
        'UPDATE messages SET content = ?, is_edited = 1, edited_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND is_deleted = 0',
        [content, id]
      );
      
      return await this.findById(id);
    } catch (error) {
      throw new Error('Error updating message');
    }
  }

  // Delete message (soft delete)
  static async delete(id) {
    try {
      await database.run(
        'UPDATE messages SET is_deleted = 1, deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [id]
      );
      return true;
    } catch (error) {
      throw new Error('Error deleting message');
    }
  }

  // Get message replies (threaded messages)
  static async getReplies(parentMessageId, limit = 20, offset = 0) {
    try {
      const replies = await database.all(
        `SELECT m.*, u.username, u.display_name, u.avatar_url
         FROM messages m
         JOIN users u ON m.sender_id = u.id
         WHERE m.parent_message_id = ? AND m.is_deleted = 0
         ORDER BY m.created_at ASC
         LIMIT ? OFFSET ?`,
        [parentMessageId, limit, offset]
      );
      return replies;
    } catch (error) {
      throw new Error('Error fetching message replies');
    }
  }

  // Search messages
  static async search(query, roomId = null, conversationId = null, limit = 20, offset = 0) {
    try {
      let sql = `
        SELECT m.*, u.username, u.display_name, u.avatar_url,
         CASE 
           WHEN m.room_id IS NOT NULL THEN r.name as room_name
           WHEN m.conversation_id IS NOT NULL THEN 
             CASE 
               WHEN c.user1_id = m.sender_id THEN u2.display_name
               ELSE u1.display_name
             END as conversation_name
         END as context_name
        FROM messages m
        JOIN users u ON m.sender_id = u.id
        LEFT JOIN rooms r ON m.room_id = r.id
        LEFT JOIN conversations c ON m.conversation_id = c.id
        LEFT JOIN users u1 ON c.user1_id = u1.id
        LEFT JOIN users u2 ON c.user2_id = u2.id
        WHERE m.is_deleted = 0 AND m.content LIKE ?
      `;
      const params = [`%${query}%`];

      if (roomId) {
        sql += ' AND m.room_id = ?';
        params.push(roomId);
      }

      if (conversationId) {
        sql += ' AND m.conversation_id = ?';
        params.push(conversationId);
      }

      sql += ' ORDER BY m.created_at DESC LIMIT ? OFFSET ?';
      params.push(limit, offset);

      const messages = await database.all(sql, params);
      return messages;
    } catch (error) {
      throw new Error('Error searching messages');
    }
  }

  // Get message statistics
  static async getStats(roomId = null, conversationId = null) {
    try {
      let sql = `
        SELECT 
          COUNT(*) as total_messages,
          COUNT(DISTINCT sender_id) as unique_senders,
          MIN(created_at) as first_message,
          MAX(created_at) as last_message
        FROM messages 
        WHERE is_deleted = 0
      `;
      const params = [];

      if (roomId) {
        sql += ' AND room_id = ?';
        params.push(roomId);
      }

      if (conversationId) {
        sql += ' AND conversation_id = ?';
        params.push(conversationId);
      }

      const stats = await database.get(sql, params);
      return stats;
    } catch (error) {
      throw new Error('Error fetching message statistics');
    }
  }

  // Get unread message count for user in room
  static async getUnreadCount(roomId, userId, lastReadAt) {
    try {
      const count = await database.get(
        `SELECT COUNT(*) as count
         FROM messages 
         WHERE room_id = ? AND sender_id != ? AND created_at > ? AND is_deleted = 0`,
        [roomId, userId, lastReadAt]
      );
      return count.count;
    } catch (error) {
      throw new Error('Error fetching unread count');
    }
  }

  // Get recent messages for multiple rooms/conversations
  static async getRecentMessages(contexts, limit = 10) {
    try {
      if (!contexts || contexts.length === 0) {
        return [];
      }

      const roomConditions = contexts.filter(c => c.type === 'room').map(c => c.id);
      const conversationConditions = contexts.filter(c => c.type === 'conversation').map(c => c.id);

      let sql = `
        SELECT m.*, u.username, u.display_name, u.avatar_url,
         CASE 
           WHEN m.room_id IS NOT NULL THEN 'room' as context_type
           WHEN m.conversation_id IS NOT NULL THEN 'conversation' as context_type
         END as context_type,
         CASE 
           WHEN m.room_id IS NOT NULL THEN r.name as context_name
           WHEN m.conversation_id IS NOT NULL THEN 
             CASE 
               WHEN c.user1_id = m.sender_id THEN u2.display_name
               ELSE u1.display_name
             END as context_name
         END as context_name
        FROM messages m
        JOIN users u ON m.sender_id = u.id
        LEFT JOIN rooms r ON m.room_id = r.id
        LEFT JOIN conversations c ON m.conversation_id = c.id
        LEFT JOIN users u1 ON c.user1_id = u1.id
        LEFT JOIN users u2 ON c.user2_id = u2.id
        WHERE m.is_deleted = 0 AND (
      `;

      const params = [];
      const conditions = [];

      if (roomConditions.length > 0) {
        conditions.push(`m.room_id IN (${roomConditions.map(() => '?').join(',')})`);
        params.push(...roomConditions);
      }

      if (conversationConditions.length > 0) {
        conditions.push(`m.conversation_id IN (${conversationConditions.map(() => '?').join(',')})`);
        params.push(...conversationConditions);
      }

      sql += conditions.join(' OR ') + ') ORDER BY m.created_at DESC LIMIT ?';
      params.push(limit);

      const messages = await database.all(sql, params);
      return messages;
    } catch (error) {
      throw new Error('Error fetching recent messages');
    }
  }

  // Check if user can edit/delete message
  static async canModify(messageId, userId) {
    try {
      const message = await database.get(
        'SELECT sender_id, room_id, conversation_id FROM messages WHERE id = ? AND is_deleted = 0',
        [messageId]
      );

      if (!message) {
        return false;
      }

      // User can edit their own messages
      if (message.sender_id === userId) {
        return true;
      }

      // Check if user is admin/moderator in room
      if (message.room_id) {
        const member = await database.get(
          'SELECT role FROM room_members WHERE room_id = ? AND user_id = ? AND is_active = 1',
          [message.room_id, userId]
        );
        return member && (member.role === 'admin' || member.role === 'moderator');
      }

      return false;
    } catch (error) {
      throw new Error('Error checking modification permissions');
    }
  }

  // Get message with mentions
  static async getMessageWithMentions(messageId) {
    try {
      const message = await this.findById(messageId);
      
      if (!message) {
        return null;
      }

      const mentions = await database.all(
        `SELECT mm.*, u.username, u.display_name
         FROM message_mentions mm
         JOIN users u ON mm.mentioned_user_id = u.id
         WHERE mm.message_id = ?`,
        [messageId]
      );

      return { ...message, mentions };
    } catch (error) {
      throw new Error('Error fetching message with mentions');
    }
  }

  // Add mention to message
  static async addMention(messageId, mentionedUserId) {
    try {
      await database.run(
        'INSERT OR IGNORE INTO message_mentions (message_id, mentioned_user_id) VALUES (?, ?)',
        [messageId, mentionedUserId]
      );
      return true;
    } catch (error) {
      throw new Error('Error adding mention');
    }
  }

  // Mark mention as read
  static async markMentionRead(messageId, userId) {
    try {
      await database.run(
        'UPDATE message_mentions SET is_read = 1, read_at = CURRENT_TIMESTAMP WHERE message_id = ? AND mentioned_user_id = ?',
        [messageId, userId]
      );
      return true;
    } catch (error) {
      throw new Error('Error marking mention as read');
    }
  }

  // Get unread mentions for user
  static async getUnreadMentions(userId, limit = 20) {
    try {
      const mentions = await database.all(
        `SELECT mm.*, m.content, m.created_at, m.room_id, m.conversation_id,
         u.username as sender_username, u.display_name as sender_display_name,
         CASE 
           WHEN m.room_id IS NOT NULL THEN r.name as context_name
           WHEN m.conversation_id IS NOT NULL THEN 
             CASE 
               WHEN c.user1_id = m.sender_id THEN u2.display_name
               ELSE u1.display_name
             END as context_name
         END as context_name
         FROM message_mentions mm
         JOIN messages m ON mm.message_id = m.id
         JOIN users u ON m.sender_id = u.id
         LEFT JOIN rooms r ON m.room_id = r.id
         LEFT JOIN conversations c ON m.conversation_id = c.id
         LEFT JOIN users u1 ON c.user1_id = u1.id
         LEFT JOIN users u2 ON c.user2_id = u2.id
         WHERE mm.mentioned_user_id = ? AND mm.is_read = 0 AND m.is_deleted = 0
         ORDER BY m.created_at DESC
         LIMIT ?`,
        [userId, limit]
      );
      return mentions;
    } catch (error) {
      throw new Error('Error fetching unread mentions');
    }
  }
}

module.exports = Message;

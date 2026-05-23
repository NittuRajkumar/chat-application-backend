const database = require('../config/database');
const AuthUtils = require('../utils/auth');

class User {
  // Find user by ID
  static async findById(id) {
    try {
      const user = await database.get(
        'SELECT * FROM users WHERE id = ? AND is_active = 1',
        [id]
      );
      return user ? AuthUtils.sanitizeUser(user) : null;
    } catch (error) {
      throw new Error('Error finding user by ID');
    }
  }

  // Find user by username
  static async findByUsername(username) {
    try {
      const user = await database.get(
        'SELECT * FROM users WHERE username = ? AND is_active = 1',
        [username]
      );
      return user ? AuthUtils.sanitizeUser(user) : null;
    } catch (error) {
      throw new Error('Error finding user by username');
    }
  }

  // Find user by email
  static async findByEmail(email) {
    try {
      const user = await database.get(
        'SELECT * FROM users WHERE email = ? AND is_active = 1',
        [email]
      );
      return user ? AuthUtils.sanitizeUser(user) : null;
    } catch (error) {
      throw new Error('Error finding user by email');
    }
  }

  // Find user by username or email
  static async findByUsernameOrEmail(identifier) {
    try {
      const user = await database.get(
        'SELECT * FROM users WHERE (username = ? OR email = ?) AND is_active = 1',
        [identifier, identifier]
      );
      return user ? AuthUtils.sanitizeUser(user) : null;
    } catch (error) {
      throw new Error('Error finding user by username or email');
    }
  }

  // Create new user
  static async create(userData) {
    try {
      return await AuthUtils.createUser(userData);
    } catch (error) {
      throw error;
    }
  }

  // Authenticate user
  static async authenticate(username, password) {
    try {
      return await AuthUtils.authenticateUser(username, password);
    } catch (error) {
      throw error;
    }
  }

  // Update user profile
  static async updateProfile(id, updates) {
    try {
      return await AuthUtils.updateUserProfile(id, updates);
    } catch (error) {
      throw error;
    }
  }

  // Update user status
  static async updateStatus(id, status) {
    try {
      await AuthUtils.updateUserStatus(id, status);
      return await this.findById(id);
    } catch (error) {
      throw error;
    }
  }

  // Change password
  static async changePassword(id, currentPassword, newPassword) {
    try {
      return await AuthUtils.changePassword(id, currentPassword, newPassword);
    } catch (error) {
      throw error;
    }
  }

  // Get online users
  static async getOnlineUsers() {
    try {
      const users = await database.all(
        'SELECT id, username, display_name, avatar_url, status, last_seen FROM users WHERE status = "online" AND is_active = 1 ORDER BY display_name'
      );
      return users;
    } catch (error) {
      throw new Error('Error fetching online users');
    }
  }

  // Search users
  static async search(query, limit = 20, offset = 0) {
    try {
      const users = await database.all(
        `SELECT id, username, display_name, avatar_url, status, last_seen 
         FROM users 
         WHERE is_active = 1 AND (username LIKE ? OR display_name LIKE ?)
         ORDER BY display_name
         LIMIT ? OFFSET ?`,
        [`%${query}%`, `%${query}%`, limit, offset]
      );
      return users;
    } catch (error) {
      throw new Error('Error searching users');
    }
  }

  // Get users by IDs
  static async findByIds(ids) {
    try {
      if (!ids || ids.length === 0) {
        return [];
      }
      
      const placeholders = ids.map(() => '?').join(',');
      const users = await database.all(
        `SELECT id, username, display_name, avatar_url, status, last_seen 
         FROM users 
         WHERE id IN (${placeholders}) AND is_active = 1
         ORDER BY display_name`,
        ids
      );
      return users;
    } catch (error) {
      throw new Error('Error fetching users by IDs');
    }
  }

  // Get user statistics
  static async getStats(id) {
    try {
      const stats = await database.get(
        `SELECT 
          (SELECT COUNT(*) FROM room_members WHERE user_id = ? AND is_active = 1) as room_count,
          (SELECT COUNT(*) FROM conversations WHERE user1_id = ? OR user2_id = ?) as conversation_count,
          (SELECT COUNT(*) FROM messages WHERE sender_id = ? AND is_deleted = 0) as message_count,
          (SELECT COUNT(*) FROM message_reads WHERE user_id = ?) as read_count`,
        [id, id, id, id, id]
      );
      return stats;
    } catch (error) {
      throw new Error('Error fetching user statistics');
    }
  }

  // Deactivate user (soft delete)
  static async deactivate(id) {
    try {
      await database.run(
        'UPDATE users SET is_active = 0, status = "offline", updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [id]
      );
      return true;
    } catch (error) {
      throw new Error('Error deactivating user');
    }
  }

  // Get user's rooms
  static async getRooms(id) {
    try {
      const rooms = await database.all(
        `SELECT r.*, rm.role, rm.joined_at, rm.last_read_at
         FROM rooms r
         JOIN room_members rm ON r.id = rm.room_id
         WHERE rm.user_id = ? AND rm.is_active = 1 AND r.is_active = 1
         ORDER BY r.updated_at DESC`,
        [id]
      );
      return rooms;
    } catch (error) {
      throw new Error('Error fetching user rooms');
    }
  }

  // Get user's conversations
  static async getConversations(id) {
    try {
      const conversations = await database.all(
        `SELECT c.*, 
          CASE 
            WHEN c.user1_id = ? THEN u2.username
            ELSE u1.username
          END as other_username,
          CASE 
            WHEN c.user1_id = ? THEN u2.display_name
            ELSE u1.display_name
          END as other_display_name,
          CASE 
            WHEN c.user1_id = ? THEN u2.avatar_url
            ELSE u1.avatar_url
          END as other_avatar_url,
          CASE 
            WHEN c.user1_id = ? THEN u2.status
            ELSE u1.status
          END as other_status,
          (SELECT content FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message,
          (SELECT created_at FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) as last_message_time
         FROM conversations c
         LEFT JOIN users u1 ON c.user1_id = u1.id
         LEFT JOIN users u2 ON c.user2_id = u2.id
         WHERE (c.user1_id = ? OR c.user2_id = ?)
         ORDER BY c.updated_at DESC`,
        [id, id, id, id, id, id]
      );
      return conversations;
    } catch (error) {
      throw new Error('Error fetching user conversations');
    }
  }

  // Check if user is member of room
  static async isRoomMember(userId, roomId) {
    try {
      const member = await database.get(
        'SELECT id FROM room_members WHERE user_id = ? AND room_id = ? AND is_active = 1',
        [userId, roomId]
      );
      return !!member;
    } catch (error) {
      throw new Error('Error checking room membership');
    }
  }

  // Check if user is participant in conversation
  static async isConversationParticipant(userId, conversationId) {
    try {
      const participant = await database.get(
        'SELECT id FROM conversations WHERE id = ? AND (user1_id = ? OR user2_id = ?)',
        [conversationId, userId, userId]
      );
      return !!participant;
    } catch (error) {
      throw new Error('Error checking conversation participation');
    }
  }

  // Get user's role in room
  static async getRoomRole(userId, roomId) {
    try {
      const member = await database.get(
        'SELECT role FROM room_members WHERE user_id = ? AND room_id = ? AND is_active = 1',
        [userId, roomId]
      );
      return member ? member.role : null;
    } catch (error) {
      throw new Error('Error fetching room role');
    }
  }
}

module.exports = User;

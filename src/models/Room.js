const database = require('../config/database');

class Room {
  // Create new room
  static async create(roomData) {
    try {
      const { name, description, creatorId, isPrivate = false, maxMembers = 100 } = roomData;
      
      const result = await database.run(
        'INSERT INTO rooms (name, description, creator_id, is_private, max_members) VALUES (?, ?, ?, ?, ?)',
        [name, description, creatorId, isPrivate, maxMembers]
      );
      
      // Add creator as admin member
      await database.run(
        'INSERT INTO room_members (room_id, user_id, role) VALUES (?, ?, ?)',
        [result.id, creatorId, 'admin']
      );
      
      return await this.findById(result.id);
    } catch (error) {
      if (error.message.includes('UNIQUE constraint failed')) {
        throw new Error('Room name already exists');
      }
      throw new Error('Error creating room');
    }
  }

  // Find room by ID
  static async findById(id) {
    try {
      const room = await database.get(
        `SELECT r.*, u.username as creator_username, u.display_name as creator_display_name,
         (SELECT COUNT(*) FROM room_members WHERE room_id = r.id AND is_active = 1) as member_count
         FROM rooms r
         LEFT JOIN users u ON r.creator_id = u.id
         WHERE r.id = ? AND r.is_active = 1`,
        [id]
      );
      return room;
    } catch (error) {
      throw new Error('Error finding room by ID');
    }
  }

  // Find room by name
  static async findByName(name) {
    try {
      const room = await database.get(
        'SELECT * FROM rooms WHERE name = ? AND is_active = 1',
        [name]
      );
      return room;
    } catch (error) {
      throw new Error('Error finding room by name');
    }
  }

  // Get all rooms with pagination
  static async findAll(limit = 20, offset = 0) {
    try {
      const rooms = await database.all(
        `SELECT r.*, u.username as creator_username, u.display_name as creator_display_name,
         (SELECT COUNT(*) FROM room_members WHERE room_id = r.id AND is_active = 1) as member_count
         FROM rooms r
         LEFT JOIN users u ON r.creator_id = u.id
         WHERE r.is_active = 1 AND r.is_private = 0
         ORDER BY r.created_at DESC
         LIMIT ? OFFSET ?`,
        [limit, offset]
      );
      return rooms;
    } catch (error) {
      throw new Error('Error fetching rooms');
    }
  }

  // Search rooms
  static async search(query, limit = 20, offset = 0) {
    try {
      const rooms = await database.all(
        `SELECT r.*, u.username as creator_username, u.display_name as creator_display_name,
         (SELECT COUNT(*) FROM room_members WHERE room_id = r.id AND is_active = 1) as member_count
         FROM rooms r
         LEFT JOIN users u ON r.creator_id = u.id
         WHERE r.is_active = 1 AND r.is_private = 0 AND (r.name LIKE ? OR r.description LIKE ?)
         ORDER BY r.created_at DESC
         LIMIT ? OFFSET ?`,
        [`%${query}%`, `%${query}%`, limit, offset]
      );
      return rooms;
    } catch (error) {
      throw new Error('Error searching rooms');
    }
  }

  // Update room
  static async update(id, updates) {
    try {
      const allowedFields = ['name', 'description', 'is_private', 'max_members'];
      const updateFields = [];
      const updateValues = [];
      
      for (const field of allowedFields) {
        if (updates[field] !== undefined) {
          updateFields.push(`${field} = ?`);
          updateValues.push(updates[field]);
        }
      }
      
      if (updateFields.length === 0) {
        throw new Error('No valid fields to update');
      }
      
      updateValues.push(id);
      
      await database.run(
        `UPDATE rooms SET ${updateFields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        updateValues
      );
      
      return await this.findById(id);
    } catch (error) {
      if (error.message.includes('UNIQUE constraint failed')) {
        throw new Error('Room name already exists');
      }
      throw new Error('Error updating room');
    }
  }

  // Delete room (soft delete)
  static async delete(id) {
    try {
      await database.run(
        'UPDATE rooms SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [id]
      );
      
      // Remove all members
      await database.run(
        'UPDATE room_members SET is_active = 0 WHERE room_id = ?',
        [id]
      );
      
      return true;
    } catch (error) {
      throw new Error('Error deleting room');
    }
  }

  // Get room members
  static async getMembers(roomId) {
    try {
      const members = await database.all(
        `SELECT rm.*, u.username, u.display_name, u.avatar_url, u.status
         FROM room_members rm
         JOIN users u ON rm.user_id = u.id
         WHERE rm.room_id = ? AND rm.is_active = 1 AND u.is_active = 1
         ORDER BY rm.role DESC, u.display_name`,
        [roomId]
      );
      return members;
    } catch (error) {
      throw new Error('Error fetching room members');
    }
  }

  // Add member to room
  static async addMember(roomId, userId, role = 'member') {
    try {
      // Check if user is already a member
      const existingMember = await database.get(
        'SELECT id FROM room_members WHERE room_id = ? AND user_id = ?',
        [roomId, userId]
      );
      
      if (existingMember) {
        // Reactivate existing member
        await database.run(
          'UPDATE room_members SET is_active = 1, role = ?, joined_at = CURRENT_TIMESTAMP WHERE id = ?',
          [role, existingMember.id]
        );
      } else {
        // Add new member
        await database.run(
          'INSERT INTO room_members (room_id, user_id, role) VALUES (?, ?, ?)',
          [roomId, userId, role]
        );
      }
      
      return await this.getMemberInfo(roomId, userId);
    } catch (error) {
      throw new Error('Error adding member to room');
    }
  }

  // Remove member from room
  static async removeMember(roomId, userId) {
    try {
      await database.run(
        'UPDATE room_members SET is_active = 0 WHERE room_id = ? AND user_id = ?',
        [roomId, userId]
      );
      return true;
    } catch (error) {
      throw new Error('Error removing member from room');
    }
  }

  // Update member role
  static async updateMemberRole(roomId, userId, role) {
    try {
      await database.run(
        'UPDATE room_members SET role = ? WHERE room_id = ? AND user_id = ? AND is_active = 1',
        [role, roomId, userId]
      );
      return await this.getMemberInfo(roomId, userId);
    } catch (error) {
      throw new Error('Error updating member role');
    }
  }

  // Get member info
  static async getMemberInfo(roomId, userId) {
    try {
      const member = await database.get(
        `SELECT rm.*, u.username, u.display_name, u.avatar_url, u.status
         FROM room_members rm
         JOIN users u ON rm.user_id = u.id
         WHERE rm.room_id = ? AND rm.user_id = ? AND rm.is_active = 1`,
        [roomId, userId]
      );
      return member;
    } catch (error) {
      throw new Error('Error fetching member info');
    }
  }

  // Check if user is member of room
  static async isMember(roomId, userId) {
    try {
      const member = await database.get(
        'SELECT id FROM room_members WHERE room_id = ? AND user_id = ? AND is_active = 1',
        [roomId, userId]
      );
      return !!member;
    } catch (error) {
      throw new Error('Error checking room membership');
    }
  }

  // Get user's role in room
  static async getUserRole(roomId, userId) {
    try {
      const member = await database.get(
        'SELECT role FROM room_members WHERE room_id = ? AND user_id = ? AND is_active = 1',
        [roomId, userId]
      );
      return member ? member.role : null;
    } catch (error) {
      throw new Error('Error fetching user role');
    }
  }

  // Update member's last read timestamp
  static async updateLastRead(roomId, userId) {
    try {
      await database.run(
        'UPDATE room_members SET last_read_at = CURRENT_TIMESTAMP WHERE room_id = ? AND user_id = ? AND is_active = 1',
        [roomId, userId]
      );
      return true;
    } catch (error) {
      throw new Error('Error updating last read timestamp');
    }
  }

  // Get room statistics
  static async getStats(roomId) {
    try {
      const stats = await database.get(
        `SELECT 
          (SELECT COUNT(*) FROM room_members WHERE room_id = ? AND is_active = 1) as member_count,
          (SELECT COUNT(*) FROM messages WHERE room_id = ? AND is_deleted = 0) as message_count,
          (SELECT MAX(created_at) FROM messages WHERE room_id = ? AND is_deleted = 0) as last_message_time`,
        [roomId, roomId, roomId]
      );
      return stats;
    } catch (error) {
      throw new Error('Error fetching room statistics');
    }
  }

  // Get rooms for user
  static async getUserRooms(userId, limit = 20, offset = 0) {
    try {
      const rooms = await database.all(
        `SELECT r.*, u.username as creator_username, u.display_name as creator_display_name,
         rm.role, rm.joined_at, rm.last_read_at,
         (SELECT COUNT(*) FROM room_members WHERE room_id = r.id AND is_active = 1) as member_count,
         (SELECT COUNT(*) FROM messages WHERE room_id = r.id AND created_at > COALESCE(rm.last_read_at, '1970-01-01') AND is_deleted = 0) as unread_count
         FROM rooms r
         JOIN room_members rm ON r.id = rm.room_id
         LEFT JOIN users u ON r.creator_id = u.id
         WHERE rm.user_id = ? AND rm.is_active = 1 AND r.is_active = 1
         ORDER BY r.updated_at DESC
         LIMIT ? OFFSET ?`,
        [userId, limit, offset]
      );
      return rooms;
    } catch (error) {
      throw new Error('Error fetching user rooms');
    }
  }
}

module.exports = Room;

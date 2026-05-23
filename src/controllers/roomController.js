const Room = require('../models/Room');
const User = require('../models/User');

class RoomController {
  // Create new room
  static async createRoom(req, res) {
    try {
      const { name, description, isPrivate = false, maxMembers = 100 } = req.body;

      // Validate input
      if (!name || name.trim().length < 3) {
        return res.status(400).json({
          success: false,
          message: 'Room name must be at least 3 characters long'
        });
      }

      if (name.length > 100) {
        return res.status(400).json({
          success: false,
          message: 'Room name cannot exceed 100 characters'
        });
      }

      if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
        return res.status(400).json({
          success: false,
          message: 'Room name can only contain letters, numbers, hyphens, and underscores'
        });
      }

      if (description && description.length > 500) {
        return res.status(400).json({
          success: false,
          message: 'Description cannot exceed 500 characters'
        });
      }

      if (maxMembers < 2 || maxMembers > 1000) {
        return res.status(400).json({
          success: false,
          message: 'Max members must be between 2 and 1000'
        });
      }

      // Check if room name already exists
      const existingRoom = await Room.findByName(name.trim());
      if (existingRoom) {
        return res.status(409).json({
          success: false,
          message: 'Room name already exists'
        });
      }

      // Create room
      const newRoom = await Room.create({
        name: name.trim(),
        description: description?.trim() || '',
        creatorId: req.userId,
        isPrivate,
        maxMembers
      });

      res.status(201).json({
        success: true,
        message: 'Room created successfully',
        data: {
          room: newRoom
        }
      });
    } catch (error) {
      console.error('Create room error:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to create room'
      });
    }
  }

  // Get all public rooms
  static async getAllRooms(req, res) {
    try {
      const { limit = 20, offset = 0 } = req.query;

      const rooms = await Room.findAll(
        Math.min(parseInt(limit), 50), // Max 50 results
        Math.max(parseInt(offset), 0)   // Min 0 offset
      );

      res.json({
        success: true,
        data: {
          rooms,
          limit: parseInt(limit),
          offset: parseInt(offset)
        }
      });
    } catch (error) {
      console.error('Get all rooms error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch rooms'
      });
    }
  }

  // Get room by ID
  static async getRoom(req, res) {
    try {
      const { id } = req.params;

      const room = await Room.findById(id);
      if (!room) {
        return res.status(404).json({
          success: false,
          message: 'Room not found'
        });
      }

      // Check if user is member (for private rooms) or if room is public
      if (room.is_private) {
        const isMember = await Room.isMember(id, req.userId);
        if (!isMember) {
          return res.status(403).json({
            success: false,
            message: 'Access denied - not a member of this private room'
          });
        }
      }

      // Get room members
      const members = await Room.getMembers(id);

      res.json({
        success: true,
        data: {
          room,
          members
        }
      });
    } catch (error) {
      console.error('Get room error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch room'
      });
    }
  }

  // Update room
  static async updateRoom(req, res) {
    try {
      const { id } = req.params;
      const { name, description, isPrivate, maxMembers } = req.body;

      // Check if room exists
      const room = await Room.findById(id);
      if (!room) {
        return res.status(404).json({
          success: false,
          message: 'Room not found'
        });
      }

      // Check if user is admin or creator
      const userRole = await Room.getUserRole(id, req.userId);
      if (userRole !== 'admin' && room.creator_id !== req.userId) {
        return res.status(403).json({
          success: false,
          message: 'Access denied - only admins can update rooms'
        });
      }

      // Validate updates
      const updates = {};
      if (name !== undefined) {
        if (name.trim().length < 3) {
          return res.status(400).json({
            success: false,
            message: 'Room name must be at least 3 characters long'
          });
        }
        if (name.length > 100) {
          return res.status(400).json({
            success: false,
            message: 'Room name cannot exceed 100 characters'
          });
        }
        if (!/^[a-zA-Z0-9_-]+$/.test(name)) {
          return res.status(400).json({
            success: false,
            message: 'Room name can only contain letters, numbers, hyphens, and underscores'
          });
        }
        updates.name = name.trim();
      }

      if (description !== undefined) {
        if (description.length > 500) {
          return res.status(400).json({
            success: false,
            message: 'Description cannot exceed 500 characters'
          });
        }
        updates.description = description.trim();
      }

      if (isPrivate !== undefined) {
        updates.is_private = isPrivate;
      }

      if (maxMembers !== undefined) {
        if (maxMembers < 2 || maxMembers > 1000) {
          return res.status(400).json({
            success: false,
            message: 'Max members must be between 2 and 1000'
          });
        }
        updates.max_members = maxMembers;
      }

      const updatedRoom = await Room.update(id, updates);

      res.json({
        success: true,
        message: 'Room updated successfully',
        data: {
          room: updatedRoom
        }
      });
    } catch (error) {
      console.error('Update room error:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to update room'
      });
    }
  }

  // Delete room
  static async deleteRoom(req, res) {
    try {
      const { id } = req.params;

      // Check if room exists
      const room = await Room.findById(id);
      if (!room) {
        return res.status(404).json({
          success: false,
          message: 'Room not found'
        });
      }

      // Check if user is creator or admin
      const userRole = await Room.getUserRole(id, req.userId);
      if (room.creator_id !== req.userId && userRole !== 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Access denied - only room creator or admins can delete rooms'
        });
      }

      await Room.delete(id);

      res.json({
        success: true,
        message: 'Room deleted successfully'
      });
    } catch (error) {
      console.error('Delete room error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to delete room'
      });
    }
  }

  // Join room
  static async joinRoom(req, res) {
    try {
      const { id } = req.params;

      // Check if room exists
      const room = await Room.findById(id);
      if (!room) {
        return res.status(404).json({
          success: false,
          message: 'Room not found'
        });
      }

      // Check if room is at capacity
      const stats = await Room.getStats(id);
      if (stats.member_count >= room.max_members) {
        return res.status(400).json({
          success: false,
          message: 'Room is at full capacity'
        });
      }

      // Check if user is already a member
      const isMember = await Room.isMember(id, req.userId);
      if (isMember) {
        return res.status(409).json({
          success: false,
          message: 'Already a member of this room'
        });
      }

      // Add user to room
      await Room.addMember(id, req.userId, 'member');

      const memberInfo = await Room.getMemberInfo(id, req.userId);

      res.status(201).json({
        success: true,
        message: 'Joined room successfully',
        data: {
          member: memberInfo
        }
      });
    } catch (error) {
      console.error('Join room error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to join room'
      });
    }
  }

  // Leave room
  static async leaveRoom(req, res) {
    try {
      const { id } = req.params;

      // Check if room exists
      const room = await Room.findById(id);
      if (!room) {
        return res.status(404).json({
          success: false,
          message: 'Room not found'
        });
      }

      // Check if user is a member
      const isMember = await Room.isMember(id, req.userId);
      if (!isMember) {
        return res.status(400).json({
          success: false,
          message: 'Not a member of this room'
        });
      }

      // Creator cannot leave their own room (they should delete it instead)
      if (room.creator_id === req.userId) {
        return res.status(400).json({
          success: false,
          message: 'Room creator cannot leave their own room. Delete the room instead.'
        });
      }

      await Room.removeMember(id, req.userId);

      res.json({
        success: true,
        message: 'Left room successfully'
      });
    } catch (error) {
      console.error('Leave room error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to leave room'
      });
    }
  }

  // Get room members
  static async getRoomMembers(req, res) {
    try {
      const { id } = req.params;

      // Check if room exists
      const room = await Room.findById(id);
      if (!room) {
        return res.status(404).json({
          success: false,
          message: 'Room not found'
        });
      }

      // Check if user is member (for private rooms) or if room is public
      if (room.is_private) {
        const isMember = await Room.isMember(id, req.userId);
        if (!isMember) {
          return res.status(403).json({
            success: false,
            message: 'Access denied - not a member of this private room'
          });
        }
      }

      const members = await Room.getMembers(id);

      res.json({
        success: true,
        data: {
          members
        }
      });
    } catch (error) {
      console.error('Get room members error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch room members'
      });
    }
  }

  // Remove member from room
  static async removeMember(req, res) {
    try {
      const { id, userId } = req.params;

      // Check if room exists
      const room = await Room.findById(id);
      if (!room) {
        return res.status(404).json({
          success: false,
          message: 'Room not found'
        });
      }

      // Check permissions
      const userRole = await Room.getUserRole(id, req.userId);
      const isCreator = room.creator_id === req.userId;
      const isAdmin = userRole === 'admin';
      const isModerator = userRole === 'moderator';

      // Can't remove creator or admins (except creator can remove admins)
      const targetUserRole = await Room.getUserRole(id, userId);
      const isTargetCreator = room.creator_id === parseInt(userId);
      const isTargetAdmin = targetUserRole === 'admin';

      if (!isCreator && !isAdmin) {
        return res.status(403).json({
          success: false,
          message: 'Access denied - only admins can remove members'
        });
      }

      if (isTargetCreator) {
        return res.status(400).json({
          success: false,
          message: 'Cannot remove room creator'
        });
      }

      if (isTargetAdmin && !isCreator) {
        return res.status(403).json({
          success: false,
          message: 'Only room creator can remove admins'
        });
      }

      // Moderators can only remove regular members
      if (isModerator && targetUserRole !== 'member') {
        return res.status(403).json({
          success: false,
          message: 'Moderators can only remove regular members'
        });
      }

      await Room.removeMember(id, parseInt(userId));

      res.json({
        success: true,
        message: 'Member removed successfully'
      });
    } catch (error) {
      console.error('Remove member error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to remove member'
      });
    }
  }

  // Update member role
  static async updateMemberRole(req, res) {
    try {
      const { id, userId } = req.params;
      const { role } = req.body;

      // Validate role
      const validRoles = ['member', 'moderator', 'admin'];
      if (!validRoles.includes(role)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid role. Must be one of: ' + validRoles.join(', ')
        });
      }

      // Check if room exists
      const room = await Room.findById(id);
      if (!room) {
        return res.status(404).json({
          success: false,
          message: 'Room not found'
        });
      }

      // Only creator can update roles
      if (room.creator_id !== req.userId) {
        return res.status(403).json({
          success: false,
          message: 'Access denied - only room creator can update roles'
        });
      }

      // Can't change creator's role
      if (room.creator_id === parseInt(userId)) {
        return res.status(400).json({
          success: false,
          message: 'Cannot change room creator\'s role'
        });
      }

      const updatedMember = await Room.updateMemberRole(id, parseInt(userId), role);

      res.json({
        success: true,
        message: 'Member role updated successfully',
        data: {
          member: updatedMember
        }
      });
    } catch (error) {
      console.error('Update member role error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to update member role'
      });
    }
  }

  // Search rooms
  static async searchRooms(req, res) {
    try {
      const { q: query, limit = 20, offset = 0 } = req.query;

      if (!query || query.trim().length < 2) {
        return res.status(400).json({
          success: false,
          message: 'Search query must be at least 2 characters long'
        });
      }

      const rooms = await Room.search(
        query.trim(),
        Math.min(parseInt(limit), 50), // Max 50 results
        Math.max(parseInt(offset), 0)   // Min 0 offset
      );

      res.json({
        success: true,
        data: {
          rooms,
          query: query.trim(),
          limit: parseInt(limit),
          offset: parseInt(offset)
        }
      });
    } catch (error) {
      console.error('Search rooms error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to search rooms'
      });
    }
  }

  // Get user's rooms
  static async getUserRooms(req, res) {
    try {
      const { limit = 20, offset = 0 } = req.query;

      const rooms = await Room.getUserRooms(
        req.userId,
        Math.min(parseInt(limit), 50), // Max 50 results
        Math.max(parseInt(offset), 0)   // Min 0 offset
      );

      res.json({
        success: true,
        data: {
          rooms,
          limit: parseInt(limit),
          offset: parseInt(offset)
        }
      });
    } catch (error) {
      console.error('Get user rooms error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch user rooms'
      });
    }
  }
}

module.exports = RoomController;

const User = require('../models/User');
const AuthUtils = require('../utils/auth');

class AuthController {
  // Register new user
  static async register(req, res) {
    try {
      const { username, email, password, displayName } = req.body;

      // Validate input
      const validationErrors = AuthUtils.validateUserInput({
        username,
        email,
        password,
        displayName
      });

      if (validationErrors.length > 0) {
        return res.status(400).json({
          success: false,
          message: 'Validation failed',
          errors: validationErrors
        });
      }

      // Check if user already exists
      const userExists = await AuthUtils.userExists(username, email);
      if (userExists) {
        return res.status(409).json({
          success: false,
          message: 'Username or email already exists'
        });
      }

      // Create user
      const newUser = await User.create({
        username,
        email,
        password,
        displayName
      });

      // Generate JWT token
      const token = AuthUtils.generateToken({
        userId: newUser.id,
        username: newUser.username
      });

      res.status(201).json({
        success: true,
        message: 'User registered successfully',
        data: {
          user: newUser,
          token
        }
      });
    } catch (error) {
      console.error('Registration error:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Registration failed'
      });
    }
  }

  // Login user
  static async login(req, res) {
    try {
      const { username, password } = req.body;

      // Validate input
      if (!username || !password) {
        return res.status(400).json({
          success: false,
          message: 'Username and password are required'
        });
      }

      // Authenticate user
      const user = await User.authenticate(username, password);

      // Generate JWT token
      const token = AuthUtils.generateToken({
        userId: user.id,
        username: user.username
      });

      // Update user status to online
      await User.updateStatus(user.id, 'online');

      res.json({
        success: true,
        message: 'Login successful',
        data: {
          user,
          token
        }
      });
    } catch (error) {
      console.error('Login error:', error);
      res.status(401).json({
        success: false,
        message: error.message || 'Login failed'
      });
    }
  }

  // Get current user profile
  static async getProfile(req, res) {
    try {
      const user = await User.findById(req.userId);
      
      if (!user) {
        return res.status(404).json({
          success: false,
          message: 'User not found'
        });
      }

      // Get user statistics
      const stats = await User.getStats(req.userId);

      res.json({
        success: true,
        data: {
          user,
          stats
        }
      });
    } catch (error) {
      console.error('Get profile error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch profile'
      });
    }
  }

  // Update user profile
  static async updateProfile(req, res) {
    try {
      const { displayName, avatarUrl } = req.body;
      
      const updates = {};
      if (displayName !== undefined) updates.display_name = displayName;
      if (avatarUrl !== undefined) updates.avatar_url = avatarUrl;

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({
          success: false,
          message: 'No fields to update'
        });
      }

      // Validate display name if provided
      if (updates.display_name) {
        if (updates.display_name.trim().length < 2) {
          return res.status(400).json({
            success: false,
            message: 'Display name must be at least 2 characters long'
          });
        }
        if (updates.display_name.length > 100) {
          return res.status(400).json({
            success: false,
            message: 'Display name cannot exceed 100 characters'
          });
        }
      }

      const updatedUser = await User.updateProfile(req.userId, updates);

      res.json({
        success: true,
        message: 'Profile updated successfully',
        data: {
          user: updatedUser
        }
      });
    } catch (error) {
      console.error('Update profile error:', error);
      res.status(500).json({
        success: false,
        message: error.message || 'Failed to update profile'
      });
    }
  }

  // Change password
  static async changePassword(req, res) {
    try {
      const { currentPassword, newPassword } = req.body;

      // Validate input
      if (!currentPassword || !newPassword) {
        return res.status(400).json({
          success: false,
          message: 'Current password and new password are required'
        });
      }

      // Validate new password
      if (newPassword.length < 6) {
        return res.status(400).json({
          success: false,
          message: 'New password must be at least 6 characters long'
        });
      }

      if (!/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(newPassword)) {
        return res.status(400).json({
          success: false,
          message: 'New password must contain at least one lowercase letter, one uppercase letter, and one number'
        });
      }

      await User.changePassword(req.userId, currentPassword, newPassword);

      res.json({
        success: true,
        message: 'Password changed successfully'
      });
    } catch (error) {
      console.error('Change password error:', error);
      res.status(400).json({
        success: false,
        message: error.message || 'Failed to change password'
      });
    }
  }

  // Update user status
  static async updateStatus(req, res) {
    try {
      const { status } = req.body;

      // Validate status
      const validStatuses = ['online', 'offline', 'away', 'busy'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: 'Invalid status. Must be one of: ' + validStatuses.join(', ')
        });
      }

      const updatedUser = await User.updateStatus(req.userId, status);

      res.json({
        success: true,
        message: 'Status updated successfully',
        data: {
          user: updatedUser
        }
      });
    } catch (error) {
      console.error('Update status error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to update status'
      });
    }
  }

  // Logout user
  static async logout(req, res) {
    try {
      // Update user status to offline
      await User.updateStatus(req.userId, 'offline');

      // In a real application, you might want to:
      // 1. Add the token to a blacklist
      // 2. Remove the token from the user's active sessions
      // 3. Clean up any other session-related data

      res.json({
        success: true,
        message: 'Logout successful'
      });
    } catch (error) {
      console.error('Logout error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to logout'
      });
    }
  }

  // Search users
  static async searchUsers(req, res) {
    try {
      const { q: query, limit = 20, offset = 0 } = req.query;

      if (!query || query.trim().length < 2) {
        return res.status(400).json({
          success: false,
          message: 'Search query must be at least 2 characters long'
        });
      }

      const users = await User.search(
        query.trim(),
        Math.min(parseInt(limit), 50), // Max 50 results
        Math.max(parseInt(offset), 0)   // Min 0 offset
      );

      res.json({
        success: true,
        data: {
          users,
          query: query.trim(),
          limit: parseInt(limit),
          offset: parseInt(offset)
        }
      });
    } catch (error) {
      console.error('Search users error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to search users'
      });
    }
  }

  // Get online users
  static async getOnlineUsers(req, res) {
    try {
      const users = await User.getOnlineUsers();

      res.json({
        success: true,
        data: {
          users
        }
      });
    } catch (error) {
      console.error('Get online users error:', error);
      res.status(500).json({
        success: false,
        message: 'Failed to fetch online users'
      });
    }
  }
}

module.exports = AuthController;

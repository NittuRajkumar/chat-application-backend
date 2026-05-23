const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const database = require('../config/database');

const JWT_SECRET = process.env.JWT_SECRET || 'your-super-secret-jwt-key-change-in-production';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

class AuthUtils {
  // Generate JWT token
  static generateToken(payload) {
    return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
  }

  // Verify JWT token
  static verifyToken(token) {
    return jwt.verify(token, JWT_SECRET);
  }

  // Hash password
  static async hashPassword(password) {
    const saltRounds = 12;
    return await bcrypt.hash(password, saltRounds);
  }

  // Compare password with hash
  static async comparePassword(password, hash) {
    return await bcrypt.compare(password, hash);
  }

  // Extract token from Authorization header
  static extractToken(req) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return authHeader.substring(7);
    }
    return null;
  }

  // Validate user input
  static validateUserInput(data) {
    const errors = [];
    
    // Username validation
    if (!data.username || data.username.trim().length < 3) {
      errors.push('Username must be at least 3 characters long');
    }
    if (data.username && !/^[a-zA-Z0-9_]+$/.test(data.username)) {
      errors.push('Username can only contain letters, numbers, and underscores');
    }
    if (data.username && data.username.length > 50) {
      errors.push('Username cannot exceed 50 characters');
    }

    // Email validation
    if (!data.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      errors.push('Please provide a valid email address');
    }

    // Password validation
    if (!data.password || data.password.length < 6) {
      errors.push('Password must be at least 6 characters long');
    }
    if (data.password && !/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(data.password)) {
      errors.push('Password must contain at least one lowercase letter, one uppercase letter, and one number');
    }

    // Display name validation
    if (!data.displayName || data.displayName.trim().length < 2) {
      errors.push('Display name must be at least 2 characters long');
    }
    if (data.displayName && data.displayName.length > 100) {
      errors.push('Display name cannot exceed 100 characters');
    }

    return errors;
  }

  // Sanitize user data (remove sensitive information)
  static sanitizeUser(user) {
    const { password_hash, ...sanitizedUser } = user;
    return sanitizedUser;
  }

  // Check if user exists by username or email
  static async userExists(username, email) {
    try {
      const result = await database.get(
        'SELECT id FROM users WHERE username = ? OR email = ?',
        [username, email]
      );
      return !!result;
    } catch (error) {
      throw new Error('Error checking user existence');
    }
  }

  // Get user by ID
  static async getUserById(userId) {
    try {
      const user = await database.get(
        'SELECT * FROM users WHERE id = ? AND is_active = 1',
        [userId]
      );
      return user ? this.sanitizeUser(user) : null;
    } catch (error) {
      throw new Error('Error fetching user');
    }
  }

  // Get user by username
  static async getUserByUsername(username) {
    try {
      const user = await database.get(
        'SELECT * FROM users WHERE username = ? AND is_active = 1',
        [username]
      );
      return user ? this.sanitizeUser(user) : null;
    } catch (error) {
      throw new Error('Error fetching user');
    }
  }

  // Get user by email
  static async getUserByEmail(email) {
    try {
      const user = await database.get(
        'SELECT * FROM users WHERE email = ? AND is_active = 1',
        [email]
      );
      return user ? this.sanitizeUser(user) : null;
    } catch (error) {
      throw new Error('Error fetching user');
    }
  }

  // Create new user
  static async createUser(userData) {
    try {
      const { username, email, password, displayName } = userData;
      
      // Hash password
      const passwordHash = await this.hashPassword(password);
      
      // Insert user
      const result = await database.run(
        'INSERT INTO users (username, email, password_hash, display_name, status) VALUES (?, ?, ?, ?, ?)',
        [username, email, passwordHash, displayName, 'offline']
      );
      
      // Return created user without password
      const newUser = await this.getUserById(result.id);
      return newUser;
    } catch (error) {
      if (error.message.includes('UNIQUE constraint failed')) {
        if (error.message.includes('username')) {
          throw new Error('Username already exists');
        } else if (error.message.includes('email')) {
          throw new Error('Email already exists');
        }
      }
      throw new Error('Error creating user');
    }
  }

  // Authenticate user (login)
  static async authenticateUser(username, password) {
    try {
      // Get user by username or email
      const user = await database.get(
        'SELECT * FROM users WHERE (username = ? OR email = ?) AND is_active = 1',
        [username, username]
      );
      
      if (!user) {
        throw new Error('Invalid credentials');
      }
      
      // Check password
      const isPasswordValid = await this.comparePassword(password, user.password_hash);
      if (!isPasswordValid) {
        throw new Error('Invalid credentials');
      }
      
      // Update last seen
      await database.run(
        'UPDATE users SET last_seen = CURRENT_TIMESTAMP WHERE id = ?',
        [user.id]
      );
      
      // Return user without password
      return this.sanitizeUser(user);
    } catch (error) {
      if (error.message === 'Invalid credentials') {
        throw error;
      }
      throw new Error('Error during authentication');
    }
  }

  // Update user status
  static async updateUserStatus(userId, status) {
    try {
      await database.run(
        'UPDATE users SET status = ?, last_seen = CURRENT_TIMESTAMP WHERE id = ?',
        [status, userId]
      );
    } catch (error) {
      throw new Error('Error updating user status');
    }
  }

  // Update user profile
  static async updateUserProfile(userId, updates) {
    try {
      const allowedFields = ['display_name', 'avatar_url'];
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
      
      updateValues.push(userId);
      
      await database.run(
        `UPDATE users SET ${updateFields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        updateValues
      );
      
      return await this.getUserById(userId);
    } catch (error) {
      throw new Error('Error updating user profile');
    }
  }

  // Change password
  static async changePassword(userId, currentPassword, newPassword) {
    try {
      // Get user with password
      const user = await database.get(
        'SELECT * FROM users WHERE id = ? AND is_active = 1',
        [userId]
      );
      
      if (!user) {
        throw new Error('User not found');
      }
      
      // Verify current password
      const isCurrentPasswordValid = await this.comparePassword(currentPassword, user.password_hash);
      if (!isCurrentPasswordValid) {
        throw new Error('Current password is incorrect');
      }
      
      // Hash new password
      const newPasswordHash = await this.hashPassword(newPassword);
      
      // Update password
      await database.run(
        'UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [newPasswordHash, userId]
      );
      
      return true;
    } catch (error) {
      if (error.message === 'Current password is incorrect' || error.message === 'User not found') {
        throw error;
      }
      throw new Error('Error changing password');
    }
  }
}

module.exports = AuthUtils;

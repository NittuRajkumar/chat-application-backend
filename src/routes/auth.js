const express = require('express');
const AuthController = require('../controllers/authController');
const { authenticate, authLimiter, generalLimiter } = require('../middleware/auth');

const router = express.Router();

// Public routes (no authentication required)
router.post('/register', authLimiter, AuthController.register);
router.post('/login', authLimiter, AuthController.login);

// Protected routes (authentication required)
router.get('/profile', authenticate, AuthController.getProfile);
router.put('/profile', authenticate, AuthController.updateProfile);
router.put('/password', authenticate, AuthController.changePassword);
router.put('/status', authenticate, AuthController.updateStatus);
router.post('/logout', authenticate, AuthController.logout);
router.get('/search', authenticate, generalLimiter, AuthController.searchUsers);
router.get('/online', authenticate, AuthController.getOnlineUsers);

module.exports = router;

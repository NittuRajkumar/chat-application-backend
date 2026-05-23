const express = require('express');
const MessageController = require('../controllers/messageController');
const { authenticate, messageLimiter, generalLimiter } = require('../middleware/auth');

const router = express.Router();

// All routes require authentication
router.use(authenticate);

// Message CRUD routes
router.post('/', messageLimiter, MessageController.sendMessage);
router.get('/search', generalLimiter, MessageController.searchMessages);
router.get('/mentions/unread', MessageController.getUnreadMentions);
router.put('/mentions/:messageId/read', MessageController.markMentionRead);
router.get('/:id', MessageController.getMessage);
router.put('/:id', MessageController.editMessage);
router.delete('/:id', MessageController.deleteMessage);
router.get('/:id/replies', MessageController.getMessageReplies);

// Context-specific message routes
router.get('/room/:id', MessageController.getRoomMessages);
router.get('/conversation/:id', MessageController.getConversationMessages);

module.exports = router;

const express = require('express');
const RoomController = require('../controllers/roomController');
const { authenticate, roomCreationLimiter, generalLimiter } = require('../middleware/auth');

const router = express.Router();

// All routes require authentication
router.use(authenticate);

// Room CRUD routes
router.post('/', roomCreationLimiter, RoomController.createRoom);
router.get('/', generalLimiter, RoomController.getAllRooms);
router.get('/search', generalLimiter, RoomController.searchRooms);
router.get('/my', generalLimiter, RoomController.getUserRooms);
router.get('/:id', RoomController.getRoom);
router.put('/:id', RoomController.updateRoom);
router.delete('/:id', RoomController.deleteRoom);

// Room membership routes
router.post('/:id/join', RoomController.joinRoom);
router.post('/:id/leave', RoomController.leaveRoom);
router.get('/:id/members', RoomController.getRoomMembers);
router.delete('/:id/members/:userId', RoomController.removeMember);
router.put('/:id/members/:userId/role', RoomController.updateMemberRole);

module.exports = router;

require('dotenv').config();
const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');

// Import middleware
const { 
  corsOptions, 
  errorHandler, 
  requestLogger,
  generalLimiter 
} = require('./middleware/auth');

// Import routes
const authRoutes = require('./routes/auth');
const roomRoutes = require('./routes/rooms');
const messageRoutes = require('./routes/messages');

// Import database
const database = require('./config/database');

// Import Socket.io handlers (will be implemented next)
const socketHandlers = require('./utils/socketHandlers');

class Server {
  constructor() {
    this.app = express();
    this.server = http.createServer(this.app);
    this.io = socketIo(this.server, {
      cors: corsOptions,
      pingTimeout: 60000,
      pingInterval: 25000
    });
    this.port = process.env.PORT || 5000;
  }

  // Initialize middleware
  initializeMiddleware() {
    // Security middleware
    this.app.use(helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
          imgSrc: ["'self'", "data:", "https:"],
        },
      },
    }));

    // CORS middleware
    this.app.use(cors(corsOptions));

    // Body parsing middleware
    this.app.use(express.json({ limit: '10mb' }));
    this.app.use(express.urlencoded({ extended: true, limit: '10mb' }));

    // Rate limiting
    this.app.use(generalLimiter);

    // Request logging
    this.app.use(requestLogger);

    // Static files for uploads (if needed)
    this.app.use('/uploads', express.static(path.join(__dirname, '../uploads')));
  }

  // Initialize routes
  initializeRoutes() {
    // Health check endpoint
    this.app.get('/api/health', (req, res) => {
      res.json({
        success: true,
        message: 'Server is running',
        timestamp: new Date().toISOString(),
        environment: process.env.NODE_ENV || 'development'
      });
    });

    // API routes
    this.app.use('/api/auth', authRoutes);
    this.app.use('/api/rooms', roomRoutes);
    this.app.use('/api/messages', messageRoutes);

    // 404 handler
    this.app.use('*', (req, res) => {
      res.status(404).json({
        success: false,
        message: 'Route not found'
      });
    });
  }

  // Initialize Socket.io
  initializeSocket() {
    // Initialize Socket.io event handlers
    socketHandlers.initialize(this.io);
  }

  // Initialize database
  async initializeDatabase() {
    try {
      await database.connect();
      console.log('Database connected successfully');
    } catch (error) {
      console.error('Database connection failed:', error);
      process.exit(1);
    }
  }

  // Error handling middleware (must be last)
  initializeErrorHandling() {
    this.app.use(errorHandler);
  }

  // Graceful shutdown
  setupGracefulShutdown() {
    const gracefulShutdown = async (signal) => {
      console.log(`\nReceived ${signal}. Starting graceful shutdown...`);
      
      // Close HTTP server
      this.server.close(async () => {
        console.log('HTTP server closed');
        
        // Close database connection
        try {
          await database.close();
          console.log('Database connection closed');
        } catch (error) {
          console.error('Error closing database:', error);
        }
        
        // Close Socket.io
        this.io.close(() => {
          console.log('Socket.io server closed');
          process.exit(0);
        });
      });

      // Force shutdown after 30 seconds
      setTimeout(() => {
        console.error('Forced shutdown after timeout');
        process.exit(1);
      }, 30000);
    };

    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  }

  // Start the server
  async start() {
    try {
      // Initialize all components
      await this.initializeDatabase();
      this.initializeMiddleware();
      this.initializeRoutes();
      this.initializeSocket();
      this.initializeErrorHandling();
      this.setupGracefulShutdown();

      // Start listening
      this.server.listen(this.port, () => {
        console.log(`
🚀 Chat Application Server Started Successfully!

📍 Server running on: http://localhost:${this.port}
🌍 Environment: ${process.env.NODE_ENV || 'development'}
📊 Health check: http://localhost:${this.port}/api/health
🔗 API endpoints:
   - Auth: http://localhost:${this.port}/api/auth
   - Rooms: http://localhost:${this.port}/api/rooms
   - Messages: http://localhost:${this.port}/api/messages

🔌 Socket.io server ready for real-time connections
📝 Logs enabled for requests and errors
        `);
      });
    } catch (error) {
      console.error('Failed to start server:', error);
      process.exit(1);
    }
  }
}

// Create and start the server
const server = new Server();
server.start().catch(error => {
  console.error('Server startup failed:', error);
  process.exit(1);
});

module.exports = server;

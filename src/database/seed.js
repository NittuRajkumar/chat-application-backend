#!/usr/bin/env node

const database = require('../config/database');
const bcrypt = require('bcryptjs');

async function seedDatabase() {
  try {
    console.log('Starting database seeding...');
    
    // Connect to database
    await database.connect();
    
    // Clear existing data (in reverse order of foreign key dependencies)
    console.log('Clearing existing data...');
    await database.run('DELETE FROM typing_indicators');
    await database.run('DELETE FROM message_reads');
    await database.run('DELETE FROM message_mentions');
    await database.run('DELETE FROM file_attachments');
    await database.run('DELETE FROM messages');
    await database.run('DELETE FROM user_sessions');
    await database.run('DELETE FROM room_members');
    await database.run('DELETE FROM conversations');
    await database.run('DELETE FROM rooms');
    await database.run('DELETE FROM users');
    
    // Seed users
    console.log('Seeding users...');
    const users = [
      {
        username: 'admin',
        email: 'admin@chatapp.com',
        password: 'admin123',
        display_name: 'System Admin',
        status: 'online'
      },
      {
        username: 'john_doe',
        email: 'john@example.com',
        password: 'password123',
        display_name: 'John Doe',
        status: 'online'
      },
      {
        username: 'jane_smith',
        email: 'jane@example.com',
        password: 'password123',
        display_name: 'Jane Smith',
        status: 'away'
      },
      {
        username: 'bob_wilson',
        email: 'bob@example.com',
        password: 'password123',
        display_name: 'Bob Wilson',
        status: 'offline'
      },
      {
        username: 'alice_brown',
        email: 'alice@example.com',
        password: 'password123',
        display_name: 'Alice Brown',
        status: 'online'
      }
    ];
    
    const insertedUsers = [];
    for (const user of users) {
      const hashedPassword = await bcrypt.hash(user.password, 10);
      const result = await database.run(
        'INSERT INTO users (username, email, password_hash, display_name, status) VALUES (?, ?, ?, ?, ?)',
        [user.username, user.email, hashedPassword, user.display_name, user.status]
      );
      insertedUsers.push({ ...user, id: result.id });
      console.log(`Created user: ${user.username}`);
    }
    
    // Seed rooms
    console.log('Seeding rooms...');
    const rooms = [
      {
        name: 'general',
        description: 'General discussion room for everyone',
        creator_id: insertedUsers[0].id
      },
      {
        name: 'tech-talk',
        description: 'Technology and programming discussions',
        creator_id: insertedUsers[1].id
      },
      {
        name: 'random',
        description: 'Random conversations and fun stuff',
        creator_id: insertedUsers[2].id
      },
      {
        name: 'help',
        description: 'Get help with the chat application',
        creator_id: insertedUsers[0].id
      }
    ];
    
    const insertedRooms = [];
    for (const room of rooms) {
      const result = await database.run(
        'INSERT INTO rooms (name, description, creator_id) VALUES (?, ?, ?)',
        [room.name, room.description, room.creator_id]
      );
      insertedRooms.push({ ...room, id: result.id });
      console.log(`Created room: ${room.name}`);
    }
    
    // Add users to rooms
    console.log('Adding users to rooms...');
    for (const room of insertedRooms) {
      // Add all users to general room
      if (room.name === 'general') {
        for (const user of insertedUsers) {
          await database.run(
            'INSERT OR IGNORE INTO room_members (room_id, user_id, role) VALUES (?, ?, ?)',
            [room.id, user.id, user.username === 'admin' ? 'admin' : 'member']
          );
        }
      } else {
        // Add creator as admin and a few other users as members
        await database.run(
          'INSERT OR IGNORE INTO room_members (room_id, user_id, role) VALUES (?, ?, ?)',
          [room.id, room.creator_id, 'admin']
        );
        
        // Add some other users to the room
        const otherUsers = insertedUsers.filter(u => u.id !== room.creator_id).slice(0, 2);
        for (const user of otherUsers) {
          await database.run(
            'INSERT OR IGNORE INTO room_members (room_id, user_id, role) VALUES (?, ?, ?)',
            [room.id, user.id, 'member']
          );
        }
      }
    }
    
    // Seed private conversations
    console.log('Seeding private conversations...');
    const conversations = [
      {
        user1_id: insertedUsers[1].id, // john_doe
        user2_id: insertedUsers[2].id  // jane_smith
      },
      {
        user1_id: insertedUsers[1].id, // john_doe
        user2_id: insertedUsers[3].id  // bob_wilson
      },
      {
        user1_id: insertedUsers[2].id, // jane_smith
        user2_id: insertedUsers[4].id  // alice_brown
      }
    ];
    
    const insertedConversations = [];
    for (const conv of conversations) {
      const result = await database.run(
        'INSERT INTO conversations (user1_id, user2_id) VALUES (?, ?)',
        [conv.user1_id, conv.user2_id]
      );
      insertedConversations.push({ ...conv, id: result.id });
      console.log(`Created conversation between users ${conv.user1_id} and ${conv.user2_id}`);
    }
    
    // Seed messages
    console.log('Seeding messages...');
    
    // Messages for general room
    const generalMessages = [
      {
        content: 'Welcome to the chat application! 🎉',
        sender_id: insertedUsers[0].id,
        room_id: insertedRooms[0].id
      },
      {
        content: 'Hey everyone! Excited to be here.',
        sender_id: insertedUsers[1].id,
        room_id: insertedRooms[0].id
      },
      {
        content: 'This is a great chat application!',
        sender_id: insertedUsers[2].id,
        room_id: insertedRooms[0].id
      }
    ];
    
    for (const msg of generalMessages) {
      const result = await database.run(
        'INSERT INTO messages (content, sender_id, room_id) VALUES (?, ?, ?)',
        [msg.content, msg.sender_id, msg.room_id]
      );
      console.log(`Added message to general room: ${msg.content.substring(0, 30)}...`);
    }
    
    // Messages for tech-talk room
    const techMessages = [
      {
        content: 'Anyone working on interesting projects lately?',
        sender_id: insertedUsers[1].id,
        room_id: insertedRooms[1].id
      },
      {
        content: 'I\'ve been learning React and Node.js!',
        sender_id: insertedUsers[4].id,
        room_id: insertedRooms[1].id
      }
    ];
    
    for (const msg of techMessages) {
      await database.run(
        'INSERT INTO messages (content, sender_id, room_id) VALUES (?, ?, ?)',
        [msg.content, msg.sender_id, msg.room_id]
      );
      console.log(`Added message to tech-talk room: ${msg.content.substring(0, 30)}...`);
    }
    
    // Messages for private conversations
    const privateMessages = [
      {
        content: 'Hey Jane, how are you doing?',
        sender_id: insertedUsers[1].id,
        conversation_id: insertedConversations[0].id
      },
      {
        content: 'Hi John! I\'m doing great, thanks for asking!',
        sender_id: insertedUsers[2].id,
        conversation_id: insertedConversations[0].id
      },
      {
        content: 'Bob, did you see the latest updates?',
        sender_id: insertedUsers[1].id,
        conversation_id: insertedConversations[1].id
      }
    ];
    
    for (const msg of privateMessages) {
      await database.run(
        'INSERT INTO messages (content, sender_id, conversation_id) VALUES (?, ?, ?)',
        [msg.content, msg.sender_id, msg.conversation_id]
      );
      console.log(`Added private message: ${msg.content.substring(0, 30)}...`);
    }
    
    // Display final statistics
    const stats = await database.getStats();
    console.log('\nDatabase Statistics after seeding:');
    console.table(stats);
    
    console.log('\nDatabase seeding completed successfully!');
    
  } catch (error) {
    console.error('Seeding failed:', error);
    process.exit(1);
  } finally {
    // Close database connection
    await database.close();
    process.exit(0);
  }
}

// Run seeding if this file is executed directly
if (require.main === module) {
  seedDatabase();
}

module.exports = seedDatabase;

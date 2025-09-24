const express = require('express');
const cors = require('cors'); // npm i cors
require('dotenv').config();
const db = require('./config/db');
const adminFcm = require('firebase-admin'); // npm i firebase-admin
const auth = require('./middleware/auth'); // Import auth middleware
const app = express();

// Initialize Firebase Admin SDK
adminFcm.initializeApp({
  credential: adminFcm.credential.cert('./serviceAccountKey.json'), // Path to your service account key
});

// Middleware
app.use(cors());
app.use(express.json());

// Database connection setup with reconnection logic
const connectDB = async () => {
  try {
    await db.getConnection(); // Assuming db is a MySQL2/promise pool
    console.log('Database connected successfully');
  } catch (err) {
    console.error('Database connection error:', err);
    console.log('Attempting to reconnect in 5 seconds...');
    setTimeout(connectDB, 5000); // Retry connection after 5 seconds
  }
};

connectDB();

// Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/user', require('./routes/user'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/cart', require('./routes/cart'));
app.use('/api/products', require('./routes/products'));
app.use('/api/categories', require('./routes/categories'));
app.use('/api/banners', require('./routes/banners'));
app.use('/api/orders', require('./routes/orders'));

// Register device token route
app.post('/api/notifications/register', auth, async (req, res) => {
  const { token } = req.body;
  if (!token) {
    return res.status(400).json({ msg: 'Device token is required' });
  }

  let connection;
  try {
    connection = await db.getConnection();
    await connection.execute(
      'INSERT INTO notification_tokens (user_id, token) VALUES (?, ?) ON DUPLICATE KEY UPDATE token = ?',
      [req.user.id, token, token]
    );
    res.json({ msg: 'Device token registered successfully' });
  } catch (err) {
    console.error('Error registering device token:', err);
    res.status(500).json({ msg: 'Server error while registering device token' });
  } finally {
    if (connection) connection.release(); // Release connection back to pool
  }
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ msg: 'Something went wrong!' });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
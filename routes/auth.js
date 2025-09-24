const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { OAuth2Client } = require('google-auth-library');

const router = express.Router();
const googleClient = new OAuth2Client();

// Helper: sign app JWT
function signToken(user) {
  const role = user.role || 'user';
  return jwt.sign({ id: user.id, role }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

// Helper: validate username
function isValidUsername(u) {
  return /^[a-zA-Z0-9_]{3,20}$/.test(u);
}

// Helper: generate unique username
async function generateUniqueUsername(base) {
  const clean = (base || 'user').replace(/[^\w]/g, '').toLowerCase().slice(0, 20) || 'user';
  let candidate = clean;
  let suffix = 0;
  // Try clean, clean1, clean2, ...
  while (true) {
    const [[row]] = await db.execute('SELECT id FROM users WHERE username = ?', [candidate]);
    if (!row) return candidate;
    suffix += 1;
    candidate = `${clean}${suffix}`;
  }
}

/**
 * Manual signup
 */
router.post('/signup', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ msg: 'Username and password are required' });
  }
  if (!isValidUsername(username)) {
    return res.status(400).json({ msg: 'Username must be 3-20 chars (letters, numbers, underscore)' });
  }
  if (password.length < 8) {
    return res.status(400).json({ msg: 'Password must be at least 8 characters' });
  }

  try {
    const [[exists]] = await db.execute('SELECT id FROM users WHERE username = ?', [username]);
    if (exists) return res.status(409).json({ msg: 'Username already exists' });

    const hashed = await bcrypt.hash(password, 10);
    await db.execute('INSERT INTO users (username, password, role) VALUES (?, ?, ?)', [
      username,
      hashed,
      'user',
    ]);
    return res.status(201).json({ msg: 'User created' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ msg: 'Server error during signup' });
  }
});

/**
 * Manual login
 */
router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ msg: 'Username and password are required' });
  }

  try {
    const [[user]] = await db.execute('SELECT * FROM users WHERE username = ?', [username]);

    if (!user) {
      return res.status(404).json({ msg: 'No account found' });
    }

    if (!user.password) {
      // Google-only account
      return res.status(400).json({ msg: 'This account uses Google Sign-In' });
    }

    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(400).json({ msg: 'Invalid credentials' });

    const token = signToken(user);
    return res.json({ token, role: user.role, userId: user.id });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ msg: 'Server error during login' });
  }
});

/**
 * Google Sign-In
 * Body: { idToken: string }
 */
router.post('/google', async (req, res) => {
  try {
    const { idToken } = req.body || {};
    if (!idToken) return res.status(400).json({ msg: 'Missing idToken' });

    const audience = [
      process.env.GOOGLE_EXPO_CLIENT_ID,
      process.env.GOOGLE_WEB_CLIENT_ID,
      process.env.GOOGLE_IOS_CLIENT_ID,
      process.env.GOOGLE_ANDROID_CLIENT_ID,
    ].filter(Boolean);

    const ticket = await googleClient.verifyIdToken({ idToken, audience });
    const payload = ticket.getPayload();

    const googleId = payload.sub;
    const email = payload.email || null;
    const name = payload.name || null;
    const picture = payload.picture || null;

    // 1) Try by googleId
    const [[byGoogle]] = await db.execute(
      'SELECT id, role, username, email, googleId FROM users WHERE googleId = ?',
      [googleId]
    );
    let user = byGoogle;

    // 2) If not found, try by email and link Google
    if (!user && email) {
      const [[byEmail]] = await db.execute(
        'SELECT id, role, username, email, googleId FROM users WHERE email = ?',
        [email]
      );
      if (byEmail) {
        await db.execute(
          'UPDATE users SET googleId = ?, name = COALESCE(name, ?), avatar = COALESCE(avatar, ?) WHERE id = ?',
          [googleId, name, picture, byEmail.id]
        );
        user = { ...byEmail, googleId };
      }
    }

    // 3) If still not found, create a new user
    if (!user) {
      const base = email ? email.split('@')[0] : `user${googleId.slice(-6)}`;
      const uniqueUsername = await generateUniqueUsername(base);
      const [result] = await db.execute(
        'INSERT INTO users (username, email, googleId, name, avatar, role) VALUES (?, ?, ?, ?, ?, ?)',
        [uniqueUsername, email, googleId, name, picture, 'user']
      );
      user = { id: result.insertId, role: 'user', username: uniqueUsername, email, googleId };
    }

    const token = signToken(user);
    return res.json({ token, role: user.role || 'user', userId: user.id });
  } catch (e) {
    console.error(e);
    return res.status(401).json({ msg: 'Invalid Google token' });
  }
});

// Optional: quick auth check
router.get('/me', require('../middleware/auth'), (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
 
// Backend: routes/user.js
const express = require('express');
const db = require('../config/db');
const auth = require('../middleware/auth');
const router = express.Router();
const axios = require('axios');
// Get addresses
router.get('/addresses', auth, async (req, res) => {
  const [addresses] = await db.execute('SELECT * FROM addresses WHERE user_id = ?', [req.user.id]);
  res.json(addresses);
});




router.get('/me', auth, async (req, res) => {
  try {
    const [[user]] = await db.execute(
      'SELECT id, username, role, email, created_at FROM users WHERE id = ?',
      [req.user.id]
    );
    if (!user) return res.status(404).json({ msg: 'User not found' });
    res.json(user);
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while fetching profile' });
  }
});

router.post('/address', auth, async (req, res) => {
  const { latitude, longitude, address_text } = req.body;
  if (!latitude || !longitude) {
    return res.status(400).json({ msg: 'Latitude and longitude are required' });
  }
  try {
    // Optional: Resolve to readable address using Google Maps Geocoding API
    let resolvedAddress = address_text || 'Auto-detected address';
    try {
      const geoRes = await axios.get(
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${latitude},${longitude}&key=${process.env.GOOGLE_API_KEY}`
      );
      resolvedAddress = geoRes.data.results[0]?.formatted_address || address_text;
    } catch (geoError) {
      console.warn('Geocoding error:', geoError);
    }

    await db.execute(
      'INSERT INTO addresses (user_id, address_text, latitude, longitude) VALUES (?, ?, ?, ?)',
      [req.user.id, resolvedAddress, latitude, longitude]
    );
    res.json({ msg: 'Address added successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while adding address' });
  }
});

module.exports = router;     
// Add address (from location or manual)
router.post('/address', auth, async (req, res) => {
  const { address_text, latitude, longitude } = req.body; // Detect address from lat/long using external API if needed
  await db.execute('INSERT INTO addresses (user_id, address_text, latitude, longitude) VALUES (?, ?, ?, ?)', [req.user.id, address_text || 'Detected Address', latitude, longitude]);
  res.json({ msg: 'Address added' });
});

// Update email
router.put('/email', auth, async (req, res) => {
  const { email } = req.body;
  await db.execute('UPDATE users SET email = ? WHERE id = ?', [email, req.user.id]);
  res.json({ msg: 'Email updated' });
});
// Update an address (text, optional lat/lng, optional is_default)
router.put('/address/:id', auth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ msg: 'Invalid address id' });
  }

  const { address_text, latitude, longitude, is_default } = req.body;

  // Build dynamic SET clause (only update provided fields)
  const sets = [];
  const params = [];

  if (typeof address_text === 'string') {
    const txt = address_text.trim();
    if (!txt) return res.status(400).json({ msg: 'address_text cannot be empty' });
    sets.push('address_text = ?');
    params.push(txt);
  }
  if (latitude !== undefined) {
    const lat = Number(latitude);
    if (!Number.isFinite(lat)) return res.status(400).json({ msg: 'Invalid latitude' });
    sets.push('latitude = ?');
    params.push(lat);
  }
  if (longitude !== undefined) {
    const lng = Number(longitude);
    if (!Number.isFinite(lng)) return res.status(400).json({ msg: 'Invalid longitude' });
    sets.push('longitude = ?');
    params.push(lng);
  }

  const setDefaultRequested = is_default === true || is_default === 1;
  const clearDefaultRequested = is_default === false || is_default === 0;

  if (sets.length === 0 && is_default === undefined) {
    return res.status(400).json({ msg: 'Nothing to update' });
  }

  try {
    // Ensure address belongs to the user
    const [[addr]] = await db.execute(
      'SELECT id FROM addresses WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (!addr) return res.status(404).json({ msg: 'Address not found' });

    // If default flag is provided, do it in a transaction to keep consistency
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();

      if (setDefaultRequested) {
        await conn.execute('UPDATE addresses SET is_default = 0 WHERE user_id = ?', [req.user.id]);
        sets.push('is_default = 1');
      } else if (clearDefaultRequested) {
        sets.push('is_default = 0');
      }

      if (sets.length > 0) {
        const sql = `UPDATE addresses SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`;
        await conn.execute(sql, [...params, id, req.user.id]);
      }

      await conn.commit();
    } catch (e) {
      try { await conn.rollback(); } catch {}
      throw e;
    } finally {
      conn.release();
    }

    // Return updated row
    const [[updated]] = await db.execute(
      'SELECT id, address_text, latitude, longitude, is_default, created_at FROM addresses WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );

    res.json({ msg: 'Address updated', address: updated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while updating address' });
  }
});

// Delete an address (blocked if used by orders)
router.delete('/address/:id', auth, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ msg: 'Invalid address id' });
  }

  try {
    // Ensure address belongs to the user
    const [[addr]] = await db.execute(
      'SELECT id FROM addresses WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (!addr) return res.status(404).json({ msg: 'Address not found' });

    // Prevent deletion if used in orders (ON DELETE RESTRICT would block; we check first)
    const [[{ cnt }]] = await db.execute(
      'SELECT COUNT(*) AS cnt FROM orders WHERE address_id = ?',
      [id]
    );
    if (cnt > 0) {
      return res.status(400).json({ msg: 'This address is linked to past orders and cannot be deleted' });
    }

    const [result] = await db.execute(
      'DELETE FROM addresses WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ msg: 'Address not found' });
    }

    res.json({ msg: 'Address deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while deleting address' });
  }
});

module.exports = router;
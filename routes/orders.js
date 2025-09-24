 
// Backend: routes/orders.js (For user order history, etc.)
const express = require('express');
const db = require('../config/db');
const auth = require('../middleware/auth');
const router = express.Router();

router.use(auth);

router.get('/history', async (req, res) => {
  const [orders] = await db.execute('SELECT * FROM orders WHERE user_id = ?', [req.user.id]);
  res.json(orders);
});

// Add place order from cart, etc.

module.exports = router;
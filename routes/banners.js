 
// Backend: routes/banners.js (Public)
const express = require('express');
const db = require('../config/db');
const router = express.Router();

router.get('/', async (req, res) => {
  const [banners] = await db.execute('SELECT * FROM banners WHERE active = TRUE');
  res.json(banners);
});

module.exports = router;
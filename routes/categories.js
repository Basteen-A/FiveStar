 
// Backend: routes/categories.js (Similar to products)
const express = require('express');
const db = require('../config/db');
const router = express.Router();

router.get('/', async (req, res) => {
  const [categories] = await db.execute('SELECT * FROM categories');
  res.json(categories);
});

module.exports = router;
// routes/products.js
const express = require('express');
const db = require('../config/db');
const router = express.Router();

// Public: get products with mrp, effective price, discount
router.get('/', async (req, res) => {
  try {
    const [rows] = await db.execute(`
      SELECT
        p.id,
        p.name,
        p.details,
        p.category_id,
        p.image_url,
        p.stock,
        p.mrp,
        IFNULL(NULLIF(p.price, 0), p.mrp) AS price,  -- effective price
        CASE
          WHEN p.price IS NOT NULL AND p.price > 0 AND p.price < p.mrp
            THEN ROUND(((p.mrp - p.price) / p.mrp) * 100)
          ELSE 0
        END AS discount_pct,
        p.created_at
      FROM products p
      ORDER BY p.created_at DESC
    `);
    res.json(rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ msg: 'Server error while fetching products' });
  }
});

module.exports = router;
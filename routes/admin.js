const express = require('express');
const db = require('../config/db');
const auth = require('../middleware/auth');
const admin = require('../middleware/admin');
const router = express.Router();
const adminFcm = require('firebase-admin'); // For push notifications

// Apply authentication and admin middleware to all routes
router.use(auth, admin);

// --- Banner Management ---

// Get all banners
router.get('/banners', async (req, res) => {
  try {
    const [banners] = await db.execute('SELECT * FROM banners');
    res.json(banners);
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while fetching banners' });
  }
});

// Add a new banner
router.post('/banners', async (req, res) => {
  const { image_url } = req.body;
  if (!image_url) {
    return res.status(400).json({ msg: 'Image URL is required' });
  }

  try {
    await db.execute('INSERT INTO banners (image_url) VALUES (?)', [image_url]);
    res.status(201).json({ msg: 'Banner added successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while adding banner' });
  }
});

// Update a banner
router.put('/banners/:id', async (req, res) => {
  const { image_url } = req.body;
  const { id } = req.params;

  if (!image_url) {
    return res.status(400).json({ msg: 'Image URL is required' });
  }

  try {
    const [result] = await db.execute('UPDATE banners SET image_url = ? WHERE id = ?', [image_url, id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ msg: 'Banner not found' });
    }
    res.json({ msg: 'Banner updated successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while updating banner' });
  }
});

// Delete a banner
router.delete('/banners/:id', async (req, res) => {
  const { id } = req.params;

  try {
    const [result] = await db.execute('DELETE FROM banners WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ msg: 'Banner not found' });
    }
    res.json({ msg: 'Banner deleted successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while deleting banner' });
  }
});

// --- Category Management ---

// Get all categories
router.get('/categories', async (req, res) => {
  try {
    const [categories] = await db.execute('SELECT * FROM categories');
    res.json(categories);
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while fetching categories' });
  }
});

// Add a new category
router.post('/categories', async (req, res) => {
  const { name, description } = req.body;
  if (!name) {
    return res.status(400).json({ msg: 'Category name is required' });
  }

  try {
    await db.execute('INSERT INTO categories (name, description) VALUES (?, ?)', [name, description || null]);
    res.status(201).json({ msg: 'Category added successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while adding category' });
  }
});

// Update a category
router.put('/categories/:id', async (req, res) => {
  const { name, description } = req.body;
  const { id } = req.params;

  if (!name) {
    return res.status(400).json({ msg: 'Category name is required' });
  }

  try {
    const [result] = await db.execute('UPDATE categories SET name = ?, description = ? WHERE id = ?', [name, description || null, id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ msg: 'Category not found' });
    }
    res.json({ msg: 'Category updated successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while updating category' });
  }
});

// Delete a category
router.delete('/categories/:id', async (req, res) => {
  const { id } = req.params;

  try {
    // Check if category has associated products
    const [products] = await db.execute('SELECT COUNT(*) as count FROM products WHERE category_id = ?', [id]);
    if (products[0].count > 0) {
      return res.status(400).json({ msg: 'Cannot delete category with associated products' });
    }

    const [result] = await db.execute('DELETE FROM categories WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ msg: 'Category not found' });
    }
    res.json({ msg: 'Category deleted successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while deleting category' });
  }
});

// --- Product Management ---

// Get all products
router.get('/products', async (req, res) => {
  try {
    const [products] = await db.execute('SELECT p.*, c.name as category_name FROM products p JOIN categories c ON p.category_id = c.id');
    res.json(products);
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while fetching products' });
  }
});



// Add a new product
router.post('/products', async (req, res) => {
  const { name, details, price, mrp, category_id, image_url, stock } = req.body;
  if (!name || !price || !mrp|| !category_id || !image_url || !stock) {
    return res.status(400).json({ msg: 'Name, price, category ID, image URL, and stock are required' });
  }

  try {
    // Verify category exists
    const [category] = await db.execute('SELECT id FROM categories WHERE id = ?', [category_id]);
    if (category.length === 0) {
      return res.status(400).json({ msg: 'Invalid category ID' });
    }

    await db.execute(
      'INSERT INTO products (name, details, price, mrp, category_id, image_url, stock) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [name, details || null, price, category_id, image_url, stock]
    );
    res.status(201).json({ msg: 'Product added successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while adding product' });
  }
});

// Update a product
router.put('/products/:id', async (req, res) => {
  const { name, details, price, mrp, category_id, image_url, stock } = req.body;
  const { id } = req.params;

  if (!name || !price || !mrp || !category_id || !image_url || !stock) {
    return res.status(400).json({ msg: 'Name, price, mrp, category ID, image URL, and stock are required' });
  }

  try {
    // Verify category exists
    const [category] = await db.execute('SELECT id FROM categories WHERE id = ?', [category_id]);
    if (category.length === 0) {
      return res.status(400).json({ msg: 'Invalid category ID' });
    }

    const [result] = await db.execute(
      'UPDATE products SET name = ?, details = ?, price = ?, mrp = ?, category_id = ?, image_url = ?, stock = ? WHERE id = ?',
      [name, details || null, price, mrp, category_id, image_url, stock, id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ msg: 'Product not found' });
    }
    res.json({ msg: 'Product updated successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while updating product' });
  }
});

// Delete a product
router.delete('/products/:id', async (req, res) => {
  const { id } = req.params;

  try {
    const [result] = await db.execute('DELETE FROM products WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ msg: 'Product not found' });
    }
    res.json({ msg: 'Product deleted successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while deleting product' });
  }
});

// --- Order Management ---

// Get all orders with details
router.get('/orders', async (req, res) => {
  try {
    const [orders] = await db.execute(`
      SELECT o.*, u.username, a.address_text
      FROM orders o
      JOIN users u ON o.user_id = u.id
      JOIN addresses a ON o.address_id = a.id
    `);
    // Fetch order items for each order
    const ordersWithItems = await Promise.all(
      orders.map(async (order) => {
        const [items] = await db.execute(
          'SELECT oi.*, p.name, p.image_url FROM order_items oi JOIN products p ON oi.product_id = p.id WHERE oi.order_id = ?',
          [order.id]
        );
        return { ...order, items };
      })
    );
    res.json(ordersWithItems);
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while fetching orders' });
  }
});

// Update order status
router.put('/orders/:id', async (req, res) => {
  const { status } = req.body;
  const { id } = req.params;

  const validStatuses = ['ordered', 'processing', 'packed', 'shipped', 'delivered'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ msg: 'Invalid status' });
  }

  try {
    const [result] = await db.execute('UPDATE orders SET status = ? WHERE id = ?', [status, id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ msg: 'Order not found' });
    }

    // Send push notification
    const [[order]] = await db.execute('SELECT user_id FROM orders WHERE id = ?', [id]);
    if (order) {
      const [tokens] = await db.execute('SELECT token FROM notification_tokens WHERE user_id = ?', [order.user_id]);
      if (tokens.length > 0) {
        const payload = {
          notification: {
            title: 'Order Update',
            body: `Your order #${id} has been updated to ${status}`,
          },
        };
        await adminFcm.messaging().sendMulticast({ tokens: tokens.map(t => t.token), ...payload });
      }
    }

    res.json({ msg: 'Order status updated successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while updating order status' });
  }
});


// routes/admin.js (inside admin router)
// ... existing imports/middleware ...

// Get all products (with mrp, effective price, discount and category_name)
router.get('/products', async (req, res) => {
  try {
    const [rows] = await db.execute(`
      SELECT
        p.id,
        p.name,
        p.details,
        p.category_id,
        c.name AS category_name,
        p.image_url,
        p.stock,
        p.mrp,
        IFNULL(NULLIF(p.price, 0), p.mrp) AS price,
        CASE
          WHEN p.price IS NOT NULL AND p.price > 0 AND p.price < p.mrp
            THEN ROUND(((p.mrp - p.price) / p.mrp) * 100)
          ELSE 0
        END AS discount_pct,
        p.created_at
      FROM products p
      JOIN categories c ON p.category_id = c.id
      ORDER BY p.created_at DESC
    `);
    res.json(rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ msg: 'Server error while fetching products' });
  }
});

// Add product (mrp required, price optional)
router.post('/products', async (req, res) => {
  try {
    const { name, details, mrp, price, category_id, image_url, stock } = req.body;

    if (!name || !mrp || !category_id || !image_url || stock === undefined) {
      return res.status(400).json({ msg: 'Name, mrp, category_id, image_url and stock are required' });
    }
    const mrpVal = Number(mrp);
    const priceVal = (price === undefined || price === null || price === '') ? null : Number(price);
    const stockVal = Number(stock);
    if (!Number.isFinite(mrpVal) || mrpVal <= 0) return res.status(400).json({ msg: 'Invalid MRP' });
    if (priceVal !== null && (!Number.isFinite(priceVal) || priceVal <= 0)) return res.status(400).json({ msg: 'Invalid price' });
    if (!Number.isFinite(stockVal) || stockVal < 0) return res.status(400).json({ msg: 'Invalid stock' });

    // Ensure category exists
    const [[cat]] = await db.execute('SELECT id FROM categories WHERE id = ?', [category_id]);
    if (!cat) return res.status(400).json({ msg: 'Invalid category_id' });

    await db.execute(
      `INSERT INTO products (name, details, price, mrp, category_id, image_url, stock)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [name.trim(), details?.trim() || null, priceVal, mrpVal, Number(category_id), image_url.trim(), stockVal]
    );

    res.status(201).json({ msg: 'Product added successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ msg: 'Server error while adding product' });
  }
});

// Update product (mrp required, price optional)
router.put('/products/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { name, details, mrp, price, category_id, image_url, stock } = req.body;

    if (!id) return res.status(400).json({ msg: 'Invalid product id' });
    if (!name || !mrp || !category_id || !image_url || stock === undefined) {
      return res.status(400).json({ msg: 'Name, mrp, category_id, image_url and stock are required' });
    }
    const mrpVal = Number(mrp);
    const priceVal = (price === undefined || price === null || price === '') ? null : Number(price);
    const stockVal = Number(stock);
    if (!Number.isFinite(mrpVal) || mrpVal <= 0) return res.status(400).json({ msg: 'Invalid MRP' });
    if (priceVal !== null && (!Number.isFinite(priceVal) || priceVal <= 0)) return res.status(400).json({ msg: 'Invalid price' });
    if (!Number.isFinite(stockVal) || stockVal < 0) return res.status(400).json({ msg: 'Invalid stock' });

    const [[exists]] = await db.execute('SELECT id FROM products WHERE id = ?', [id]);
    if (!exists) return res.status(404).json({ msg: 'Product not found' });

    await db.execute(
      `UPDATE products SET
        name = ?, details = ?, price = ?, mrp = ?, category_id = ?, image_url = ?, stock = ?
       WHERE id = ?`,
      [name.trim(), details?.trim() || null, priceVal, mrpVal, Number(category_id), image_url.trim(), stockVal, id]
    );

    res.json({ msg: 'Product updated successfully' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ msg: 'Server error while updating product' });
  }
});


module.exports = router;
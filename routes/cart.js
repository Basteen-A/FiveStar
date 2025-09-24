// routes/cart.js
const express = require('express');
const db = require('../config/db');
const auth = require('../middleware/auth');
const adminFcm = require('firebase-admin'); // For push notifications

const router = express.Router();
router.use(auth);

// Helpers
const toInt = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isNaN(n) ? null : n;
};

// Build deterministic fallback image URL from product name/details
function productFallbackImageSql(alias = 'p') {
  return `
    COALESCE(
      NULLIF(${alias}.image_url, ''),
      CONCAT(
        'https://source.unsplash.com/600x600/?',
        REPLACE(LOWER(CONCAT(${alias}.name, ' ', IFNULL(${alias}.details, ''))), ' ', ','),
        '&sig=',
        ${alias}.id
      )
    )
  `;
}

// Add item to cart
router.post('/add', async (req, res) => {
  const pid = toInt(req.body.product_id);
  const qty = toInt(req.body.quantity ?? 1);

  if (!pid || !qty || qty < 1) {
    return res.status(400).json({ msg: 'Valid product ID and quantity (positive integer) are required' });
  }

  try {
    const [[product]] = await db.execute('SELECT id, stock FROM products WHERE id = ?', [pid]);
    if (!product) return res.status(404).json({ msg: 'Product not found' });
    if (product.stock < qty) return res.status(400).json({ msg: 'Insufficient stock' });

    // Requires UNIQUE(user_id, product_id)
    await db.execute(
      `INSERT INTO cart_items (user_id, product_id, quantity)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE quantity = LEAST(quantity + VALUES(quantity), 999)`,
      [req.user.id, pid, qty]
    );

    // Return new count (nice for UI badges)
    const [[{ count }]] = await db.execute(
      'SELECT COALESCE(SUM(quantity),0) AS count FROM cart_items WHERE user_id = ?',
      [req.user.id]
    );

    res.status(201).json({ msg: 'Item added to cart successfully', count });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while adding to cart' });
  }
});

// Get cart item count
router.get('/count', async (req, res) => {
  try {
    const [[{ count }]] = await db.execute(
      'SELECT COALESCE(SUM(quantity),0) AS count FROM cart_items WHERE user_id = ?',
      [req.user.id]
    );
    res.json({ count: count || 0 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while fetching cart count' });
  }
});



// Update cart item quantity
router.put('/item/:id', async (req, res) => {
  const id = toInt(req.params.id);
  const qty = toInt(req.body.quantity);

  if (!id || !qty || qty < 1) {
    return res.status(400).json({ msg: 'Valid quantity (positive integer) is required' });
  }

  try {
    const [[ci]] = await db.execute(
      'SELECT product_id FROM cart_items WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (!ci) return res.status(404).json({ msg: 'Cart item not found' });

    const [[product]] = await db.execute('SELECT stock FROM products WHERE id = ?', [ci.product_id]);
    if (!product || product.stock < qty) {
      return res.status(400).json({ msg: 'Insufficient stock' });
    }

    const [result] = await db.execute('UPDATE cart_items SET quantity = ? WHERE id = ?', [qty, id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ msg: 'Cart item not found' });
    }

    res.json({ msg: 'Cart item quantity updated successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while updating cart item' });
  }
});

// Remove item from cart
router.delete('/item/:id', async (req, res) => {
  const id = toInt(req.params.id);
  if (!id) return res.status(400).json({ msg: 'Invalid cart item id' });

  try {
    const [result] = await db.execute(
      'DELETE FROM cart_items WHERE id = ? AND user_id = ?',
      [id, req.user.id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ msg: 'Cart item not found' });
    }

    res.json({ msg: 'Item removed from cart successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while removing cart item' });
  }
});

// Checkout (COD or UPI with verification)
router.post('/checkout', async (req, res) => {
  const addressId = toInt(req.body.address_id);
  const paymentMethod = (req.body.payment_method || 'cod').toLowerCase(); // 'cod' | 'upi'
  const upiTxnRef = req.body.upi_txn_ref ? String(req.body.upi_txn_ref) : null; // Client-generated reference
  const upiTxnId = req.body.upi_txn_id ? String(req.body.upi_txn_id) : null; // UPI transaction/UTR

  if (!addressId) return res.status(400).json({ msg: 'Address ID is required' });
  if (!['cod', 'upi'].includes(paymentMethod)) {
    return res.status(400).json({ msg: 'Invalid payment method' });
  }

  try {
    // Verify address belongs to user
    const [[addr]] = await db.execute(
      'SELECT id FROM addresses WHERE id = ? AND user_id = ?',
      [addressId, req.user.id]
    );
    if (!addr) return res.status(400).json({ msg: 'Invalid address ID' });

    // Get cart items
  // Inside POST /cart/checkout, replace the cartItems SELECT:
const [cartItems] = await db.execute(
  `SELECT ci.product_id, ci.quantity, IFNULL(NULLIF(p.price, 0), p.mrp) AS price, p.stock
   FROM cart_items ci
   JOIN products p ON ci.product_id = p.id
   WHERE ci.user_id = ?`,
  [req.user.id]
);
    if (cartItems.length === 0) return res.status(400).json({ msg: 'Cart is empty' });

    // Check stock
    for (const item of cartItems) {
      if (item.quantity > item.stock) {
        return res.status(400).json({ msg: `Insufficient stock for product ID ${item.product_id}` });
      }
    }

    // Calculate total
    const totalPrice = cartItems.reduce((sum, it) => sum + it.quantity * Number(it.price), 0);

    // Payment gating
    let paymentStatus = 'pending';
    let paymentReference = null;

    if (paymentMethod === 'upi') {
      if (!upiTxnRef || !upiTxnId) {
        return res.status(400).json({ msg: 'UPI payment verification required (txn ref and txn id).' });
      }
      if (upiTxnId.length < 8) {
        return res.status(400).json({ msg: 'Invalid UPI transaction ID.' });
      }
      // prevent reuse of same txn id
      const [existing] = await db.execute(
        'SELECT id FROM orders WHERE payment_reference = ? LIMIT 1',
        [upiTxnId]
      );
      if (existing.length > 0) {
        return res.status(400).json({ msg: 'This UPI transaction ID was already used.' });
      }
      paymentStatus = 'paid';
      paymentReference = upiTxnId;
    }

    // Transaction: create order, items, update stock, clear cart
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();

      const [orderResult] = await connection.execute(
        'INSERT INTO orders (user_id, address_id, total_price, status, payment_method, payment_status, payment_reference) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [req.user.id, addressId, totalPrice, 'ordered', paymentMethod, paymentStatus, paymentReference]
      );
      const orderId = orderResult.insertId;

      // Insert items
      for (const it of cartItems) {
        await connection.execute(
          'INSERT INTO order_items (order_id, product_id, quantity, price) VALUES (?, ?, ?, ?)',
          [orderId, it.product_id, it.quantity, it.price]
        );
        // Safe stock decrement (prevents oversell)
        const [upd] = await connection.execute(
          'UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?',
          [it.quantity, it.product_id, it.quantity]
        );
        if (upd.affectedRows === 0) {
          throw new Error(`Stock changed during checkout for product ${it.product_id}`);
        }
      }

      // Clear cart
      await connection.execute('DELETE FROM cart_items WHERE user_id = ?', [req.user.id]);

      await connection.commit();

      // Notify user
      try {
        const [tokens] = await db.execute(
          'SELECT token FROM notification_tokens WHERE user_id = ?',
          [req.user.id]
        );
        if (tokens.length > 0) {
          const payload = {
            notification: {
              title: 'Order Placed',
              body: `Your order #${orderId} has been placed successfully!`,
            },
          };
          await adminFcm.messaging().sendMulticast({
            tokens: tokens.map((t) => t.token),
            ...payload,
          });
        }
      } catch (notifyErr) {
        console.warn('FCM (user) notify error:', notifyErr?.message);
      }

      // Notify admin(s)
      try {
        const [adminTokens] = await db.execute(
          "SELECT token FROM notification_tokens WHERE user_id IN (SELECT id FROM users WHERE role = 'admin')"
        );
        if (adminTokens.length > 0) {
          const adminPayload = {
            notification: {
              title: 'New Order',
              body: `New order #${orderId} placed by user ID ${req.user.id}`,
            },
          };
          await adminFcm.messaging().sendMulticast({
            tokens: adminTokens.map((t) => t.token),
            ...adminPayload,
          });
        }
      } catch (notifyErr) {
        console.warn('FCM (admin) notify error:', notifyErr?.message);
      }

      return res.status(201).json({
        msg: 'Order placed successfully',
        order_id: orderId,
        payment_status: paymentStatus,
      });
    } catch (err) {
      try { await connection.rollback(); } catch {}
      console.error(err);
      return res.status(500).json({ msg: 'Checkout failed. Please try again.' });
    } finally {
      connection.release();
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while processing checkout' });
  }
});
// GET /cart
router.get('/', async (req, res) => {
  try {
    const [items] = await db.execute(
      `SELECT
         ci.id,
         ci.product_id,
         ci.quantity,
         p.name,
         p.details,
         p.image_url,
         p.stock,
         p.mrp,
         IFNULL(NULLIF(p.price, 0), p.mrp) AS price
       FROM cart_items ci
       JOIN products p ON ci.product_id = p.id
       WHERE ci.user_id = ?`,
      [req.user.id]
    );
    const total = items.reduce((sum, it) => sum + it.quantity * Number(it.price), 0);
    res.json({ items, total });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: 'Server error while fetching cart' });
  }
});

module.exports = router;
const express = require('express');
const { z } = require('zod');
const { query } = require('../db');
const config = require('../config');
const { requireAuth, requireAdmin } = require('../auth');

const router = express.Router();
router.use(requireAuth, requireAdmin);

const rangeSchema = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
});

// Sales summary for a period: totals by payment method, sales per day (in the
// shop's time zone), repayments received and the fastest-selling products.
router.get('/summary', async (req, res, next) => {
  const parsed = rangeSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ code: 'VALIDATION', error: 'from and to must be ISO dates' });
  const to = parsed.data.to ? new Date(parsed.data.to) : new Date();
  const from = parsed.data.from ? new Date(parsed.data.from) : new Date(to.getTime() - 30 * 86400000);
  const args = [req.auth.shopId, from, to];
  const live = 'shop_id = $1 AND voided_at IS NULL AND created_at >= $2 AND created_at < $3';

  try {
    const [totals, byDay, repaid, top] = await Promise.all([
      query(
        `SELECT COUNT(*) AS sales_count,
                COALESCE(SUM(total), 0) AS total,
                COALESCE(SUM(total) FILTER (WHERE payment_method = 'cash'), 0)   AS cash,
                COALESCE(SUM(total) FILTER (WHERE payment_method = 'momo'), 0)   AS momo,
                COALESCE(SUM(total) FILTER (WHERE payment_method = 'credit'), 0) AS credit
         FROM sale_totals WHERE ${live}`,
        args,
      ),
      query(
        `SELECT to_char(created_at AT TIME ZONE $4, 'YYYY-MM-DD') AS day, COUNT(*) AS sales_count, SUM(total) AS total
         FROM sale_totals WHERE ${live} GROUP BY 1 ORDER BY 1`,
        [...args, config.timezone],
      ),
      query(`SELECT COALESCE(SUM(amount), 0) AS total FROM repayments WHERE ${live}`, args),
      query(
        `SELECT p.id AS product_id, p.name, SUM(i.quantity) AS quantity, SUM(i.quantity * i.unit_price) AS revenue
         FROM sale_items i JOIN sales s ON s.id = i.sale_id JOIN products p ON p.id = i.product_id
         WHERE s.shop_id = $1 AND s.voided_at IS NULL AND s.created_at >= $2 AND s.created_at < $3
         GROUP BY p.id, p.name ORDER BY quantity DESC, revenue DESC LIMIT 10`,
        args,
      ),
    ]);
    return res.json({
      from: from.toISOString(),
      to: to.toISOString(),
      timezone: config.timezone,
      totals: totals.rows[0],
      repayments: repaid.rows[0].total,
      by_day: byDay.rows,
      top_products: top.rows,
    });
  } catch (err) {
    return next(err);
  }
});

// Customers who owe money, largest debt first. Balances come from the
// customer_balances view: opening balance + credit sales - repayments.
router.get('/debtors', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT c.id, c.full_name, c.phone, b.credit_limit, b.balance,
              (b.balance >= b.credit_limit) AS at_limit
       FROM customer_balances b JOIN customers c ON c.id = b.customer_id
       WHERE b.shop_id = $1 AND c.deleted_at IS NULL AND b.balance > 0
       ORDER BY b.balance DESC, c.full_name`,
      [req.auth.shopId],
    );
    return res.json({ total_outstanding: rows.reduce((sum, r) => sum + r.balance, 0), customers: rows });
  } catch (err) {
    return next(err);
  }
});

// Products at or below the shop's low-stock level. Stock = adjustments - units sold.
router.get('/low-stock', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT p.id, p.name, p.barcode, ps.stock_qty
       FROM product_stock ps JOIN products p ON p.id = ps.product_id JOIN shops s ON s.id = p.shop_id
       WHERE p.shop_id = $1 AND p.deleted_at IS NULL AND ps.stock_qty <= s.low_stock_threshold
       ORDER BY ps.stock_qty, p.name`,
      [req.auth.shopId],
    );
    return res.json({ products: rows });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;

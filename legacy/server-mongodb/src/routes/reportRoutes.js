const express = require('express');
const { col } = require('../db');
const config = require('../config');
const { requireAuth, requireAdmin } = require('../auth');

const router = express.Router();
router.use(requireAuth, requireAdmin);

function parseDate(value, fallback) {
  if (!value) return fallback;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const sumIf = (method) => ({ $sum: { $cond: [{ $eq: ['$payment_method', method] }, '$total', 0] } });

// FR-14: daily or monthly sales totals, split by payment method.
router.get('/sales', async (req, res, next) => {
  const monthly = req.query.period === 'monthly';
  const from = parseDate(req.query.from, new Date(Date.now() - 30 * 86400000));
  const to = parseDate(req.query.to, new Date());
  if (!from || !to) return res.status(400).json({ error: 'from and to must be valid dates' });

  try {
    const rows = await col('sales')
      .aggregate([
        { $match: { merchant_id: req.auth.merchantId, deleted_at: null, created_at: { $gte: from, $lte: to } } },
        {
          $group: {
            _id: { $dateTrunc: { date: '$created_at', unit: monthly ? 'month' : 'day', timezone: config.timezone } },
            sales_count: { $sum: 1 },
            total: { $sum: '$total' },
            cash: sumIf('cash'),
            momo: sumIf('momo'),
            credit: sumIf('credit'),
          },
        },
        { $sort: { _id: -1 } },
        { $project: { _id: 0, period: '$_id', sales_count: 1, total: 1, cash: 1, momo: 1, credit: 1 } },
      ])
      .toArray();
    return res.json({ period: monthly ? 'monthly' : 'daily', from, to, rows });
  } catch (err) {
    return next(err);
  }
});

// FR-14: customers with outstanding debts.
// Debt = opening balance + credit sales - repayments.
router.get('/debtors', async (req, res, next) => {
  const merchantId = req.auth.merchantId;
  try {
    const [customers, credit, repaid] = await Promise.all([
      col('customers').find({ merchant_id: merchantId, deleted_at: null }).toArray(),
      col('sales')
        .aggregate([
          { $match: { merchant_id: merchantId, payment_method: 'credit', deleted_at: null } },
          { $group: { _id: '$customer_id', total: { $sum: '$total' } } },
        ])
        .toArray(),
      col('repayments')
        .aggregate([
          { $match: { merchant_id: merchantId, deleted_at: null } },
          { $group: { _id: '$customer_id', total: { $sum: '$amount' } } },
        ])
        .toArray(),
    ]);

    const creditBy = new Map(credit.map((r) => [r._id, r.total]));
    const repaidBy = new Map(repaid.map((r) => [r._id, r.total]));

    const rows = customers
      .map((c) => ({
        id: c._id,
        name: c.name,
        phone: c.phone ?? null,
        credit_ceiling: c.credit_ceiling,
        current_debt: (c.opening_balance || 0) + (creditBy.get(c._id) || 0) - (repaidBy.get(c._id) || 0),
      }))
      .filter((c) => c.current_debt > 0)
      .sort((a, b) => b.current_debt - a.current_debt);

    const totalOutstanding = rows.reduce((sum, r) => sum + r.current_debt, 0);
    return res.json({ totalOutstanding, customers: rows });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;

const express = require('express');
const { query } = require('../db');
const { requireAuth } = require('../auth');

const router = express.Router();

const CATEGORIES = [
  'Unsafe driving',
  'No-show or late',
  'Rude behaviour',
  'Wrong vehicle or plate',
  'Overcharged contribution',
  'Parcel damaged or lost',
  'Suspicious or fake listing',
  'Other'
];

router.get('/categories', (req, res) => res.json({ categories: CATEGORIES }));

router.post('/', requireAuth, async (req, res) => {
  try {
    const { target_type, target_id, trip_id, category, description } = req.body || {};
    if (!['trip', 'driver', 'passenger'].includes(target_type)) {
      return res.status(400).json({ error: 'Invalid target type' });
    }
    if (!CATEGORIES.includes(category)) return res.status(400).json({ error: 'Invalid category' });
    if (!description || description.trim().length < 5) {
      return res.status(400).json({ error: 'Please give a brief description (min 5 chars)' });
    }

    const { rows } = await query(
      `INSERT INTO reports (reporter_id, target_type, target_id, trip_id, category, description)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [req.user.id, target_type, target_id || null, trip_id || null, category, description.trim()]
    );
    res.status(201).json({ report: rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.get('/mine', requireAuth, async (req, res) => {
  try {
    const { rows } = await query(
      'SELECT * FROM reports WHERE reporter_id = $1 ORDER BY created_at DESC',
      [req.user.id]
    );
    res.json({ reports: rows });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
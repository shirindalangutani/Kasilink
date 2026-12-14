const express = require('express');
const { query } = require('../db');
const { requireAuthFresh } = require('../auth');

const router = express.Router();

// Driver's admin inbox + approval notice status
router.get('/inbox', requireAuthFresh, async (req, res) => {
  try {
    if (req.user.role !== 'driver' && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const uRes = await query('SELECT driver_status, driver_approved_seen FROM users WHERE id = $1', [req.user.id]);
    const user = uRes.rows[0];
    const { rows } = await query(
      `SELECT am.*, a.name AS admin_name
       FROM admin_messages am JOIN users a ON a.id = am.admin_id
       WHERE am.recipient_id = $1 ORDER BY am.created_at DESC`,
      [req.user.id]
    );
    const unread = rows.filter(m => !m.read_at).length;
    res.json({
      driver_status: user.driver_status,
      show_approved_notice: user.driver_status === 'Approved' && !user.driver_approved_seen,
      messages: rows,
      unread
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.patch('/inbox/:id/read', requireAuthFresh, async (req, res) => {
  try {
    await query('UPDATE admin_messages SET read_at = NOW() WHERE id = $1 AND recipient_id = $2',
      [req.params.id, req.user.id]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

router.patch('/approval-notice/seen', requireAuthFresh, async (req, res) => {
  try {
    await query('UPDATE users SET driver_approved_seen = TRUE WHERE id = $1', [req.user.id]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

// Driver shares live location (called from browser geolocation or manual lat/lng)
router.post('/location', requireAuthFresh, async (req, res) => {
  try {
    if (req.user.role !== 'driver') return res.status(403).json({ error: 'Only drivers can share location' });
    const { lat, lng } = req.body || {};
    if (typeof lat !== 'number' || typeof lng !== 'number') {
      return res.status(400).json({ error: 'lat and lng numbers required' });
    }
    await query('UPDATE users SET last_lat=$1, last_lng=$2, last_location_at=NOW() WHERE id=$3',
      [lat, lng, req.user.id]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
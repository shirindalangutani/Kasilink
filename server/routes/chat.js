const express = require('express');
const { query } = require('../db');
const { requireAuthFresh } = require('../auth');

const router = express.Router();

// Chat is only open while trip is active
function chatOpen(trip) {
  return ['Open', 'Leaving Soon', 'Departed'].includes(trip.status);
}

// Admin, trip's own driver, or passenger with an APPROVED request on this trip
async function canAccessChat(trip, user) {
  if (user.role === 'admin') return true;
  if (trip.driver_id === user.id) return true;
  const r = await query(
    `SELECT id FROM requests WHERE trip_id = $1 AND passenger_id = $2 AND status = 'Approved'`,
    [trip.id, user.id]
  );
  return !!r.rows[0];
}

router.get('/:tripId', requireAuthFresh, async (req, res) => {
  try {
    const tRes = await query('SELECT * FROM trips WHERE id = $1', [req.params.tripId]);
    const trip = tRes.rows[0];
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    if (!chatOpen(trip)) return res.status(400).json({ error: 'Chat is closed for this trip' });
    if (!(await canAccessChat(trip, req.user))) {
      return res.status(403).json({ error: 'Chat is only available for approved participants.' });
    }

    const { rows } = await query(`
      SELECT m.*, u.name AS sender_name, u.role AS sender_role
      FROM messages m JOIN users u ON u.id = m.sender_id
      WHERE m.trip_id = $1 ORDER BY m.created_at ASC, m.id ASC
    `, [trip.id]);
    res.json({ messages: rows });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.post('/:tripId', requireAuthFresh, async (req, res) => {
  try {
    const { body } = req.body || {};
    if (!body || !body.trim()) return res.status(400).json({ error: 'Message cannot be empty' });

    const tRes = await query('SELECT * FROM trips WHERE id = $1', [req.params.tripId]);
    const trip = tRes.rows[0];
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    if (!chatOpen(trip)) return res.status(400).json({ error: 'Chat is closed for this trip' });
    if (!(await canAccessChat(trip, req.user))) {
      return res.status(403).json({ error: 'Chat is only available for approved participants.' });
    }

    const ins = await query(
      'INSERT INTO messages (trip_id,sender_id,body) VALUES ($1,$2,$3) RETURNING *',
      [trip.id, req.user.id, body.trim()]
    );
    const { rows } = await query(`
      SELECT m.*, u.name AS sender_name, u.role AS sender_role
      FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = $1
    `, [ins.rows[0].id]);
    res.status(201).json({ message: rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
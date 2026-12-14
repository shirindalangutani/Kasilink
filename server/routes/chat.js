const express = require('express');
const { db } = require('../db');
const { requireAuth } = require('../auth');

const router = express.Router();

// Get messages for a trip (driver of trip, admin, or passenger with an active/past request)
router.get('/:tripId', requireAuth, (req, res) => {
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(req.params.tripId);
  if (!trip) return res.status(404).json({ error: 'Trip not found' });

  let allowed = req.user.role === 'admin' || trip.driver_id === req.user.id;
  if (!allowed && req.user.role === 'passenger') {
    const r = db.prepare('SELECT id FROM requests WHERE trip_id = ? AND passenger_id = ?').get(trip.id, req.user.id);
    allowed = !!r;
  }
  if (!allowed) return res.status(403).json({ error: 'You must have a request or own this trip to chat.' });

  const messages = db.prepare(`
    SELECT m.*, u.name AS sender_name, u.role AS sender_role
    FROM messages m JOIN users u ON u.id = m.sender_id
    WHERE m.trip_id = ? ORDER BY m.created_at ASC, m.id ASC
  `).all(trip.id);
  res.json({ messages });
});

router.post('/:tripId', requireAuth, (req, res) => {
  const { body } = req.body || {};
  if (!body || !body.trim()) return res.status(400).json({ error: 'Message cannot be empty' });
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(req.params.tripId);
  if (!trip) return res.status(404).json({ error: 'Trip not found' });

  let allowed = req.user.role === 'admin' || trip.driver_id === req.user.id;
  if (!allowed && req.user.role === 'passenger') {
    const r = db.prepare('SELECT id FROM requests WHERE trip_id = ? AND passenger_id = ?').get(trip.id, req.user.id);
    allowed = !!r;
  }
  if (!allowed) return res.status(403).json({ error: 'Not allowed to send messages on this trip.' });

  const info = db.prepare('INSERT INTO messages (trip_id,sender_id,body) VALUES (?,?,?)').run(trip.id, req.user.id, body.trim());
  const msg = db.prepare(`
    SELECT m.*, u.name AS sender_name, u.role AS sender_role
    FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ?
  `).get(info.lastInsertRowid);
  res.status(201).json({ message: msg });
});

module.exports = router;
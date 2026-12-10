const express = require('express');
const { db } = require('../db');
const { requireAuth, requireRole } = require('../auth');

const router = express.Router();

// Passenger's own requests
router.get('/mine', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT r.*, t.origin, t.destination, t.departure_time, t.status AS trip_status,
           t.driver_id, u.name AS driver_name
    FROM requests r
    JOIN trips t ON t.id = r.trip_id
    JOIN users u ON u.id = t.driver_id
    WHERE r.passenger_id = ?
    ORDER BY r.created_at DESC
  `).all(req.user.id);
  res.json({ requests: rows });
});

// Passenger creates a request
router.post('/', requireAuth, (req, res) => {
  const { trip_id, type, seats, item_description, pickup_note, dropoff_note, offered_zar } = req.body || {};
  if (!trip_id || !['seat', 'parcel'].includes(type)) {
    return res.status(400).json({ error: 'trip_id and valid type required' });
  }
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(trip_id);
  if (!trip) return res.status(404).json({ error: 'Trip not found' });
  if (!['Open', 'Leaving Soon'].includes(trip.status)) {
    return res.status(400).json({ error: `Cannot book — trip is ${trip.status}` });
  }

  // Prevent duplicate active requests
  const existing = db.prepare(`
    SELECT id FROM requests 
    WHERE trip_id = ? AND passenger_id = ? AND status IN ('Pending', 'Approved')
  `).get(trip.id, req.user.id);
  if (existing) return res.status(400).json({ error: 'You already have an active request on this trip.' });

  if (type === 'parcel' && !trip.accepts_parcels) {
    return res.status(400).json({ error: 'Driver does not accept parcels' });
  }

  if (type === 'seat') {
    const n = parseInt(seats, 10) || 1;
    if (n < 1) return res.status(400).json({ error: 'seats must be >= 1' });
    if (n > trip.available_seats) {
      return res.status(400).json({ error: `Only ${trip.available_seats} seat(s) available` });
    }
    const info = db.prepare(`
      INSERT INTO requests (trip_id, passenger_id, type, seats, offered_zar)
      VALUES (?,?,?,?,?)
    `).run(trip.id, req.user.id, 'seat', n, parseInt(offered_zar, 10) || 0);
    return res.status(201).json({ request: db.prepare('SELECT * FROM requests WHERE id = ?').get(info.lastInsertRowid) });
  } else {
    if (!item_description) return res.status(400).json({ error: 'item_description required' });
    const info = db.prepare(`
      INSERT INTO requests (trip_id, passenger_id, type, seats, item_description, pickup_note, dropoff_note, offered_zar)
      VALUES (?,?,?,?,?,?,?,?)
    `).run(trip.id, req.user.id, 'parcel', 0, item_description, pickup_note || null, dropoff_note || null, parseInt(offered_zar, 10) || 0);
    return res.status(201).json({ request: db.prepare('SELECT * FROM requests WHERE id = ?').get(info.lastInsertRowid) });
  }
});

// Passenger cancels own request
router.patch('/:id/cancel', requireAuth, (req, res) => {
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Not found' });
  if (r.passenger_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
  if (!['Pending', 'Approved'].includes(r.status)) {
    return res.status(400).json({ error: `Cannot cancel ${r.status} request` });
  }
  const tx = db.transaction(() => {
    if (r.status === 'Approved' && r.type === 'seat') {
      db.prepare('UPDATE trips SET available_seats = available_seats + ? WHERE id = ?').run(r.seats, r.trip_id);
    }
    db.prepare('UPDATE requests SET status = ? WHERE id = ?').run('Cancelled', r.id);
  });
  tx();
  res.json({ request: db.prepare('SELECT * FROM requests WHERE id = ?').get(r.id) });
});

// Driver approves/declines
router.patch('/:id/decision', requireAuth, requireRole('driver'), (req, res) => {
  const { decision, driver_notes } = req.body || {};
  if (!['Approved', 'Declined'].includes(decision)) return res.status(400).json({ error: 'decision must be Approved or Declined' });
  
  const user = db.prepare('SELECT driver_status FROM users WHERE id = ?').get(req.user.id);
  if (user.driver_status !== 'Approved') return res.status(403).json({ error: 'Account not approved' });

  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Not found' });
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(r.trip_id);
  if (!trip || trip.driver_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
  if (r.status !== 'Pending') return res.status(400).json({ error: `Request already ${r.status}` });

  const tx = db.transaction(() => {
    if (decision === 'Approved' && r.type === 'seat') {
      if (trip.available_seats < r.seats) {
        throw new Error(`Only ${trip.available_seats} seat(s) left — cannot approve`);
      }
      db.prepare('UPDATE trips SET available_seats = available_seats - ? WHERE id = ?').run(r.seats, trip.id);
    }
    db.prepare('UPDATE requests SET status = ?, driver_notes = ? WHERE id = ?').run(decision, driver_notes || null, r.id);
  });
  try {
    tx();
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  res.json({ request: db.prepare('SELECT * FROM requests WHERE id = ?').get(r.id) });
});

module.exports = router;
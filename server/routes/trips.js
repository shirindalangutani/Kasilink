const express = require('express');
const { db } = require('../db');
const { requireAuth, requireRole } = require('../auth');

const router = express.Router();

// Public list with filters
router.get('/', (req, res) => {
  const { origin, destination, seats, parcels, status } = req.query;
  const where = [];
  const params = {};
  if (origin) { where.push('t.origin LIKE @origin'); params.origin = `%${origin}%`; }
  if (destination) { where.push('t.destination LIKE @destination'); params.destination = `%${destination}%`; }
  if (seats === '1') where.push('t.available_seats > 0');
  if (parcels === '1') where.push('t.accepts_parcels = 1');
  if (status) { where.push('t.status = @status'); params.status = status; } else {
    where.push("t.status IN ('Open','Leaving Soon','Departed')");
  }
  where.push('t.flagged = 0');
  
  const sql = `
    SELECT t.*, u.name AS driver_name, u.verified AS driver_verified, 
           u.vehicle_type, u.vehicle_colour, u.license_plate
    FROM trips t JOIN users u ON u.id = t.driver_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY t.departure_time ASC
  `;
  res.json({ trips: db.prepare(sql).all(params) });
});

// Driver's own trips
router.get('/mine', requireAuth, requireRole('driver'), (req, res) => {
  const trips = db.prepare(`SELECT * FROM trips WHERE driver_id = ? ORDER BY departure_time ASC`).all(req.user.id);
  res.json({ trips });
});

router.post('/', requireAuth, requireRole('driver'), (req, res) => {
  const user = db.prepare('SELECT driver_status FROM users WHERE id = ?').get(req.user.id);
  if (user.driver_status !== 'Approved') {
    return res.status(403).json({ error: 'Account not approved to post trips.' });
  }

  const {
    origin, destination, departure_time, total_seats, available_seats,
    accepts_parcels, max_parcel_note, contribution_zar, notes
  } = req.body || {};
  if (!origin || !destination || !departure_time) return res.status(400).json({ error: 'Missing required fields' });
  const total = parseInt(total_seats, 10);
  const avail = parseInt(available_seats ?? total_seats, 10);
  if (!Number.isInteger(total) || total < 1) return res.status(400).json({ error: 'total_seats must be >= 1' });
  if (!Number.isInteger(avail) || avail < 0 || avail > total) return res.status(400).json({ error: 'available_seats invalid' });

  const info = db.prepare(`
    INSERT INTO trips (driver_id,origin,destination,departure_time,total_seats,available_seats,
      accepts_parcels,max_parcel_note,contribution_zar,notes)
    VALUES (?,?,?,?,?,?,?,?,?,?)
  `).run(req.user.id, origin, destination, departure_time, total, avail,
    accepts_parcels ? 1 : 0, max_parcel_note || null, parseInt(contribution_zar, 10) || 0, notes || null);
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ trip });
});

router.patch('/:id/status', requireAuth, requireRole('driver', 'admin'), (req, res) => {
  const { status } = req.body || {};
  const allowed = ['Open', 'Leaving Soon', 'Departed', 'Completed', 'Cancelled'];
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(req.params.id);
  if (!trip) return res.status(404).json({ error: 'Trip not found' });
  if (req.user.role === 'driver' && trip.driver_id !== req.user.id) {
    return res.status(403).json({ error: 'Not your trip' });
  }
  db.prepare('UPDATE trips SET status = ? WHERE id = ?').run(status, trip.id);
  res.json({ trip: db.prepare('SELECT * FROM trips WHERE id = ?').get(trip.id) });
});

// Requests for driver's trips
router.get('/:id/requests', requireAuth, requireRole('driver', 'admin'), (req, res) => {
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(req.params.id);
  if (!trip) return res.status(404).json({ error: 'Trip not found' });
  if (req.user.role === 'driver' && trip.driver_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
  const rows = db.prepare(`
    SELECT r.*, u.name AS passenger_name
    FROM requests r JOIN users u ON u.id = r.passenger_id
    WHERE r.trip_id = ? ORDER BY r.created_at DESC
  `).all(trip.id);
  res.json({ requests: rows });
});

module.exports = router;
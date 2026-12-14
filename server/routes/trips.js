const express = require('express');
const { db } = require('../db');
const { requireAuth, requireRole } = require('../auth');

const router = express.Router();

// Public list with filters + sorting
router.get('/', (req, res) => {
  const { origin, destination, seats, minSeats, parcels, status, earliest, latest, sort } = req.query;
  const where = [];
  const params = {};

  if (origin) { where.push('t.origin LIKE @origin'); params.origin = `%${origin}%`; }
  if (destination) { where.push('t.destination LIKE @destination'); params.destination = `%${destination}%`; }
  if (seats === '1') where.push('t.available_seats > 0');
  if (minSeats && parseInt(minSeats, 10) > 0) {
    where.push('t.available_seats >= @minSeats');
    params.minSeats = parseInt(minSeats, 10);
  }
  if (parcels === '1') where.push('t.accepts_parcels = 1');
  if (earliest) { where.push('t.departure_time >= @earliest'); params.earliest = new Date(earliest).toISOString(); }
  if (latest) { where.push('t.departure_time <= @latest'); params.latest = new Date(latest).toISOString(); }

  if (status) { where.push('t.status = @status'); params.status = status; }
  else { where.push("t.status IN ('Open','Leaving Soon','Departed')"); }
  where.push('t.flagged = 0');

  let orderBy = 't.departure_time ASC';
  if (sort === 'price') orderBy = 't.contribution_zar ASC, t.departure_time ASC';
  if (sort === 'seats') orderBy = 't.available_seats DESC, t.departure_time ASC';

  const sql = `
    SELECT t.*, u.name AS driver_name, u.verified AS driver_verified,
           u.vehicle_type, u.vehicle_colour, u.license_plate, u.contact_phone AS driver_phone
    FROM trips t JOIN users u ON u.id = t.driver_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY ${orderBy}
  `;
  res.json({ trips: db.prepare(sql).all(params) });
});

router.get('/mine', requireAuth, requireRole('driver'), (req, res) => {
  const trips = db.prepare('SELECT * FROM trips WHERE driver_id = ? ORDER BY departure_time ASC').all(req.user.id);
  res.json({ trips });
});

router.post('/', requireAuth, requireRole('driver'), (req, res) => {
  const user = db.prepare('SELECT driver_status FROM users WHERE id = ?').get(req.user.id);
  if (user.driver_status !== 'Approved') {
    return res.status(403).json({ error: 'Account not approved to post trips.' });
  }
  const { origin, destination, departure_time, total_seats, available_seats,
    accepts_parcels, max_parcel_note, contribution_zar, notes } = req.body || {};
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
  res.status(201).json({ trip: db.prepare('SELECT * FROM trips WHERE id = ?').get(info.lastInsertRowid) });
});

// Edit trip (only if Open)
router.patch('/:id', requireAuth, requireRole('driver'), (req, res) => {
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(req.params.id);
  if (!trip) return res.status(404).json({ error: 'Trip not found' });
  if (trip.driver_id !== req.user.id) return res.status(403).json({ error: 'Not your trip' });
  if (trip.status !== 'Open') return res.status(400).json({ error: 'Only Open trips can be edited' });

  const { origin, destination, departure_time, total_seats, available_seats,
    accepts_parcels, max_parcel_note, contribution_zar, notes } = req.body || {};
  const total = parseInt(total_seats, 10);
  const avail = parseInt(available_seats, 10);
  if (total < 1 || avail < 0 || avail > total) return res.status(400).json({ error: 'Invalid seat numbers' });

  db.prepare(`
    UPDATE trips SET origin=?, destination=?, departure_time=?, total_seats=?, available_seats=?,
      accepts_parcels=?, max_parcel_note=?, contribution_zar=?, notes=? WHERE id=?
  `).run(origin || trip.origin, destination || trip.destination, departure_time || trip.departure_time,
    total, avail, accepts_parcels ? 1 : 0, max_parcel_note || null,
    parseInt(contribution_zar, 10) || 0, notes || null, trip.id);

  res.json({ trip: db.prepare('SELECT * FROM trips WHERE id = ?').get(trip.id) });
});

// Delete trip (only if Open and no active approved requests)
router.delete('/:id', requireAuth, requireRole('driver'), (req, res) => {
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(req.params.id);
  if (!trip) return res.status(404).json({ error: 'Trip not found' });
  if (trip.driver_id !== req.user.id) return res.status(403).json({ error: 'Not your trip' });
  if (!['Open', 'Cancelled'].includes(trip.status)) {
    return res.status(400).json({ error: 'Only Open or Cancelled trips can be deleted' });
  }
  db.prepare('DELETE FROM trips WHERE id = ?').run(trip.id);
  res.json({ ok: true });
});

router.patch('/:id/status', requireAuth, requireRole('driver', 'admin'), (req, res) => {
  const { status } = req.body || {};
  const allowed = ['Open', 'Leaving Soon', 'Departed', 'Completed', 'Cancelled'];
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const trip = db.prepare('SELECT * FROM trips WHERE id = ?').get(req.params.id);
  if (!trip) return res.status(404).json({ error: 'Trip not found' });
  if (req.user.role === 'driver' && trip.driver_id !== req.user.id) return res.status(403).json({ error: 'Not your trip' });
  db.prepare('UPDATE trips SET status = ? WHERE id = ?').run(status, trip.id);
  res.json({ trip: db.prepare('SELECT * FROM trips WHERE id = ?').get(trip.id) });
});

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
const express = require('express');
const { query } = require('../db');
const { requireAuth, requireRole } = require('../auth');

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const { origin, destination, seats, minSeats, parcels, status, earliest, latest, sort } = req.query;
    const where = [];
    const params = [];
    const add = (cond, val) => { params.push(val); where.push(cond.replace('?', `$${params.length}`)); };

    if (origin) add('t.origin ILIKE ?', `%${origin}%`);
    if (destination) add('t.destination ILIKE ?', `%${destination}%`);
    if (seats === '1') where.push('t.available_seats > 0');
    if (minSeats && parseInt(minSeats, 10) > 0) add('t.available_seats >= ?', parseInt(minSeats, 10));
    if (parcels === '1') where.push('t.accepts_parcels = TRUE');
    if (earliest) add('t.departure_time >= ?', new Date(earliest).toISOString());
    if (latest) add('t.departure_time <= ?', new Date(latest).toISOString());
    if (status) add('t.status = ?', status);
    else where.push("t.status IN ('Open','Leaving Soon','Departed')");
    where.push('t.flagged = FALSE');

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
    const { rows } = await query(sql, params);
    res.json({ trips: rows });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.get('/mine', requireAuth, requireRole('driver'), async (req, res) => {
  try {
    const { rows } = await query('SELECT * FROM trips WHERE driver_id = $1 ORDER BY departure_time ASC', [req.user.id]);
    res.json({ trips: rows });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

router.post('/', requireAuth, requireRole('driver'), async (req, res) => {
  try {
    const u = await query('SELECT driver_status FROM users WHERE id=$1', [req.user.id]);
    if (u.rows[0]?.driver_status !== 'Approved') return res.status(403).json({ error: 'Account not approved to post trips.' });
    const { origin, destination, departure_time, total_seats, available_seats, accepts_parcels, max_parcel_note, contribution_zar, notes } = req.body || {};
    if (!origin || !destination || !departure_time) return res.status(400).json({ error: 'Missing required fields' });
    const total = parseInt(total_seats, 10);
    const avail = parseInt(available_seats ?? total_seats, 10);
    if (!Number.isInteger(total) || total < 1) return res.status(400).json({ error: 'total_seats must be >= 1' });
    if (!Number.isInteger(avail) || avail < 0 || avail > total) return res.status(400).json({ error: 'available_seats invalid' });
    const { rows } = await query(
      `INSERT INTO trips (driver_id,origin,destination,departure_time,total_seats,available_seats,accepts_parcels,max_parcel_note,contribution_zar,notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [req.user.id, origin, destination, departure_time, total, avail, !!accepts_parcels, max_parcel_note || null, parseInt(contribution_zar, 10) || 0, notes || null]
    );
    res.status(201).json({ trip: rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.patch('/:id', requireAuth, requireRole('driver'), async (req, res) => {
  try {
    const tRes = await query('SELECT * FROM trips WHERE id = $1', [req.params.id]);
    const trip = tRes.rows[0];
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    if (trip.driver_id !== req.user.id) return res.status(403).json({ error: 'Not your trip' });
    if (trip.status !== 'Open') return res.status(400).json({ error: 'Only Open trips can be edited' });
    const { origin, destination, departure_time, total_seats, available_seats, accepts_parcels, max_parcel_note, contribution_zar, notes } = req.body || {};
    const total = parseInt(total_seats, 10);
    const avail = parseInt(available_seats, 10);
    if (total < 1 || avail < 0 || avail > total) return res.status(400).json({ error: 'Invalid seat numbers' });
    const { rows } = await query(
      `UPDATE trips SET origin=$1, destination=$2, departure_time=$3, total_seats=$4, available_seats=$5,
        accepts_parcels=$6, max_parcel_note=$7, contribution_zar=$8, notes=$9 WHERE id=$10 RETURNING *`,
      [origin || trip.origin, destination || trip.destination, departure_time || trip.departure_time, total, avail, !!accepts_parcels, max_parcel_note || null, parseInt(contribution_zar, 10) || 0, notes || null, trip.id]
    );
    res.json({ trip: rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.delete('/:id', requireAuth, requireRole('driver'), async (req, res) => {
  try {
    const tRes = await query('SELECT * FROM trips WHERE id = $1', [req.params.id]);
    const trip = tRes.rows[0];
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    if (trip.driver_id !== req.user.id) return res.status(403).json({ error: 'Not your trip' });
    if (!['Open', 'Cancelled'].includes(trip.status)) return res.status(400).json({ error: 'Only Open or Cancelled trips can be deleted' });
    await query('DELETE FROM trips WHERE id = $1', [trip.id]);
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.patch('/:id/status', requireAuth, requireRole('driver', 'admin'), async (req, res) => {
  try {
    const { status } = req.body || {};
    const allowed = ['Open', 'Leaving Soon', 'Departed', 'Completed', 'Cancelled'];
    if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid status' });
    const tRes = await query('SELECT * FROM trips WHERE id = $1', [req.params.id]);
    const trip = tRes.rows[0];
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    if (req.user.role === 'driver' && trip.driver_id !== req.user.id) return res.status(403).json({ error: 'Not your trip' });
    const { rows } = await query('UPDATE trips SET status = $1 WHERE id = $2 RETURNING *', [status, trip.id]);
    res.json({ trip: rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.get('/:id/requests', requireAuth, requireRole('driver', 'admin'), async (req, res) => {
  try {
    const tRes = await query('SELECT * FROM trips WHERE id = $1', [req.params.id]);
    const trip = tRes.rows[0];
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    if (req.user.role === 'driver' && trip.driver_id !== req.user.id) return res.status(403).json({ error: 'Forbidden' });
    const { rows } = await query(`
      SELECT r.*, u.name AS passenger_name
      FROM requests r JOIN users u ON u.id = r.passenger_id
      WHERE r.trip_id = $1 ORDER BY r.created_at DESC
    `, [trip.id]);
    res.json({ requests: rows });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
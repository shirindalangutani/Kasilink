const express = require('express');
const { query, pool } = require('../db');
const { requireAuth, requireRole } = require('../auth');

const router = express.Router();

router.get('/mine', requireAuth, async (req, res) => {
  try {
    const { rows } = await query(`
      SELECT r.*, t.origin, t.destination, t.departure_time, t.status AS trip_status,
             t.driver_id, u.name AS driver_name, u.contact_phone AS driver_phone
      FROM requests r
      JOIN trips t ON t.id = r.trip_id
      JOIN users u ON u.id = t.driver_id
      WHERE r.passenger_id = $1
      ORDER BY r.created_at DESC
    `, [req.user.id]);
    res.json({ requests: rows });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.post('/', requireAuth, async (req, res) => {
  const client = await pool.connect();
  try {
    const { trip_id, type, seats, item_description, pickup_note, dropoff_note, offered_zar } = req.body || {};
    if (!trip_id || !['seat', 'parcel'].includes(type)) {
      return res.status(400).json({ error: 'trip_id and valid type required' });
    }
    await client.query('BEGIN');
    const tripRes = await client.query('SELECT * FROM trips WHERE id = $1 FOR UPDATE', [trip_id]);
    const trip = tripRes.rows[0];
    if (!trip) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Trip not found' }); }
    if (!['Open', 'Leaving Soon'].includes(trip.status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Cannot book — trip is ${trip.status}` });
    }

    const dup = await client.query(
      `SELECT id FROM requests WHERE trip_id=$1 AND passenger_id=$2 AND status IN ('Pending','Approved')`,
      [trip.id, req.user.id]
    );
    if (dup.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'You already have an active request on this trip.' });
    }

    if (type === 'parcel') {
      if (!trip.accepts_parcels) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Driver does not accept parcels' }); }
      if (!item_description) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Item description required' }); }
      const ins = await client.query(
        `INSERT INTO requests (trip_id,passenger_id,type,seats,item_description,pickup_note,dropoff_note,offered_zar)
         VALUES ($1,$2,'parcel',0,$3,$4,$5,$6) RETURNING *`,
        [trip.id, req.user.id, item_description, pickup_note || null, dropoff_note || null, parseInt(offered_zar, 10) || 0]
      );
      await client.query('COMMIT');
      return res.status(201).json({ request: ins.rows[0] });
    } else {
      const n = parseInt(seats, 10) || 1;
      if (n < 1) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'seats must be >= 1' }); }
      if (n > trip.available_seats) { await client.query('ROLLBACK'); return res.status(400).json({ error: `Only ${trip.available_seats} seat(s) available` }); }
      const ins = await client.query(
        `INSERT INTO requests (trip_id,passenger_id,type,seats,offered_zar)
         VALUES ($1,$2,'seat',$3,$4) RETURNING *`,
        [trip.id, req.user.id, n, parseInt(offered_zar, 10) || 0]
      );
      await client.query('COMMIT');
      return res.status(201).json({ request: ins.rows[0] });
    }
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(e); res.status(500).json({ error: 'Server error' });
  } finally { client.release(); }
});

router.patch('/:id/cancel', requireAuth, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const rRes = await client.query('SELECT * FROM requests WHERE id = $1 FOR UPDATE', [req.params.id]);
    const r = rRes.rows[0];
    if (!r) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    if (r.passenger_id !== req.user.id) { await client.query('ROLLBACK'); return res.status(403).json({ error: 'Forbidden' }); }
    if (!['Pending', 'Approved'].includes(r.status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Cannot cancel ${r.status} request` });
    }
    if (r.status === 'Approved' && r.type === 'seat') {
      await client.query('UPDATE trips SET available_seats = available_seats + $1 WHERE id = $2', [r.seats, r.trip_id]);
    }
    const upd = await client.query(`UPDATE requests SET status='Cancelled' WHERE id=$1 RETURNING *`, [r.id]);
    await client.query('COMMIT');
    res.json({ request: upd.rows[0] });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    res.status(500).json({ error: 'Server error' });
  } finally { client.release(); }
});

router.patch('/:id/decision', requireAuth, requireRole('driver'), async (req, res) => {
  const client = await pool.connect();
  try {
    const { decision, driver_notes } = req.body || {};
    if (!['Approved', 'Declined'].includes(decision)) return res.status(400).json({ error: 'decision must be Approved or Declined' });
    const uRes = await client.query('SELECT driver_status FROM users WHERE id = $1', [req.user.id]);
    if (uRes.rows[0]?.driver_status !== 'Approved') return res.status(403).json({ error: 'Account not approved' });

    await client.query('BEGIN');
    const rRes = await client.query('SELECT * FROM requests WHERE id = $1 FOR UPDATE', [req.params.id]);
    const r = rRes.rows[0];
    if (!r) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Not found' }); }
    const tRes = await client.query('SELECT * FROM trips WHERE id = $1 FOR UPDATE', [r.trip_id]);
    const trip = tRes.rows[0];
    if (!trip || trip.driver_id !== req.user.id) { await client.query('ROLLBACK'); return res.status(403).json({ error: 'Forbidden' }); }
    if (r.status !== 'Pending') { await client.query('ROLLBACK'); return res.status(400).json({ error: `Request already ${r.status}` }); }

    if (decision === 'Approved' && r.type === 'seat') {
      if (trip.available_seats < r.seats) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Only ${trip.available_seats} seat(s) left — cannot approve` });
      }
      await client.query('UPDATE trips SET available_seats = available_seats - $1 WHERE id = $2', [r.seats, trip.id]);
    }
    const upd = await client.query('UPDATE requests SET status=$1, driver_notes=$2 WHERE id=$3 RETURNING *', [decision, driver_notes || null, r.id]);
    await client.query('COMMIT');
    res.json({ request: upd.rows[0] });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(e); res.status(500).json({ error: 'Server error' });
  } finally { client.release(); }
});

module.exports = router;
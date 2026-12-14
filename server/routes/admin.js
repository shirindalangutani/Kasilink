const express = require('express');
const { query } = require('../db');
const { requireAuth, requireRole } = require('../auth');

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

router.get('/summary', async (req, res) => {
  try {
    const activeTrips = (await query("SELECT COUNT(*)::int AS c FROM trips WHERE status IN ('Open','Leaving Soon') AND flagged = FALSE")).rows[0].c;
    const openSeats = (await query("SELECT COALESCE(SUM(available_seats),0)::int AS c FROM trips WHERE status IN ('Open','Leaving Soon') AND flagged = FALSE")).rows[0].c;
    const pending = (await query("SELECT COUNT(*)::int AS c FROM requests WHERE status='Pending'")).rows[0].c;
    const flagged = (await query("SELECT COUNT(*)::int AS c FROM trips WHERE flagged = TRUE")).rows[0].c;
    const pendingDrivers = (await query("SELECT COUNT(*)::int AS c FROM users WHERE driver_status = 'Pending Review'")).rows[0].c;
    const approvedDrivers = (await query("SELECT COUNT(*)::int AS c FROM users WHERE driver_status = 'Approved' AND disabled = FALSE")).rows[0].c;
    const disabledDrivers = (await query("SELECT COUNT(*)::int AS c FROM users WHERE disabled = TRUE")).rows[0].c;
    const totalRequests = (await query("SELECT COUNT(*)::int AS c FROM requests")).rows[0].c;
    const totalParcels = (await query("SELECT COUNT(*)::int AS c FROM requests WHERE type='parcel'")).rows[0].c;
    const seatsBooked = (await query("SELECT COALESCE(SUM(seats),0)::int AS c FROM requests WHERE type='seat' AND status='Approved'")).rows[0].c;
    const openReports = (await query("SELECT COUNT(*)::int AS c FROM reports WHERE status='Open'")).rows[0].c;
    res.json({ activeTrips, openSeats, pending, flagged, pendingDrivers, approvedDrivers, disabledDrivers, totalRequests, totalParcels, seatsBooked, openReports });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.get('/users', async (req, res) => {
  try {
    const { rows } = await query('SELECT * FROM users ORDER BY disabled DESC, driver_status DESC, role, name');
    res.json({ users: rows.map(u => ({
      id: u.id, name: u.name, email: u.email, role: u.role, verified: !!u.verified,
      driver_status: u.driver_status, contact_phone: u.contact_phone,
      vehicle_type: u.vehicle_type, vehicle_colour: u.vehicle_colour,
      license_plate: u.license_plate, parcel_capable: !!u.parcel_capable,
      parcel_limit_note: u.parcel_limit_note, route_note: u.route_note,
      disabled: !!u.disabled, disabled_reason: u.disabled_reason,
      last_lat: u.last_lat, last_lng: u.last_lng, last_location_at: u.last_location_at,
      application_history: u.application_history || []
    })) });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

router.patch('/users/:id/verify', async (req, res) => {
  try {
    const { verified } = req.body || {};
    const { rows } = await query('UPDATE users SET verified = $1 WHERE id = $2 RETURNING id,name,email,role,verified', [!!verified, req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    res.json({ user: { ...rows[0], verified: !!rows[0].verified } });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

router.patch('/users/:id/driver-status', async (req, res) => {
  try {
    const { driver_status, reason } = req.body || {};
    if (!['Approved', 'Rejected', 'Suspended'].includes(driver_status)) {
      return res.status(400).json({ error: 'Invalid driver status' });
    }
    const uRes = await query('SELECT * FROM users WHERE id = $1', [req.params.id]);
    const user = uRes.rows[0];
    if (!user) return res.status(404).json({ error: 'User not found' });

    let history = Array.isArray(user.application_history) ? user.application_history : [];
    if (driver_status === 'Rejected') history.push({ reason: reason || 'No reason given', date: new Date().toISOString() });
    const newRole = driver_status === 'Approved' ? 'driver' : user.role;

    // When approving, reset the seen flag so the approval notice shows on next login
    const markSeen = driver_status === 'Approved' ? false : user.driver_approved_seen;

    await query(
      'UPDATE users SET driver_status=$1, role=$2, application_history=$3, verified=$4, driver_approved_seen=$5 WHERE id=$6',
      [driver_status, newRole, JSON.stringify(history),
        driver_status === 'Approved' ? true : user.verified, markSeen, user.id]
    );
    res.json({ ok: true, driver_status, role: newRole });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

// Disable / re-enable an account
router.patch('/users/:id/disable', async (req, res) => {
  try {
    const { disabled, reason } = req.body || {};
    const { rows } = await query(
      'UPDATE users SET disabled = $1, disabled_reason = $2 WHERE id = $3 RETURNING id, name, disabled, disabled_reason',
      [!!disabled, disabled ? (reason || 'Disabled by admin') : null, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    res.json({ user: rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

// Admin messages a driver (or any user)
router.post('/messages', async (req, res) => {
  try {
    const { recipient_id, body } = req.body || {};
    if (!recipient_id || !body || !body.trim()) {
      return res.status(400).json({ error: 'recipient_id and body required' });
    }
    const { rows } = await query(
      'INSERT INTO admin_messages (admin_id, recipient_id, body) VALUES ($1,$2,$3) RETURNING *',
      [req.user.id, recipient_id, body.trim()]
    );
    res.status(201).json({ message: rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.get('/messages', async (req, res) => {
  try {
    const { rows } = await query(`
      SELECT am.*, u.name AS recipient_name, u.role AS recipient_role
      FROM admin_messages am JOIN users u ON u.id = am.recipient_id
      ORDER BY am.created_at DESC LIMIT 100
    `);
    res.json({ messages: rows });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

// Live driver tracking list
router.get('/tracking', async (req, res) => {
  try {
    const { rows } = await query(`
      SELECT u.id, u.name, u.contact_phone, u.last_lat, u.last_lng, u.last_location_at,
             t.id AS trip_id, t.origin, t.destination, t.departure_time, t.status AS trip_status,
             t.origin_lat, t.origin_lng, t.dest_lat, t.dest_lng, t.distance_km
      FROM users u
      LEFT JOIN LATERAL (
        SELECT * FROM trips
        WHERE driver_id = u.id AND status IN ('Leaving Soon','Departed')
        ORDER BY departure_time DESC LIMIT 1
      ) t ON TRUE
      WHERE u.role = 'driver' AND u.disabled = FALSE
      ORDER BY (u.last_location_at IS NULL), u.last_location_at DESC
    `);
    res.json({ drivers: rows });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

// Reports & complaints
router.get('/reports', async (req, res) => {
  try {
    const { rows } = await query(`
      SELECT r.*, u.name AS reporter_name, u.role AS reporter_role,
             t.origin AS trip_origin, t.destination AS trip_destination
      FROM reports r
      JOIN users u ON u.id = r.reporter_id
      LEFT JOIN trips t ON t.id = r.trip_id
      ORDER BY (r.status = 'Open') DESC, r.created_at DESC
    `);
    res.json({ reports: rows });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

router.patch('/reports/:id', async (req, res) => {
  try {
    const { status, admin_notes } = req.body || {};
    if (!['Open', 'Resolved', 'Dismissed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    const { rows } = await query(
      `UPDATE reports SET status=$1, admin_notes=$2,
        resolved_at = CASE WHEN $1 <> 'Open' THEN NOW() ELSE NULL END
       WHERE id=$3 RETURNING *`,
      [status, admin_notes || null, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    res.json({ report: rows[0] });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

router.get('/flagged', async (req, res) => {
  try {
    const { rows } = await query(`
      SELECT t.*, u.name AS driver_name
      FROM trips t JOIN users u ON u.id = t.driver_id
      WHERE t.flagged = TRUE ORDER BY t.created_at DESC
    `);
    res.json({ trips: rows });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

router.patch('/trips/:id/flag', async (req, res) => {
  try {
    const { flagged, reason } = req.body || {};
    await query('UPDATE trips SET flagged=$1, flag_reason=$2 WHERE id=$3',
      [!!flagged, flagged ? (reason || 'Flagged by admin') : null, req.params.id]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

router.delete('/trips/:id', async (req, res) => {
  try {
    await query('DELETE FROM trips WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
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
    const approvedDrivers = (await query("SELECT COUNT(*)::int AS c FROM users WHERE driver_status = 'Approved'")).rows[0].c;
    const totalRequests = (await query("SELECT COUNT(*)::int AS c FROM requests")).rows[0].c;
    const totalParcels = (await query("SELECT COUNT(*)::int AS c FROM requests WHERE type='parcel'")).rows[0].c;
    const seatsBooked = (await query("SELECT COALESCE(SUM(seats),0)::int AS c FROM requests WHERE type='seat' AND status='Approved'")).rows[0].c;
    res.json({ activeTrips, openSeats, pending, flagged, pendingDrivers, approvedDrivers, totalRequests, totalParcels, seatsBooked });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.get('/users', async (req, res) => {
  try {
    const { rows } = await query('SELECT * FROM users ORDER BY driver_status DESC, role, name');
    res.json({ users: rows.map(u => ({
      id: u.id, name: u.name, email: u.email, role: u.role, verified: !!u.verified,
      driver_status: u.driver_status, contact_phone: u.contact_phone,
      vehicle_type: u.vehicle_type, vehicle_colour: u.vehicle_colour,
      license_plate: u.license_plate, parcel_capable: !!u.parcel_capable,
      parcel_limit_note: u.parcel_limit_note, route_note: u.route_note,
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
    if (!['Approved', 'Rejected', 'Suspended'].includes(driver_status)) return res.status(400).json({ error: 'Invalid driver status' });
    const uRes = await query('SELECT * FROM users WHERE id = $1', [req.params.id]);
    const user = uRes.rows[0];
    if (!user) return res.status(404).json({ error: 'User not found' });

    let history = Array.isArray(user.application_history) ? user.application_history : [];
    if (driver_status === 'Rejected') history.push({ reason: reason || 'No reason given', date: new Date().toISOString() });
    const newRole = driver_status === 'Approved' ? 'driver' : user.role;
    await query(
      'UPDATE users SET driver_status=$1, role=$2, application_history=$3, verified=$4 WHERE id=$5',
      [driver_status, newRole, JSON.stringify(history), driver_status === 'Approved' ? true : user.verified, user.id]
    );
    res.json({ ok: true, driver_status, role: newRole });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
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
const express = require('express');
const { db } = require('../db');
const { requireAuth, requireRole } = require('../auth');

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

router.get('/summary', (req, res) => {
  const activeTrips = db.prepare("SELECT COUNT(*) AS c FROM trips WHERE status IN ('Open','Leaving Soon') AND flagged = 0").get().c;
  const openSeats = db.prepare("SELECT COALESCE(SUM(available_seats),0) AS c FROM trips WHERE status IN ('Open','Leaving Soon') AND flagged = 0").get().c;
  const pending = db.prepare("SELECT COUNT(*) AS c FROM requests WHERE status='Pending'").get().c;
  const flagged = db.prepare("SELECT COUNT(*) AS c FROM trips WHERE flagged = 1").get().c;
  const pendingDrivers = db.prepare("SELECT COUNT(*) AS c FROM users WHERE driver_status = 'Pending Review'").get().c;
  const approvedDrivers = db.prepare("SELECT COUNT(*) AS c FROM users WHERE driver_status = 'Approved'").get().c;
  const totalRequests = db.prepare("SELECT COUNT(*) AS c FROM requests").get().c;
  const totalParcels = db.prepare("SELECT COUNT(*) AS c FROM requests WHERE type='parcel'").get().c;
  const seatsBooked = db.prepare("SELECT COALESCE(SUM(seats),0) AS c FROM requests WHERE type='seat' AND status='Approved'").get().c;

  res.json({
    activeTrips, openSeats, pending, flagged, pendingDrivers, approvedDrivers,
    totalRequests, totalParcels, seatsBooked
  });
});

router.get('/users', (req, res) => {
  const users = db.prepare('SELECT * FROM users ORDER BY driver_status DESC, role, name').all();
  res.json({ users: users.map(u => ({
    id: u.id, name: u.name, email: u.email, role: u.role, verified: !!u.verified,
    driver_status: u.driver_status, contact_phone: u.contact_phone,
    vehicle_type: u.vehicle_type, vehicle_colour: u.vehicle_colour,
    license_plate: u.license_plate, parcel_capable: !!u.parcel_capable,
    parcel_limit_note: u.parcel_limit_note, route_note: u.route_note,
    application_history: u.application_history ? JSON.parse(u.application_history) : []
  })) });
});

router.patch('/users/:id/verify', (req, res) => {
  const { verified } = req.body || {};
  db.prepare('UPDATE users SET verified = ? WHERE id = ?').run(verified ? 1 : 0, req.params.id);
  const user = db.prepare('SELECT id,name,email,role,verified FROM users WHERE id = ?').get(req.params.id);
  res.json({ user: { ...user, verified: !!user.verified } });
});

router.patch('/users/:id/driver-status', (req, res) => {
  const { driver_status, reason } = req.body || {};
  if (!['Approved', 'Rejected', 'Suspended'].includes(driver_status)) {
    return res.status(400).json({ error: 'Invalid driver status' });
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  let history = user.application_history ? JSON.parse(user.application_history) : [];
  if (driver_status === 'Rejected') {
    history.push({ reason: reason || 'No reason given', date: new Date().toISOString() });
  }
  const newRole = driver_status === 'Approved' ? 'driver' : user.role;
  db.prepare(`
    UPDATE users SET driver_status = ?, role = ?, application_history = ?, verified = ? WHERE id = ?
  `).run(driver_status, newRole, JSON.stringify(history),
    driver_status === 'Approved' ? 1 : user.verified, user.id);

  res.json({ ok: true, driver_status, role: newRole });
});

router.get('/flagged', (req, res) => {
  const trips = db.prepare(`
    SELECT t.*, u.name AS driver_name
    FROM trips t JOIN users u ON u.id = t.driver_id
    WHERE t.flagged = 1 ORDER BY t.created_at DESC
  `).all();
  res.json({ trips });
});

router.patch('/trips/:id/flag', (req, res) => {
  const { flagged, reason } = req.body || {};
  db.prepare('UPDATE trips SET flagged = ?, flag_reason = ? WHERE id = ?')
    .run(flagged ? 1 : 0, flagged ? (reason || 'Flagged by admin') : null, req.params.id);
  res.json({ ok: true });
});

router.delete('/trips/:id', (req, res) => {
  db.prepare('DELETE FROM trips WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

module.exports = router;
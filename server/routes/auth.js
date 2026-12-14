const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { sign, requireAuth } = require('../auth');

const router = express.Router();

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  res.json({
    token: sign(user),
    user: {
      id: user.id, name: user.name, role: user.role,
      verified: !!user.verified, driver_status: user.driver_status,
      contact_phone: user.contact_phone
    }
  });
});

router.get('/me', requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ error: 'Not found' });
  res.json({ user: {
    id: user.id, name: user.name, email: user.email, role: user.role, verified: !!user.verified,
    driver_status: user.driver_status, contact_phone: user.contact_phone,
    vehicle_type: user.vehicle_type, vehicle_colour: user.vehicle_colour,
    license_plate: user.license_plate, parcel_capable: !!user.parcel_capable,
    parcel_limit_note: user.parcel_limit_note, route_note: user.route_note,
    application_history: user.application_history ? JSON.parse(user.application_history) : []
  }});
});

router.post('/apply-driver', requireAuth, (req, res) => {
  const { vehicle_type, vehicle_colour, license_plate, parcel_capable, parcel_limit_note, route_note, contact_phone } = req.body || {};
  if (!vehicle_type || !license_plate) return res.status(400).json({ error: 'Vehicle details required' });

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (user.driver_status === 'Approved' || user.driver_status === 'Pending Review') {
    return res.status(400).json({ error: 'Cannot apply while status is ' + user.driver_status });
  }

  db.prepare(`
    UPDATE users
    SET driver_status = 'Pending Review', vehicle_type = ?, vehicle_colour = ?, license_plate = ?,
        parcel_capable = ?, parcel_limit_note = ?, route_note = ?, contact_phone = ?
    WHERE id = ?
  `).run(vehicle_type, vehicle_colour || '', license_plate, parcel_capable ? 1 : 0,
    parcel_limit_note || null, route_note || null, contact_phone || '000-000-0000', user.id);

  res.json({ ok: true, status: 'Pending Review' });
});

module.exports = router;
const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { sign, requireAuth } = require('../auth');

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function strongPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) return 'Password must be at least 8 characters';
  if (!/[A-Za-z]/.test(pw)) return 'Password must contain a letter';
  if (!/[0-9]/.test(pw)) return 'Password must contain a number';
  return null;
}

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
    const emailNorm = String(email).toLowerCase().trim();
    const { rows } = await query('SELECT * FROM users WHERE email = $1', [emailNorm]);
    const user = rows[0];
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    if (user.disabled) {
      return res.status(403).json({
        error: 'Your account has been disabled' + (user.disabled_reason ? `: ${user.disabled_reason}` : '.')
      });
    }
    await query('UPDATE users SET last_login = NOW() WHERE id = $1', [user.id]);
    res.json({
      token: sign(user),
      user: {
        id: user.id, name: user.name, role: user.role,
        verified: !!user.verified, driver_status: user.driver_status,
        contact_phone: user.contact_phone
      }
    });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

router.post('/register', async (req, res) => {
  try {
    const { name, email, password, phone } = req.body || {};
    const cleanName = String(name || '').trim();
    const emailNorm = String(email || '').toLowerCase().trim();
    const cleanPhone = String(phone || '').trim();

    if (!cleanName || cleanName.length < 2) return res.status(400).json({ error: 'Full name is required' });
    if (!EMAIL_RE.test(emailNorm)) return res.status(400).json({ error: 'Invalid email format' });
    const pwErr = strongPassword(password);
    if (pwErr) return res.status(400).json({ error: pwErr });

    const existing = await query('SELECT id FROM users WHERE email = $1', [emailNorm]);
    if (existing.rows[0]) return res.status(400).json({ error: 'An account with that email already exists' });

    const hash = bcrypt.hashSync(password, 10);
    const { rows } = await query(
      `INSERT INTO users (name,email,password_hash,role,verified,driver_status,contact_phone,last_login)
       VALUES ($1,$2,$3,'passenger',FALSE,'None',$4,NOW()) RETURNING *`,
      [cleanName, emailNorm, hash, cleanPhone || '000-000-0000']
    );
    const user = rows[0];
    res.status(201).json({
      token: sign(user),
      user: {
        id: user.id, name: user.name, role: user.role,
        verified: !!user.verified, driver_status: user.driver_status,
        contact_phone: user.contact_phone
      }
    });
  } catch (e) {
    if (e.code === '23505') return res.status(400).json({ error: 'Email already registered' });
    console.error(e); res.status(500).json({ error: 'Server error' });
  }
});

router.get('/me', requireAuth, async (req, res) => {
  try {
    const { rows } = await query('SELECT * FROM users WHERE id = $1', [req.user.id]);
    const user = rows[0];
    if (!user) return res.status(404).json({ error: 'Not found' });
    if (user.disabled) return res.status(403).json({ error: 'Account disabled' });
    res.json({ user: {
      id: user.id, name: user.name, email: user.email, role: user.role, verified: !!user.verified,
      driver_status: user.driver_status, contact_phone: user.contact_phone,
      vehicle_type: user.vehicle_type, vehicle_colour: user.vehicle_colour,
      license_plate: user.license_plate, parcel_capable: !!user.parcel_capable,
      parcel_limit_note: user.parcel_limit_note, route_note: user.route_note,
      application_history: user.application_history || []
    }});
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

router.post('/apply-driver', requireAuth, async (req, res) => {
  try {
    const { vehicle_type, vehicle_colour, license_plate, parcel_capable, parcel_limit_note, route_note, contact_phone } = req.body || {};
    if (!vehicle_type || !license_plate) return res.status(400).json({ error: 'Vehicle details required' });
    const { rows } = await query('SELECT * FROM users WHERE id = $1', [req.user.id]);
    const user = rows[0];
    if (!user) return res.status(404).json({ error: 'Not found' });
    if (user.disabled) return res.status(403).json({ error: 'Account disabled' });
    if (user.driver_status === 'Approved' || user.driver_status === 'Pending Review') {
      return res.status(400).json({ error: 'Cannot apply while status is ' + user.driver_status });
    }
    await query(
      `UPDATE users SET driver_status='Pending Review', vehicle_type=$1, vehicle_colour=$2, license_plate=$3,
        parcel_capable=$4, parcel_limit_note=$5, route_note=$6, contact_phone=$7 WHERE id=$8`,
      [vehicle_type, vehicle_colour || '', license_plate, !!parcel_capable,
        parcel_limit_note || null, route_note || null,
        contact_phone || user.contact_phone || '000-000-0000', user.id]
    );
    res.json({ ok: true, status: 'Pending Review' });
  } catch (e) { res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
const jwt = require('jsonwebtoken');
const { query } = require('./db');
require('dotenv').config();

const SECRET = process.env.JWT_SECRET || 'dev-only-secret';

function sign(user) {
  return jwt.sign({ id: user.id, role: user.role, name: user.name }, SECRET, { expiresIn: '7d' });
}

function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    next();
  };
}

// Re-fetch role + driver_status from DB on every protected request
async function requireAuthFresh(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    const payload = jwt.verify(token, SECRET);
    const { rows } = await query(
      'SELECT id, name, role, verified, driver_status FROM users WHERE id = $1',
      [payload.id]
    );
    const user = rows[0];
    if (!user) return res.status(401).json({ error: 'User not found' });
    req.user = {
      id: user.id,
      name: user.name,
      role: user.role,
      verified: !!user.verified,
      driver_status: user.driver_status
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

module.exports = { sign, requireAuth, requireRole, requireAuthFresh };
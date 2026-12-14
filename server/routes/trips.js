const express = require('express');
const { query } = require('../db');
const { requireAuthFresh } = require('../auth');

const router = express.Router();

// ---------- HELPERS ----------
// Free geocoder: OpenStreetMap Nominatim (no API key required)
async function geocode(place) {
  if (!place || typeof place !== 'string') return null;
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(place + ', South Africa')}`;
    const r = await fetch(url, { headers: { 'User-Agent': 'KasiLink/1.0 (community ride-share test app)' } });
    const data = await r.json();
    if (!Array.isArray(data) || !data.length) return null;
    return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
  } catch {
    return null;
  }
}

function haversineKm(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const R = 6371;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const lat1 = a.lat * Math.PI / 180;
  const lat2 = b.lat * Math.PI / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(x)) * 10) / 10;
}

// ---------- PUBLIC LIST WITH FILTERS + SORTING ----------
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
             u.vehicle_type, u.vehicle_colour, u.license_plate, u.contact_phone AS driver_phone,
             u.last_lat AS driver_lat, u.last_lng AS driver_lng, u.last_location_at AS driver_location_at
      FROM trips t JOIN users u ON u.id = t.driver_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY ${orderBy}
    `;
    const { rows } = await query(sql, params);
    res.json({ trips: rows });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

// ---------- DRIVER'S OWN TRIPS ----------
router.get('/mine', requireAuthFresh, async (req, res) => {
  try {
    if (req.user.role !== 'driver' && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const { rows } = await query(
      'SELECT * FROM trips WHERE driver_id = $1 ORDER BY departure_time ASC',
      [req.user.id]
    );
    res.json({ trips: rows });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

// ---------- CREATE TRIP (approved drivers only, not disabled) ----------
router.post('/', requireAuthFresh, async (req, res) => {
  try {
    if (req.user.role !== 'driver') return res.status(403).json({ error: 'Forbidden' });
    if (req.user.driver_status !== 'Approved') {
      return res.status(403).json({ error: 'Account not approved to post trips.' });
    }

    // Block disabled accounts
    const uRes = await query('SELECT disabled, disabled_reason FROM users WHERE id = $1', [req.user.id]);
    if (uRes.rows[0]?.disabled) {
      return res.status(403).json({
        error: 'Your account has been disabled by an admin' + (uRes.rows[0].disabled_reason ? `: ${uRes.rows[0].disabled_reason}` : '.')
      });
    }

    const {
      origin, destination, departure_time, total_seats, available_seats,
      accepts_parcels, max_parcel_note, contribution_zar, notes
    } = req.body || {};
    if (!origin || !destination || !departure_time) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    const total = parseInt(total_seats, 10);
    const avail = parseInt(available_seats ?? total_seats, 10);
    if (!Number.isInteger(total) || total < 1) return res.status(400).json({ error: 'total_seats must be >= 1' });
    if (!Number.isInteger(avail) || avail < 0 || avail > total) {
      return res.status(400).json({ error: 'available_seats invalid' });
    }

    // Geocode origin & destination (non-blocking on failure)
    const oCoord = await geocode(origin);
    const dCoord = await geocode(destination);
    const dist = haversineKm(oCoord, dCoord);

    const { rows } = await query(
      `INSERT INTO trips (driver_id,origin,destination,departure_time,total_seats,available_seats,
                          accepts_parcels,max_parcel_note,contribution_zar,notes,
                          origin_lat,origin_lng,dest_lat,dest_lng,distance_km)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
      [req.user.id, origin, destination, departure_time, total, avail,
        !!accepts_parcels, max_parcel_note || null, parseInt(contribution_zar, 10) || 0, notes || null,
        oCoord?.lat ?? null, oCoord?.lng ?? null, dCoord?.lat ?? null, dCoord?.lng ?? null, dist]
    );
    res.status(201).json({ trip: rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

// ---------- EDIT TRIP (only Open, owned by this driver, not disabled) ----------
router.patch('/:id', requireAuthFresh, async (req, res) => {
  try {
    if (req.user.role !== 'driver' && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const tRes = await query('SELECT * FROM trips WHERE id = $1', [req.params.id]);
    const trip = tRes.rows[0];
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    if (trip.driver_id !== req.user.id) return res.status(403).json({ error: 'Not your trip' });
    if (trip.status !== 'Open') return res.status(400).json({ error: 'Only Open trips can be edited' });

    const uRes = await query('SELECT disabled FROM users WHERE id = $1', [req.user.id]);
    if (uRes.rows[0]?.disabled) return res.status(403).json({ error: 'Account disabled' });

    const {
      origin, destination, departure_time, total_seats, available_seats,
      accepts_parcels, max_parcel_note, contribution_zar, notes
    } = req.body || {};
    const total = parseInt(total_seats, 10);
    const avail = parseInt(available_seats, 10);
    if (total < 1 || avail < 0 || avail > total) {
      return res.status(400).json({ error: 'Invalid seat numbers' });
    }

    const newOrigin = origin || trip.origin;
    const newDest = destination || trip.destination;

    // Re-geocode if origin/destination changed
    let oLat = trip.origin_lat, oLng = trip.origin_lng, dLat = trip.dest_lat, dLng = trip.dest_lng, dist = trip.distance_km;
    if (newOrigin !== trip.origin || newDest !== trip.destination) {
      const oCoord = await geocode(newOrigin);
      const dCoord = await geocode(newDest);
      oLat = oCoord?.lat ?? null; oLng = oCoord?.lng ?? null;
      dLat = dCoord?.lat ?? null; dLng = dCoord?.lng ?? null;
      dist = haversineKm(oCoord, dCoord);
    }

    const { rows } = await query(
      `UPDATE trips SET origin=$1, destination=$2, departure_time=$3, total_seats=$4, available_seats=$5,
                        accepts_parcels=$6, max_parcel_note=$7, contribution_zar=$8, notes=$9,
                        origin_lat=$10, origin_lng=$11, dest_lat=$12, dest_lng=$13, distance_km=$14
       WHERE id=$15 RETURNING *`,
      [newOrigin, newDest, departure_time || trip.departure_time,
        total, avail, !!accepts_parcels, max_parcel_note || null,
        parseInt(contribution_zar, 10) || 0, notes || null,
        oLat, oLng, dLat, dLng, dist, trip.id]
    );
    res.json({ trip: rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

// ---------- DELETE TRIP (only Open or Cancelled, owned by driver) ----------
router.delete('/:id', requireAuthFresh, async (req, res) => {
  try {
    if (req.user.role !== 'driver' && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden' });
    }
    const tRes = await query('SELECT * FROM trips WHERE id = $1', [req.params.id]);
    const trip = tRes.rows[0];
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    if (trip.driver_id !== req.user.id) return res.status(403).json({ error: 'Not your trip' });
    if (!['Open', 'Cancelled'].includes(trip.status)) {
      return res.status(400).json({ error: 'Only Open or Cancelled trips can be deleted' });
    }
    await query('DELETE FROM trips WHERE id = $1', [trip.id]);
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

// ---------- UPDATE LIVE STATUS ----------
router.patch('/:id/status', requireAuthFresh, async (req, res) => {
  try {
    const { status } = req.body || {};
    const allowed = ['Open', 'Leaving Soon', 'Departed', 'Completed', 'Cancelled'];
    if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid status' });

    const tRes = await query('SELECT * FROM trips WHERE id = $1', [req.params.id]);
    const trip = tRes.rows[0];
    if (!trip) return res.status(404).json({ error: 'Trip not found' });
    if (req.user.role !== 'admin' && trip.driver_id !== req.user.id) {
      return res.status(403).json({ error: 'Not your trip' });
    }

    const { rows } = await query('UPDATE trips SET status = $1 WHERE id = $2 RETURNING *', [status, trip.id]);
    res.json({ trip: rows[0] });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

// ---------- REQUESTS FOR A TRIP (trip's driver or admin) ----------
router.get('/:id/requests', requireAuthFresh, async (req, res) => {
  try {
    const tRes = await query('SELECT * FROM trips WHERE id = $1', [req.params.id]);
    const trip = tRes.rows[0];
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    if (req.user.role !== 'admin' && trip.driver_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const { rows } = await query(`
      SELECT r.*, u.name AS passenger_name, u.contact_phone AS passenger_phone
      FROM requests r JOIN users u ON u.id = r.passenger_id
      WHERE r.trip_id = $1 ORDER BY r.created_at DESC
    `, [trip.id]);
    res.json({ requests: rows });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
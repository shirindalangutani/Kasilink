const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}

const pool = new Pool({
  connectionString,
  ssl: connectionString.includes('supabase.co') ? { rejectUnauthorized: false } : false,
  max: 10
});

async function query(text, params) {
  return pool.query(text, params);
}

async function schema() {
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('passenger','driver','admin')) DEFAULT 'passenger',
      verified BOOLEAN NOT NULL DEFAULT FALSE,
      driver_status TEXT NOT NULL DEFAULT 'None'
        CHECK(driver_status IN ('None','Pending Review','Approved','Rejected','Suspended')),
      contact_phone TEXT,
      vehicle_type TEXT,
      vehicle_colour TEXT,
      license_plate TEXT,
      parcel_capable BOOLEAN DEFAULT FALSE,
      parcel_limit_note TEXT,
      route_note TEXT,
      application_history JSONB,
      driver_approved_seen BOOLEAN DEFAULT FALSE,
      disabled BOOLEAN NOT NULL DEFAULT FALSE,
      disabled_reason TEXT,
      last_lat DOUBLE PRECISION,
      last_lng DOUBLE PRECISION,
      last_location_at TIMESTAMPTZ,
      last_login TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS trips (
      id SERIAL PRIMARY KEY,
      driver_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      origin TEXT NOT NULL,
      destination TEXT NOT NULL,
      origin_lat DOUBLE PRECISION,
      origin_lng DOUBLE PRECISION,
      dest_lat DOUBLE PRECISION,
      dest_lng DOUBLE PRECISION,
      distance_km DOUBLE PRECISION,
      departure_time TIMESTAMPTZ NOT NULL,
      total_seats INTEGER NOT NULL,
      available_seats INTEGER NOT NULL,
      accepts_parcels BOOLEAN NOT NULL DEFAULT FALSE,
      max_parcel_note TEXT,
      contribution_zar INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'Open'
        CHECK(status IN ('Open','Leaving Soon','Departed','Completed','Cancelled')),
      flagged BOOLEAN NOT NULL DEFAULT FALSE,
      flag_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS requests (
      id SERIAL PRIMARY KEY,
      trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
      passenger_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('seat','parcel')),
      seats INTEGER NOT NULL DEFAULT 1,
      item_description TEXT,
      pickup_note TEXT,
      dropoff_note TEXT,
      offered_zar INTEGER NOT NULL DEFAULT 0,
      driver_notes TEXT,
      status TEXT NOT NULL DEFAULT 'Pending'
        CHECK(status IN ('Pending','Approved','Declined','Cancelled')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY,
      trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS admin_messages (
      id SERIAL PRIMARY KEY,
      admin_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      read_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS reports (
      id SERIAL PRIMARY KEY,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK(target_type IN ('trip','driver','passenger')),
      target_id INTEGER,
      trip_id INTEGER REFERENCES trips(id) ON DELETE SET NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open','Resolved','Dismissed')),
      admin_notes TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      resolved_at TIMESTAMPTZ
    );

    CREATE INDEX IF NOT EXISTS idx_trips_departure ON trips(departure_time);
    CREATE INDEX IF NOT EXISTS idx_requests_trip ON requests(trip_id);
    CREATE INDEX IF NOT EXISTS idx_messages_trip ON messages(trip_id);
    CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
  `);

  // Migrations for existing tables (safe to run repeatedly)
  const alters = [
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS driver_approved_seen BOOLEAN DEFAULT FALSE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled BOOLEAN NOT NULL DEFAULT FALSE`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled_reason TEXT`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_lat DOUBLE PRECISION`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_lng DOUBLE PRECISION`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_location_at TIMESTAMPTZ`,
    `ALTER TABLE trips ADD COLUMN IF NOT EXISTS origin_lat DOUBLE PRECISION`,
    `ALTER TABLE trips ADD COLUMN IF NOT EXISTS origin_lng DOUBLE PRECISION`,
    `ALTER TABLE trips ADD COLUMN IF NOT EXISTS dest_lat DOUBLE PRECISION`,
    `ALTER TABLE trips ADD COLUMN IF NOT EXISTS dest_lng DOUBLE PRECISION`,
    `ALTER TABLE trips ADD COLUMN IF NOT EXISTS distance_km DOUBLE PRECISION`
  ];
  for (const sql of alters) await query(sql);
}

async function seed() {
  const { rows } = await query('SELECT COUNT(*)::int AS c FROM users');
  if (rows[0].c > 0) return;
  const hash = (p) => bcrypt.hashSync(p, 10);

  const insertUser = async (name, email, pass, role, verified, driver_status, phone, vehicle_type, colour, plate, parcel, parcel_note, route_note, history) => {
    const r = await query(
      `INSERT INTO users (name,email,password_hash,role,verified,driver_status,contact_phone,vehicle_type,vehicle_colour,license_plate,parcel_capable,parcel_limit_note,route_note,application_history)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [name, email, hash(pass), role, verified, driver_status, phone, vehicle_type, colour, plate, parcel, parcel_note, route_note, history ? JSON.stringify(history) : null]
    );
    return r.rows[0].id;
  };

  await insertUser('Zanele Khumalo', 'admin@kasilink.test', 'KasiAdmin123!', 'admin', true, 'None', '000-000-0001', null, null, null, false, null, null, null);
  const passengerId = await insertUser('Thabo Mokoena', 'passenger@kasilink.test', 'KasiPass123!', 'passenger', true, 'None', '000-000-0002', null, null, null, false, null, null, null);
  const driverId = await insertUser('Lerato Dlamini', 'driver@kasilink.test', 'KasiDrive123!', 'driver', true, 'Approved', '000-000-0003', 'Toyota Avanza', 'White', 'CA 123-456', true, 'Fits in boot (up to 5kg)', 'Stellenbosch & Kayamandi routes daily', null);
  await insertUser('Sipho Nkosi', 'pending@kasilink.test', 'KasiPass123!', 'passenger', false, 'Pending Review', '000-000-0004', 'VW Polo', 'Silver', 'CY 987-654', true, 'Small envelope or grocery bag', 'Mitchells Plain area weekends', null);
  await insertUser('Nomsa Mthembu', 'rejected@kasilink.test', 'KasiPass123!', 'passenger', false, 'Rejected', '000-000-0005', 'Nissan NP200', 'Blue', 'CAA 111-222', false, null, 'Various', [{ reason: 'Vehicle documentation expired or invalid', date: new Date().toISOString() }]);

  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();

  // Pre-seeded dummy coords (Stellenbosch area) for demo trips
  const insertTrip = async (driver_id, origin, destination, departure, total, avail, parcels, parcel_note, zar, notes, status, flagged, flag_reason, oLat, oLng, dLat, dLng, dist) => {
    const r = await query(
      `INSERT INTO trips (driver_id,origin,destination,departure_time,total_seats,available_seats,accepts_parcels,max_parcel_note,contribution_zar,notes,status,flagged,flag_reason,origin_lat,origin_lng,dest_lat,dest_lng,distance_km)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
      [driver_id, origin, destination, departure, total, avail, parcels, parcel_note, zar, notes, status, flagged, flag_reason, oLat, oLng, dLat, dLng, dist]
    );
    return r.rows[0].id;
  };

  const t1 = await insertTrip(driverId, 'Kayamandi Taxi Rank', 'Stellenbosch Campus', iso(now + 3 * 3600 * 1000), 4, 3, true, 'Small parcel — fits in boot (up to 5kg)', 40, 'Leaving from the rank, look for white Toyota Avanza.', 'Open', false, null, -33.9314, 18.8612, -33.9321, 18.8654, 2.4);
  const t2 = await insertTrip(driverId, 'Stellenbosch Campus', 'Somerset West Mall', iso(now + 26 * 3600 * 1000), 3, 3, false, null, 55, 'Return trip around 6pm same day.', 'Open', false, null, -33.9321, 18.8654, -34.0755, 18.8435, 16.8);
  await insertTrip(driverId, 'Kayamandi', 'Paarl', iso(now + 48 * 3600 * 1000), 2, 2, false, null, 80, 'Early morning trip.', 'Departed', false, null, -33.9314, 18.8612, -33.7346, 18.9615, 24.5);
  await insertTrip(driverId, 'FakeTown', 'Nowhere', iso(now + 10 * 3600 * 1000), 3, 3, false, null, 20, 'Suspicious ad — flagged for review.', 'Open', true, 'Reported: vague route and contact info.', null, null, null, null, null);

  await query(
    `INSERT INTO requests (trip_id,passenger_id,type,seats,offered_zar,status,driver_notes)
     VALUES ($1,$2,'seat',1,40,'Approved','See you at the rank!')`,
    [t1, passengerId]
  );
  await query(
    `INSERT INTO requests (trip_id,passenger_id,type,item_description,pickup_note,dropoff_note,offered_zar,status)
     VALUES ($1,$2,'parcel',$3,$4,$5,20,'Pending')`,
    [t2, passengerId, 'Small package of homemade rusks', 'Pick up at 14 Brompton Street, Kayamandi', 'Deliver to security desk at Somerset West Mall']
  );
  await query('UPDATE trips SET available_seats = available_seats - 1 WHERE id = $1', [t1]);

  await query(`INSERT INTO messages (trip_id,sender_id,body) VALUES ($1,$2,$3)`,
    [t1, driverId, 'Hi Thabo, I will be at the taxi rank 10 mins early. White Avanza.']);
  await query(`INSERT INTO messages (trip_id,sender_id,body) VALUES ($1,$2,$3)`,
    [t1, passengerId, 'Thanks Lerato! I will be waiting by the rank entrance.']);

  // Seed a welcome admin message + a sample report
  const adminId = (await query("SELECT id FROM users WHERE email='admin@kasilink.test'")).rows[0].id;
  await query(`INSERT INTO admin_messages (admin_id, recipient_id, body) VALUES ($1,$2,$3)`,
    [adminId, driverId, 'Welcome to KasiLink! Remember to keep your vehicle info up to date and share live location while on a trip.']);
  await query(`INSERT INTO reports (reporter_id, target_type, target_id, trip_id, category, description)
               VALUES ($1,'trip',NULL,$2,'Suspicious listing','Vague route, no vehicle details — looks fake.')`,
    [passengerId, (await query("SELECT id FROM trips WHERE flagged = TRUE LIMIT 1")).rows[0]?.id || t1]);
}

async function init() {
  await schema();
  await seed();
}

module.exports = { pool, query, init, seed };
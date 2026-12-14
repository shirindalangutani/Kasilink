const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');
require('dotenv').config();

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'kasilink.db');
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function schema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('passenger','driver','admin')),
      verified INTEGER NOT NULL DEFAULT 0,
      driver_status TEXT NOT NULL DEFAULT 'None' CHECK(driver_status IN ('None','Pending Review','Approved','Rejected','Suspended')),
      contact_phone TEXT,
      vehicle_type TEXT,
      vehicle_colour TEXT,
      license_plate TEXT,
      parcel_capable INTEGER DEFAULT 0,
      parcel_limit_note TEXT,
      route_note TEXT,
      application_history TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS trips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      driver_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      origin TEXT NOT NULL,
      destination TEXT NOT NULL,
      departure_time TEXT NOT NULL,
      total_seats INTEGER NOT NULL,
      available_seats INTEGER NOT NULL,
      accepts_parcels INTEGER NOT NULL DEFAULT 0,
      max_parcel_note TEXT,
      contribution_zar INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'Open'
        CHECK(status IN ('Open','Leaving Soon','Departed','Completed','Cancelled')),
      flagged INTEGER NOT NULL DEFAULT 0,
      flag_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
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
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
}

function seed() {
  const count = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (count > 0) return;

  const insertUser = db.prepare(`
    INSERT INTO users (name,email,password_hash,role,verified,driver_status,contact_phone,vehicle_type,vehicle_colour,license_plate,parcel_capable,parcel_limit_note,route_note,application_history)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const hash = (p) => bcrypt.hashSync(p, 10);

  // Admin
  insertUser.run('Zanele Khumalo', 'admin@kasilink.test', hash('KasiAdmin123!'), 'admin', 1, 'None', '000-000-0001', null, null, null, 0, null, null, null);

  // Passenger
  const passengerId = insertUser.run('Thabo Mokoena', 'passenger@kasilink.test', hash('KasiPass123!'), 'passenger', 1, 'None', '000-000-0002', null, null, null, 0, null, null, null).lastInsertRowid;

  // Approved Driver
  const approvedDriverId = insertUser.run('Lerato Dlamini', 'driver@kasilink.test', hash('KasiDrive123!'), 'driver', 1, 'Approved', '000-000-0003', 'Toyota Avanza', 'White', 'CA 123-456', 1, 'Fits in boot (up to 5kg)', 'Stellenbosch & Kayamandi routes daily', null).lastInsertRowid;

  // Pending Review Applicant
  insertUser.run('Sipho Nkosi', 'pending@kasilink.test', hash('KasiPass123!'), 'passenger', 0, 'Pending Review', '000-000-0004', 'VW Polo', 'Silver', 'CY 987-654', 1, 'Small envelope or grocery bag', 'Mitchells Plain area weekends', null);

  // Rejected Applicant
  insertUser.run('Nomsa Mthembu', 'rejected@kasilink.test', hash('KasiPass123!'), 'passenger', 0, 'Rejected', '000-000-0005', 'Nissan NP200', 'Blue', 'CAA 111-222', 0, null, 'Various', JSON.stringify([{ reason: 'Vehicle documentation expired or invalid', date: new Date().toISOString() }]));

  const insertTrip = db.prepare(`
    INSERT INTO trips (driver_id,origin,destination,departure_time,total_seats,available_seats,
      accepts_parcels,max_parcel_note,contribution_zar,notes,status,flagged,flag_reason)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();

  const t1 = insertTrip.run(approvedDriverId, 'Kayamandi Taxi Rank', 'Stellenbosch Campus', iso(now + 1000*60*60*3),
    4, 3, 1, 'Small parcel — fits in boot (up to 5kg)', 40, 'Leaving from the rank, look for white Toyota Avanza.', 'Open', 0, null).lastInsertRowid;
  const t2 = insertTrip.run(approvedDriverId, 'Stellenbosch Campus', 'Somerset West Mall', iso(now + 1000*60*60*26),
    3, 3, 0, null, 55, 'Return trip around 6pm same day.', 'Open', 0, null).lastInsertRowid;
  insertTrip.run(approvedDriverId, 'Kayamandi', 'Paarl', iso(now + 1000*60*60*48),
    2, 2, 0, null, 80, 'Early morning trip.', 'Departed', 0, null);
  insertTrip.run(approvedDriverId, 'FakeTown', 'Nowhere', iso(now + 1000*60*60*10),
    3, 3, 0, null, 20, 'Suspicious ad — flagged for review.', 'Open', 1, 'Reported: vague route and contact info.');

  const insertReq = db.prepare(`
    INSERT INTO requests (trip_id,passenger_id,type,seats,item_description,pickup_note,dropoff_note,offered_zar,status,driver_notes)
    VALUES (?,?,?,?,?,?,?,?,?,?)
  `);
  insertReq.run(t1, passengerId, 'seat', 1, null, null, null, 40, 'Approved', 'See you at the rank!');
  insertReq.run(t2, passengerId, 'parcel', 0,
    'Small package of homemade rusks', 'Pick up at 14 Brompton Street, Kayamandi',
    'Deliver to security desk at Somerset West Mall', 20, 'Pending', null);
  db.prepare('UPDATE trips SET available_seats = available_seats - 1 WHERE id = ?').run(t1);

  const insertMsg = db.prepare('INSERT INTO messages (trip_id,sender_id,body) VALUES (?,?,?)');
  insertMsg.run(t1, approvedDriverId, 'Hi Thabo, I will be at the taxi rank 10 mins early. White Avanza.');
  insertMsg.run(t1, passengerId, 'Thanks Lerato! I will be waiting by the rank entrance.');
}

function init() {
  schema();
  seed();
}

function reset() {
  db.exec(`DROP TABLE IF EXISTS messages; DROP TABLE IF EXISTS requests; DROP TABLE IF EXISTS trips; DROP TABLE IF EXISTS users;`);
  init();
}

init();

module.exports = { db, reset };
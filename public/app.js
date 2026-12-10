/* KasiLink SPA */
const API = {
  token: localStorage.getItem('kasilink_token') || null,
  user: JSON.parse(localStorage.getItem('kasilink_user') || 'null'),
  async req(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (this.token) headers['Authorization'] = `Bearer ${this.token}`;
    const res = await fetch(path, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  },
  setSession(token, user) {
    this.token = token; this.user = user;
    localStorage.setItem('kasilink_token', token);
    localStorage.setItem('kasilink_user', JSON.stringify(user));
  },
  clear() {
    this.token = null; this.user = null;
    localStorage.removeItem('kasilink_token');
    localStorage.removeItem('kasilink_user');
  }
};

function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `${type === 'success' ? '✅' : type === 'error' ? '❌' : 'ℹ️'} ${msg}`;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function fmtTime(iso) {
  const d = new Date(iso);
  return d.toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function statusPill(s) {
  return `<span class="pill ${s.replace(/\s/g, '')}">${s}</span>`;
}

const DEMO = {
  passenger: { email: 'passenger@kasilink.test', password: 'KasiPass123!' },
  driver:    { email: 'driver@kasilink.test',    password: 'KasiDrive123!' },
  admin:     { email: 'admin@kasilink.test',     password: 'KasiAdmin123!' },
  pending:   { email: 'pending@kasilink.test',   password: 'KasiPass123!' },
  rejected:  { email: 'rejected@kasilink.test',  password: 'KasiPass123!' }
};

function renderHeader() {
  const box = document.getElementById('userbox');
  if (API.user) {
    box.innerHTML = `
      <span><strong>${API.user.name}</strong> · ${API.user.role} ${API.user.driver_status !== 'None' ? `(${API.user.driver_status})` : ''}</span>
      <button id="logout-btn">Logout</button>`;
    box.querySelector('#logout-btn').onclick = () => { API.clear(); render(); };
  } else {
    box.innerHTML = '';
  }
}

function render() {
  renderHeader();
  const view = document.getElementById('view');
  view.innerHTML = '';
  if (!API.user) return view.appendChild(viewLogin());
  if (API.user.role === 'passenger') return view.appendChild(viewPassenger());
  if (API.user.role === 'driver') return view.appendChild(viewDriver());
  if (API.user.role === 'admin') return view.appendChild(viewAdmin());
}

// ---------- LOGIN ----------
function viewLogin() {
  const c = el(`
    <div class="card login-card">
      <h1 style="text-align:center; font-size:2.2rem; margin-bottom:8px;">Welcome to KasiLink</h1>
      <p class="muted" style="text-align:center; margin-bottom:32px; font-size:1.05rem;">Community ride-share & errand board</p>
      <div>
        <label>Email</label>
        <input id="login-email" type="email" autocomplete="username" placeholder="you@example.com">
        <label>Password</label>
        <input id="login-pass" type="password" autocomplete="current-password" placeholder="••••••••">
        <button class="btn" style="width:100%; margin-top:8px; padding:14px;" id="login-btn">Log In</button>
      </div>
      <h3 style="margin-top:36px; font-size:1.1rem; border-bottom:2px solid var(--border); padding-bottom:12px;">Demo Accounts</h3>
      <div class="demo-creds" id="creds"></div>
    </div>`);
  const creds = c.querySelector('#creds');
  Object.entries(DEMO).forEach(([role, { email, password }]) => {
    const row = el(`
      <div class="cred-row">
        <div>
          <strong style="text-transform:capitalize; font-size:1.05rem; color:var(--primary); display:block; margin-bottom:4px;">${role}</strong>
          <code>${email}</code>
          <code style="margin-top:4px; display:inline-block;">${password}</code>
        </div>
        <button class="btn small secondary">Fill</button>
      </div>`);
    row.querySelector('button').onclick = () => {
      c.querySelector('#login-email').value = email;
      c.querySelector('#login-pass').value = password;
    };
    creds.appendChild(row);
  });
  c.querySelector('#login-btn').onclick = async () => {
    const email = c.querySelector('#login-email').value.trim();
    const password = c.querySelector('#login-pass').value;
    try {
      const data = await API.req('/api/auth/login', {
        method: 'POST', body: JSON.stringify({ email, password })
      });
      API.setSession(data.token, data.user);
      toast(`Welcome back, ${data.user.name}`, 'success');
      render();
    } catch (e) { toast(e.message, 'error'); }
  };
  return c;
}

// ---------- PASSENGER ----------
function viewPassenger() {
  const wrap = el(`<div>
    <h1>Find a trip</h1>
    <div id="apply-banner"></div>
    <div class="card" style="padding:20px;">
      <div class="filters">
        <input id="f-origin" placeholder="📍 Origin (e.g. Kayamandi)">
        <input id="f-dest" placeholder="🏁 Destination">
        <select id="f-seats"><option value="">Any seats</option><option value="1">Has open seats</option></select>
        <select id="f-parcels"><option value="">Any cargo</option><option value="1">Accepts parcels</option></select>
        <button class="btn" id="f-go" style="height:48px;">Search</button>
      </div>
    </div>
    <h2>Available trips</h2>
    <div id="trip-list" class="grid"></div>
    <h2>My bookings & requests</h2>
    <div id="my-requests"></div>
  </div>`);

  const list = wrap.querySelector('#trip-list');
  const my = wrap.querySelector('#my-requests');
  const banner = wrap.querySelector('#apply-banner');

  // Driver Application Banner
  if (API.user.driver_status === 'None') {
    banner.innerHTML = `
      <div class="card" style="background:var(--primary-light); border-color:var(--primary); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:20px;">
        <div>
          <strong style="font-size:1.1rem; color:var(--primary-hover);">Want to offer rides?</strong>
          <p class="muted" style="color:var(--primary-hover); margin:4px 0 0 0;">Apply to become an approved driver or runner.</p>
        </div>
        <button class="btn" id="apply-btn">Apply Now</button>
      </div>`;
    banner.querySelector('#apply-btn').onclick = () => openApplyModal(() => render());
  } else if (API.user.driver_status === 'Pending Review') {
    banner.innerHTML = `<div class="card" style="background:#fef3c7; border-color:#f59e0b; color:#92400e; margin-bottom:20px;"><strong>Application Pending:</strong> Your driver application is under review by the admin team.</div>`;
  } else if (API.user.driver_status === 'Rejected') {
    banner.innerHTML = `<div class="card" style="background:var(--danger-light); border-color:var(--danger); color:#991b1b; margin-bottom:20px;"><strong>Application Rejected:</strong> Check your email for details. You may apply again.</div>`;
  }

  async function loadTrips() {
    const q = new URLSearchParams();
    const o = wrap.querySelector('#f-origin').value.trim();
    const d = wrap.querySelector('#f-dest').value.trim();
    const s = wrap.querySelector('#f-seats').value;
    const p = wrap.querySelector('#f-parcels').value;
    if (o) q.set('origin', o);
    if (d) q.set('destination', d);
    if (s) q.set('seats', s);
    if (p) q.set('parcels', p);
    try {
      const { trips } = await API.req('/api/trips?' + q.toString());
      list.innerHTML = '';
      if (!trips.length) { list.appendChild(el('<div class="card muted" style="text-align:center; padding:60px; font-size:1.1rem;">No trips match your filters.</div>')); return; }
      trips.forEach(t => list.appendChild(renderTripCard(t)));
    } catch (e) { toast(e.message, 'error'); }
  }

  function renderTripCard(t) {
    const card = el(`
      <div class="card trip-card">
        <h3><span>${t.origin} <span style="color:var(--border);font-weight:400">→</span> ${t.destination}</span> ${statusPill(t.status)}</h3>
        <div class="meta">📅 <strong>${fmtTime(t.departure_time)}</strong></div>
        <div class="meta">👤 Driver: <strong>${t.driver_name}</strong> ${t.driver_verified ? '<span class="pill Verified" style="margin-left:4px;">Verified</span>' : '<span class="pill Unverified" style="margin-left:4px;">Pending</span>'}</div>
        ${t.vehicle_type ? `<div class="meta">🚗 Vehicle: <strong>${t.vehicle_colour} ${t.vehicle_type}</strong> (${t.license_plate})</div>` : ''}
        <div class="meta">💺 Seats: <strong>${t.available_seats}</strong> / ${t.total_seats} open</div>
        <div class="meta">💰 Contribution: <strong>R${t.contribution_zar}</strong></div>
        <div class="meta">${t.accepts_parcels ? `📦 Parcels OK <span class="muted">(${t.max_parcel_note || 'Small items'})</span>` : '🚫 No parcels'}</div>
        ${t.notes ? `<div class="meta" style="margin-top:16px; padding-top:16px; border-top:1px dashed var(--border); color:var(--text-muted); font-style:italic;">"${t.notes}"</div>` : ''}
        <div class="row mt" style="margin-top:20px;">
          <button class="btn small" data-act="seat" ${t.available_seats < 1 || !['Open','Leaving Soon'].includes(t.status) ? 'disabled' : ''}>Reserve seat</button>
          <button class="btn small accent" data-act="parcel" ${!t.accepts_parcels || !['Open','Leaving Soon'].includes(t.status) ? 'disabled' : ''}>Send parcel</button>
        </div>
      </div>`);
    card.querySelector('[data-act=seat]').onclick = () => openSeatModal(t, loadTrips);
    card.querySelector('[data-act=parcel]').onclick = () => openParcelModal(t, loadTrips);
    return card;
  }

  async function loadMine() {
    try {
      const { requests } = await API.req('/api/requests/mine');
      my.innerHTML = '';
      if (!requests.length) { my.appendChild(el('<div class="card muted" style="text-align:center; padding:40px;">You have no bookings yet.</div>')); return; }
      requests.forEach(r => {
        const card = el(`
          <div class="card spaced">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px;">
              <strong style="font-size:1.1rem;">${r.origin} → ${r.destination}</strong> ${statusPill(r.status)}
            </div>
            <div class="muted">${r.type === 'seat' ? `💺 Seat request × ${r.seats}` : `📦 Parcel: ${r.item_description}`} · Driver: ${r.driver_name}</div>
            <div class="muted">📅 Departure: ${fmtTime(r.departure_time)} · Trip status: ${statusPill(r.trip_status)}</div>
            ${r.driver_notes ? `<div class="muted" style="margin-top:8px; background:#f8fafc; padding:8px; border-radius:6px;">Driver Note: ${r.driver_notes}</div>` : ''}
            ${['Pending','Approved'].includes(r.status) ? `<div class="row mt"><button class="btn small danger" style="flex:none; width:auto;">Cancel Request</button></div>` : ''}
          </div>`);
        const btn = card.querySelector('button');
        if (btn) btn.onclick = async () => {
          if (!confirm('Are you sure you want to cancel this request?')) return;
          try {
            await API.req(`/api/requests/${r.id}/cancel`, { method: 'PATCH' });
            toast('Request cancelled', 'success');
            loadMine(); loadTrips();
          } catch (e) { toast(e.message, 'error'); }
        };
        my.appendChild(card);
      });
    } catch (e) { toast(e.message, 'error'); }
  }

  wrap.querySelector('#f-go').onclick = loadTrips;
  loadTrips(); loadMine();
  return wrap;
}

function openApplyModal(onDone) {
  const m = el(`
    <div class="modal-backdrop">
      <div class="modal">
        <h2>Become a Driver / Runner</h2>
        <p class="muted" style="margin-top:-12px; margin-bottom:24px;">Submit your details for admin review.</p>
        <label>Vehicle Type & Model</label><input id="v-type" placeholder="e.g. Toyota Avanza">
        <label>Vehicle Colour</label><input id="v-colour" placeholder="e.g. White">
        <label>License Plate (Dummy)</label><input id="v-plate" placeholder="e.g. CA 123-456">
        <div style="display:flex; align-items:center; gap:12px; margin: 16px 0;">
          <input id="v-parcel" type="checkbox" style="width:20px; height:20px; margin:0; cursor:pointer;">
          <label for="v-parcel" style="margin:0; cursor:pointer; font-size:1rem;">Can carry small parcels</label>
        </div>
        <label>Parcel Size Limit</label><input id="v-parcel-note" placeholder="e.g. Fits in boot (up to 5kg)">
        <label>Availability / Route Note</label><input id="v-route" placeholder="e.g. Stellenbosch area daily">
        <div class="row mt" style="margin-top:28px;">
          <button class="btn secondary" id="cancel">Cancel</button>
          <button class="btn" id="submit">Submit Application</button>
        </div>
      </div>
    </div>`);
  m.querySelector('#cancel').onclick = () => m.remove();
  m.querySelector('#submit').onclick = async () => {
    const body = {
      vehicle_type: m.querySelector('#v-type').value.trim(),
      vehicle_colour: m.querySelector('#v-colour').value.trim(),
      license_plate: m.querySelector('#v-plate').value.trim(),
      parcel_capable: m.querySelector('#v-parcel').checked,
      parcel_limit_note: m.querySelector('#v-parcel-note').value.trim(),
      route_note: m.querySelector('#v-route').value.trim()
    };
    if (!body.vehicle_type || !body.license_plate) return toast('Vehicle type and plate are required', 'error');
    try {
      await API.req('/api/auth/apply-driver', { method: 'POST', body: JSON.stringify(body) });
      toast('Application submitted successfully!', 'success');
      m.remove(); 
      // Refresh user session to get new driver_status
      const { user } = await API.req('/api/auth/me');
      API.setSession(API.token, user);
      onDone();
    } catch (e) { toast(e.message, 'error'); }
  };
  document.body.appendChild(m);
}

function openSeatModal(trip, onDone) {
  const m = el(`
    <div class="modal-backdrop">
      <div class="modal">
        <h2>Reserve seat</h2>
        <p class="muted" style="margin-top:-12px; margin-bottom:24px; font-size:1rem;">${trip.origin} → ${trip.destination} · ${trip.available_seats} seat(s) open</p>
        <label>Number of seats needed</label>
        <input id="seat-n" type="number" min="1" max="${trip.available_seats}" value="1">
        <p class="muted" style="font-size:0.9rem; margin-top:-8px;">Offered contribution: R${trip.contribution_zar} per seat</p>
        <div class="row mt" style="margin-top:32px;">
          <button class="btn secondary" id="cancel">Cancel</button>
          <button class="btn" id="submit">Request seats</button>
        </div>
      </div>
    </div>`);
  m.querySelector('#cancel').onclick = () => m.remove();
  m.querySelector('#submit').onclick = async () => {
    const seats = parseInt(m.querySelector('#seat-n').value, 10);
    try {
      await API.req('/api/requests', { method: 'POST', body: JSON.stringify({ trip_id: trip.id, type: 'seat', seats }) });
      toast('Seat request sent — awaiting driver approval', 'success');
      m.remove(); onDone();
    } catch (e) { toast(e.message, 'error'); }
  };
  document.body.appendChild(m);
}

function openParcelModal(trip, onDone) {
  const m = el(`
    <div class="modal-backdrop">
      <div class="modal">
        <h2>Send a parcel</h2>
        <p class="muted" style="margin-top:-12px; margin-bottom:24px; font-size:1rem;">${trip.origin} → ${trip.destination}</p>
        <label>Item description</label>
        <textarea id="item" placeholder="e.g. Small box of groceries"></textarea>
        <label>Pickup note</label>
        <input id="pickup" placeholder="Where should driver collect?">
        <label>Drop-off note</label>
        <input id="dropoff" placeholder="Where should it go?">
        <label>Offered contribution (ZAR)</label>
        <input id="offer" type="number" min="0" value="${trip.contribution_zar}">
        <div class="row mt" style="margin-top:28px;">
          <button class="btn secondary" id="cancel">Cancel</button>
          <button class="btn accent" id="submit">Send request</button>
        </div>
      </div>
    </div>`);
  m.querySelector('#cancel').onclick = () => m.remove();
  m.querySelector('#submit').onclick = async () => {
    const body = {
      trip_id: trip.id, type: 'parcel',
      item_description: m.querySelector('#item').value.trim(),
      pickup_note: m.querySelector('#pickup').value.trim(),
      dropoff_note: m.querySelector('#dropoff').value.trim(),
      offered_zar: parseInt(m.querySelector('#offer').value, 10) || 0
    };
    if (!body.item_description) return toast('Item description is required', 'error');
    try {
      await API.req('/api/requests', { method: 'POST', body: JSON.stringify(body) });
      toast('Parcel request sent successfully', 'success');
      m.remove(); onDone();
    } catch (e) { toast(e.message, 'error'); }
  };
  document.body.appendChild(m);
}

// ---------- DRIVER ----------
function viewDriver() {
  if (API.user.driver_status !== 'Approved') {
    return el(`
      <div>
        <h1>Driver Dashboard</h1>
        <div class="card" style="text-align:center; padding:40px;">
          <h2 style="color:var(--danger);">Account Not Approved</h2>
          <p class="muted">Your driver status is currently: <strong>${API.user.driver_status}</strong>.</p>
          <p class="muted">You cannot post trips or manage requests until an admin approves your account.</p>
        </div>
      </div>`);
  }

  const wrap = el(`<div>
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:24px; flex-wrap:wrap; gap:16px;">
      <h1 style="margin:0;">My trips</h1>
      <button class="btn" id="new-trip">+ Post New Trip</button>
    </div>
    <div id="trips"></div>
  </div>`);

  wrap.querySelector('#new-trip').onclick = () => openNewTripModal(loadMine);

  async function loadMine() {
    const box = wrap.querySelector('#trips');
    try {
      const { trips } = await API.req('/api/trips/mine');
      box.innerHTML = '';
      if (!trips.length) { box.appendChild(el('<div class="card muted" style="text-align:center; padding:60px;">You have not posted any trips yet. Click "+ Post New Trip" to get started.</div>')); return; }
      for (const t of trips) {
        const card = el(`
          <div class="card trip-card">
            <h3><span>${t.origin} <span style="color:var(--border);font-weight:400">→</span> ${t.destination}</span> ${statusPill(t.status)}</h3>
            <div class="meta">📅 ${fmtTime(t.departure_time)} · 💺 Seats ${t.available_seats}/${t.total_seats} · 💰 R${t.contribution_zar}</div>
            <div class="meta">${t.accepts_parcels ? '📦 Accepts parcels' + (t.max_parcel_note ? ` — ${t.max_parcel_note}` : '') : '🚫 No parcels'}</div>
            <div class="row mt" style="margin-top:20px; background:#f8fafc; padding:16px; border-radius:var(--radius-md); border:1px solid var(--border);">
              <select data-status style="margin:0; flex:1; background:#fff;">
                ${['Open','Leaving Soon','Departed','Completed','Cancelled'].map(s =>
                  `<option ${s===t.status?'selected':''}>${s}</option>`).join('')}
              </select>
              <button class="btn small" data-save style="flex:none; width:auto;">Update status</button>
            </div>
            <div data-reqs style="margin-top:24px;"></div>
          </div>`);
        card.querySelector('[data-save]').onclick = async () => {
          const status = card.querySelector('[data-status]').value;
          try {
            await API.req(`/api/trips/${t.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
            toast('Trip status updated', 'success');
            loadMine();
          } catch (e) { toast(e.message, 'error'); }
        };
        const reqBox = card.querySelector('[data-reqs]');
        try {
          const { requests } = await API.req(`/api/trips/${t.id}/requests`);
          if (!requests.length) { reqBox.innerHTML = '<div class="muted" style="font-size:0.9rem;">No passenger requests yet.</div>'; }
          else {
            requests.forEach(r => {
              const row = el(`
                <div class="spaced" style="border-top:1px solid var(--border);padding-top:16px;margin-top:16px">
                  <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
                    <div style="font-size:1.05rem;"><strong>${r.passenger_name}</strong> <span class="muted" style="font-size:0.9rem;">· ${r.type === 'seat' ? `Seat × ${r.seats}` : '📦 Parcel'}</span></div>
                    ${statusPill(r.status)}
                  </div>
                  ${r.type === 'parcel' ? `<div class="muted" style="margin-top:8px; background:#f8fafc; padding:12px; border-radius:8px;">📦 ${r.item_description}<br>📍 Pickup: ${r.pickup_note || '—'}<br>🏁 Drop: ${r.dropoff_note || '—'}</div>` : ''}
                  <div class="muted" style="margin-top:8px;">Offered contribution: <strong>R${r.offered_zar}</strong></div>
                  ${r.status === 'Pending' ? `<div class="row mt" style="margin-top:12px;">
                    <button class="btn small" data-approve>Approve Request</button>
                    <button class="btn small danger" data-decline>Decline</button>
                  </div>` : ''}
                </div>`);
              const approve = row.querySelector('[data-approve]');
              const decline = row.querySelector('[data-decline]');
              if (approve) approve.onclick = () => decide(r.id, 'Approved', loadMine);
              if (decline) decline.onclick = () => decide(r.id, 'Declined', loadMine);
              reqBox.appendChild(row);
            });
          }
        } catch (e) {
          reqBox.innerHTML = `<div class="muted">Could not load requests: ${e.message}</div>`;
        }
        box.appendChild(card);
      }
    } catch (e) { toast(e.message, 'error'); }
  }
  async function decide(id, decision, done) {
    try {
      await API.req(`/api/requests/${id}/decision`, { method: 'PATCH', body: JSON.stringify({ decision }) });
      toast(`Request ${decision.toLowerCase()}`, 'success');
      done();
    } catch (e) { toast(e.message, 'error'); }
  }
  loadMine();
  return wrap;
}

function openNewTripModal(onDone) {
  const now = new Date(Date.now() + 3600*1000);
  const local = new Date(now.getTime() - now.getTimezoneOffset()*60000).toISOString().slice(0,16);
  const m = el(`
    <div class="modal-backdrop">
      <div class="modal">
        <h2>Post a new trip</h2>
        <label>Origin</label><input id="o" placeholder="e.g. Kayamandi Taxi Rank">
        <label>Destination</label><input id="d" placeholder="e.g. Stellenbosch Campus">
        <label>Departure time</label><input id="dt" type="datetime-local" value="${local}">
        <div class="row">
          <div><label>Total seats</label><input id="ts" type="number" min="1" value="3"></div>
          <div><label>Available seats</label><input id="as" type="number" min="0" value="3"></div>
        </div>
        <label>Contribution per seat (ZAR)</label><input id="cz" type="number" min="0" value="40">
        <div style="display:flex; align-items:center; gap:12px; margin: 20px 0; background:#f8fafc; padding:16px; border-radius:var(--radius-md); border:1px solid var(--border);">
          <input id="ap" type="checkbox" style="width:20px; height:20px; margin:0; cursor:pointer;">
          <label for="ap" style="margin:0; cursor:pointer; font-size:1rem;">Accepts small parcels</label>
        </div>
        <label>Max parcel note</label><input id="mp" placeholder="e.g. Fits in boot, up to 5kg">
        <label>Notes</label><textarea id="n" placeholder="Any extra info for passengers"></textarea>
        <div class="row mt" style="margin-top:28px;">
          <button class="btn secondary" id="cancel">Cancel</button>
          <button class="btn" id="submit">Create trip</button>
        </div>
      </div>
    </div>`);
  m.querySelector('#cancel').onclick = () => m.remove();
  m.querySelector('#submit').onclick = async () => {
    const body = {
      origin: m.querySelector('#o').value.trim(),
      destination: m.querySelector('#d').value.trim(),
      departure_time: new Date(m.querySelector('#dt').value).toISOString(),
      total_seats: m.querySelector('#ts').value,
      available_seats: m.querySelector('#as').value,
      contribution_zar: m.querySelector('#cz').value,
      accepts_parcels: m.querySelector('#ap').checked,
      max_parcel_note: m.querySelector('#mp').value.trim(),
      notes: m.querySelector('#n').value.trim()
    };
    if (!body.origin || !body.destination) return toast('Origin and destination required', 'error');
    try {
      await API.req('/api/trips', { method: 'POST', body: JSON.stringify(body) });
      toast('Trip posted successfully', 'success');
      m.remove(); onDone();
    } catch (e) { toast(e.message, 'error'); }
  };
  document.body.appendChild(m);
}

// ---------- ADMIN ----------
function viewAdmin() {
  const wrap = el(`<div>
    <h1>Community admin</h1>
    <div class="stat-grid" id="stats"></div>
    <h2>Driver Applications</h2>
    <div id="pending-drivers" class="grid"></div>
    <h2>All Members</h2>
    <div id="users"></div>
    <h2>Flagged trips</h2>
    <div id="flagged"></div>
  </div>`);

  async function loadStats() {
    try {
      const s = await API.req('/api/admin/summary');
      wrap.querySelector('#stats').innerHTML = `
        <div class="stat"><div class="num">${s.activeTrips}</div><div class="muted">Active trips</div></div>
        <div class="stat"><div class="num">${s.openSeats}</div><div class="muted">Open seats</div></div>
        <div class="stat"><div class="num">${s.pending}</div><div class="muted">Pending requests</div></div>
        <div class="stat"><div class="num">${s.flagged}</div><div class="muted">Flagged items</div></div>
        <div class="stat"><div class="num" style="color:var(--accent);">${s.pendingDrivers}</div><div class="muted">Pending Drivers</div></div>`;
    } catch (e) { toast(e.message, 'error'); }
  }
  
  async function loadUsers() {
    try {
      const { users } = await API.req('/api/admin/users');
      const pendingBox = wrap.querySelector('#pending-drivers');
      const box = wrap.querySelector('#users');
      pendingBox.innerHTML = '';
      box.innerHTML = '';

      const pending = users.filter(u => u.driver_status === 'Pending Review');
      if (!pending.length) {
        pendingBox.innerHTML = '<div class="card muted" style="grid-column: 1 / -1;">No pending driver applications.</div>';
      } else {
        pending.forEach(u => {
          const card = el(`
            <div class="card spaced" style="border-left: 4px solid var(--accent);">
              <div>
                <div style="font-weight:700; font-size:1.1rem; margin-bottom:6px;">${u.name}</div>
                <div class="muted" style="font-size:0.9rem; margin-bottom:8px;">${u.email}</div>
                <div class="muted" style="font-size:0.9rem; background:#f8fafc; padding:10px; border-radius:6px;">
                  🚗 <strong>Vehicle:</strong> ${u.vehicle_colour} ${u.vehicle_type} (${u.license_plate})<br>
                  📦 <strong>Parcels:</strong> ${u.parcel_capable ? u.parcel_limit_note : 'No'}<br>
                  🗺️ <strong>Route:</strong> ${u.route_note}
                </div>
              </div>
              <div class="row mt" style="margin-top:12px;">
                <button class="btn small" data-approve>Approve Driver</button>
                <button class="btn small danger" data-reject>Reject</button>
              </div>
            </div>`);
          card.querySelector('[data-approve]').onclick = () => reviewDriver(u.id, 'Approved', loadUsers, loadStats);
          card.querySelector('[data-reject]').onclick = () => {
            const reason = prompt('Reason for rejection:');
            if (reason) reviewDriver(u.id, 'Rejected', loadUsers, loadStats, reason);
          };
          pendingBox.appendChild(card);
        });
      }

      users.forEach(u => {
        const card = el(`
          <div class="card spaced" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:16px;">
            <div>
              <div style="font-weight:700; font-size:1.1rem; margin-bottom:6px; display:flex; align-items:center; gap:8px;">
                ${u.name} 
                ${u.verified ? '<span class="pill Verified">Verified</span>' : '<span class="pill Unverified">Pending Verification</span>'}
                ${u.driver_status !== 'None' && u.driver_status !== 'Approved' ? `<span class="pill ${u.driver_status.replace(/\s/g, '')}">${u.driver_status}</span>` : ''}
              </div>
              <div class="muted" style="font-size:0.9rem;">${u.email} · <span style="text-transform:capitalize;">${u.role}</span></div>
            </div>
            <button class="btn small secondary" style="flex: none; width: auto; min-width: 100px;">Toggle Verify</button>
          </div>`);
        card.querySelector('button').onclick = async () => {
          try {
            await API.req(`/api/admin/users/${u.id}/verify`, {
              method: 'PATCH', body: JSON.stringify({ verified: !u.verified })
            });
            toast('Verification updated', 'success'); loadUsers();
          } catch (e) { toast(e.message, 'error'); }
        };
        box.appendChild(card);
      });
    } catch (e) { toast(e.message, 'error'); }
  }

  async function reviewDriver(id, status, cb1, cb2, reason) {
    try {
      await API.req(`/api/admin/users/${id}/driver-status`, {
        method: 'PATCH', body: JSON.stringify({ driver_status: status, reason })
      });
      toast(`Driver ${status}`, 'success');
      cb1(); cb2();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function loadFlagged() {
    try {
      const { trips } = await API.req('/api/admin/flagged');
      const box = wrap.querySelector('#flagged');
      box.innerHTML = '';
      if (!trips.length) { box.appendChild(el('<div class="card muted" style="text-align:center; padding:40px;">No flagged trips.</div>')); return; }
      trips.forEach(t => {
        const card = el(`
          <div class="card spaced" style="border-left: 6px solid var(--danger);">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:12px;">
              <div style="font-weight:700; font-size:1.15rem;">${t.origin} → ${t.destination} <span class="muted" style="font-weight:500; font-size:0.95rem;">· Driver: ${t.driver_name}</span></div>
              <span class="pill Flag">Flagged</span>
            </div>
            <div class="muted" style="background:var(--danger-light); padding:16px; border-radius:var(--radius-md); margin-top:12px; color:#991b1b;">
              <strong>Reason:</strong> ${t.flag_reason || 'No reason given'}
            </div>
            <div class="row mt" style="margin-top:20px;">
              <button class="btn small secondary" data-unflag>Clear flag</button>
              <button class="btn small danger" data-del>Remove trip</button>
            </div>
          </div>`);
        card.querySelector('[data-unflag]').onclick = async () => {
          await API.req(`/api/admin/trips/${t.id}/flag`, { method: 'PATCH', body: JSON.stringify({ flagged: false }) });
          toast('Flag cleared', 'success'); loadFlagged(); loadStats();
        };
        card.querySelector('[data-del]').onclick = async () => {
          if (!confirm('Remove this trip permanently?')) return;
          await API.req(`/api/admin/trips/${t.id}`, { method: 'DELETE' });
          toast('Trip removed', 'success'); loadFlagged(); loadStats();
        };
        box.appendChild(card);
      });
    } catch (e) { toast(e.message, 'error'); }
  }
  loadStats(); loadUsers(); loadFlagged();
  return wrap;
}

render();
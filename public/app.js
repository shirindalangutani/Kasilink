/* KasiLink SPA — Postgres + Sign Up + Live Bookings + Admin Control + Tracking + Reports + Maps + Clickable Admin Stats */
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

// Auto-scaling OpenStreetMap embed centered tightly around the pin
function osmEmbed(lat, lng, zoom = 15) {
  const delta = 0.004;
  const bbox = `${lat - delta},${lng - delta},${lat + delta},${lng + delta}`;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat},${lng}&zoom=${zoom}`;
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
      <span><strong>${API.user.name}</strong> · ${API.user.role} ${API.user.driver_status && API.user.driver_status !== 'None' ? `(${API.user.driver_status})` : ''}</span>
      <button id="logout-btn">Logout</button>`;
    box.querySelector('#logout-btn').onclick = () => { API.clear(); render(); };
  } else {
    box.innerHTML = '';
  }
}

async function refreshSessionIfPossible() {
  if (!API.token) return;
  try {
    const { user } = await API.req('/api/auth/me');
    API.setSession(API.token, user);
  } catch { /* ignore */ }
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

// ---------- LOGIN / SIGN UP ----------
function viewLogin() {
  let mode = 'login';
  const c = el(`
    <div class="card login-card">
      <h1 style="text-align:center; font-size:2.2rem; margin-bottom:8px;">Welcome to KasiLink</h1>
      <p class="muted" style="text-align:center; margin-bottom:24px; font-size:1.05rem;">Community ride-share & errand board</p>
      <div style="display:flex; gap:8px; margin-bottom:20px; background:#f1f5f9; padding:4px; border-radius:12px;">
        <button id="tab-login" class="btn small" style="flex:1; margin:0;">Log In</button>
        <button id="tab-register" class="btn small secondary" style="flex:1; margin:0;">Sign Up</button>
      </div>
      <div id="auth-fields"></div>
      <h3 style="margin-top:36px; font-size:1.1rem; border-bottom:2px solid var(--border); padding-bottom:12px;">Demo Accounts</h3>
      <p class="muted" style="font-size:0.85rem; margin-top:-8px;">Use these fictional test logins to explore each role.</p>
      <div class="demo-creds" id="creds"></div>
    </div>`);
  const tabLogin = c.querySelector('#tab-login');
  const tabRegister = c.querySelector('#tab-register');
  const fields = c.querySelector('#auth-fields');

  function renderAuthFields() {
    if (mode === 'login') {
      tabLogin.className = 'btn small';
      tabRegister.className = 'btn small secondary';
      fields.innerHTML = `
        <label>Email</label>
        <input id="login-email" type="email" autocomplete="username" placeholder="you@example.com">
        <label>Password</label>
        <input id="login-pass" type="password" autocomplete="current-password" placeholder="••••••••">
        <button class="btn" style="width:100%; margin-top:8px; padding:14px;" id="login-btn">Log In</button>`;
      fields.querySelector('#login-btn').onclick = async () => {
        const email = fields.querySelector('#login-email').value.trim();
        const password = fields.querySelector('#login-pass').value;
        try {
          const data = await API.req('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
          API.setSession(data.token, data.user);
          toast(`Welcome back, ${data.user.name}`, 'success');
          render();
        } catch (e) { toast(e.message, 'error'); }
      };
    } else {
      tabLogin.className = 'btn small secondary';
      tabRegister.className = 'btn small';
      fields.innerHTML = `
        <label>Full Name (fictional test name)</label>
        <input id="reg-name" placeholder="e.g. Thandi Mahlangu" autocomplete="name">
        <label>Email</label>
        <input id="reg-email" type="email" placeholder="you@example.com" autocomplete="email">
        <label>Contact Phone (dummy number)</label>
        <input id="reg-phone" placeholder="e.g. 000-000-0000" autocomplete="tel">
        <label>Password (min 8 chars, 1 letter + 1 number)</label>
        <input id="reg-pass" type="password" placeholder="••••••••" autocomplete="new-password">
        <button class="btn" style="width:100%; margin-top:8px; padding:14px;" id="reg-btn">Create Account</button>`;
      fields.querySelector('#reg-btn').onclick = async () => {
        const body = {
          name: fields.querySelector('#reg-name').value.trim(),
          email: fields.querySelector('#reg-email').value.trim(),
          phone: fields.querySelector('#reg-phone').value.trim(),
          password: fields.querySelector('#reg-pass').value
        };
        if (!body.name || !body.email || !body.password) return toast('Name, email, and password are required', 'error');
        try {
          const data = await API.req('/api/auth/register', { method: 'POST', body: JSON.stringify(body) });
          API.setSession(data.token, data.user);
          toast(`Account created! Welcome, ${data.user.name}`, 'success');
          render();
        } catch (e) { toast(e.message, 'error'); }
      };
    }
  }
  tabLogin.onclick = () => { mode = 'login'; renderAuthFields(); };
  tabRegister.onclick = () => { mode = 'register'; renderAuthFields(); };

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
      mode = 'login'; renderAuthFields();
      fields.querySelector('#login-email').value = email;
      fields.querySelector('#login-pass').value = password;
    };
    creds.appendChild(row);
  });
  renderAuthFields();
  return c;
}

// ---------- REPORT MODAL ----------
function openReportModal({ target_type, target_id, trip_id, title }) {
  const m = el(`
    <div class="modal-backdrop">
      <div class="modal">
        <h2>Report a concern</h2>
        <p class="muted" style="margin-top:-12px; margin-bottom:20px;">${title}</p>
        <label>Category</label>
        <select id="rp-cat">
          <option>Unsafe driving</option>
          <option>No-show or late</option>
          <option>Rude behaviour</option>
          <option>Wrong vehicle or plate</option>
          <option>Overcharged contribution</option>
          <option>Parcel damaged or lost</option>
          <option>Suspicious or fake listing</option>
          <option>Other</option>
        </select>
        <label>What happened?</label>
        <textarea id="rp-desc" placeholder="Describe the issue briefly..."></textarea>
        <div class="row mt" style="margin-top:20px;">
          <button class="btn secondary" id="cancel">Cancel</button>
          <button class="btn danger" id="submit">Submit Report</button>
        </div>
      </div>
    </div>`);
  m.querySelector('#cancel').onclick = () => m.remove();
  m.querySelector('#submit').onclick = async () => {
    const category = m.querySelector('#rp-cat').value;
    const description = m.querySelector('#rp-desc').value.trim();
    if (!description || description.length < 5) return toast('Please give a brief description', 'error');
    try {
      await API.req('/api/reports', {
        method: 'POST',
        body: JSON.stringify({ target_type, target_id, trip_id, category, description })
      });
      toast('Report submitted — admin will review it', 'success');
      m.remove();
    } catch (e) { toast(e.message, 'error'); }
  };
  document.body.appendChild(m);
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
        <input id="f-minseats" type="number" min="1" placeholder="Min seats needed">
        <select id="f-parcels"><option value="">Any cargo</option><option value="1">Accepts parcels</option></select>
        <input id="f-earliest" type="datetime-local" title="Earliest departure">
        <input id="f-latest" type="datetime-local" title="Latest departure">
        <select id="f-sort">
          <option value="time">Sort: Departure time</option>
          <option value="price">Sort: Cheapest first</option>
          <option value="seats">Sort: Most seats</option>
        </select>
        <button class="btn" id="f-go" style="height:48px;">Search</button>
      </div>
    </div>
    <h2>Available trips</h2>
    <div id="trip-list" class="grid"><div class="card loading-box"><div class="spinner"></div><p class="muted">Loading trips...</p></div></div>
    <h2>My bookings & requests</h2>
    <div id="my-requests"><div class="card loading-box"><div class="spinner"></div></div></div>
  </div>`);

  const list = wrap.querySelector('#trip-list');
  const my = wrap.querySelector('#my-requests');
  const banner = wrap.querySelector('#apply-banner');

  if (API.user.driver_status === 'None') {
    banner.innerHTML = `
      <div class="card" style="background:var(--primary-light); border-color:var(--primary); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; margin-bottom:20px;">
        <div>
          <strong style="font-size:1.1rem; color:var(--primary-hover);">Want to offer rides?</strong>
          <p class="muted" style="color:var(--primary-hover); margin:4px 0 0 0;">Apply to become an approved driver or runner.</p>
        </div>
        <button class="btn" id="apply-btn">Apply Now</button>
      </div>`;
    banner.querySelector('#apply-btn').onclick = () => openApplyModal(() => {
      API.req('/api/auth/me').then(({ user }) => { API.setSession(API.token, user); render(); }).catch(() => render());
    });
  } else if (API.user.driver_status === 'Pending Review') {
    banner.innerHTML = `<div class="card" style="background:#fef3c7; border-color:#f59e0b; color:#92400e; margin-bottom:20px;"><strong>Application Pending:</strong> Your driver application is under review by the admin team.</div>`;
  } else if (API.user.driver_status === 'Rejected') {
    banner.innerHTML = `<div class="card" style="background:var(--danger-light); border-color:var(--danger); color:#991b1b; margin-bottom:20px;"><strong>Application Rejected:</strong> Check your details and re-apply below. <button class="btn small" id="reapply-btn" style="margin-left:10px;">Re-apply</button></div>`;
    banner.querySelector('#reapply-btn').onclick = () => openApplyModal(() => {
      API.req('/api/auth/me').then(({ user }) => { API.setSession(API.token, user); render(); }).catch(() => render());
    });
  }

  async function loadTrips() {
    list.innerHTML = '<div class="card loading-box" style="grid-column:1/-1"><div class="spinner"></div><p class="muted">Loading trips...</p></div>';
    const q = new URLSearchParams();
    const o = wrap.querySelector('#f-origin').value.trim();
    const d = wrap.querySelector('#f-dest').value.trim();
    const ms = wrap.querySelector('#f-minseats').value;
    const p = wrap.querySelector('#f-parcels').value;
    const e = wrap.querySelector('#f-earliest').value;
    const l = wrap.querySelector('#f-latest').value;
    const sort = wrap.querySelector('#f-sort').value;
    if (o) q.set('origin', o);
    if (d) q.set('destination', d);
    if (ms) q.set('minSeats', ms);
    if (p) q.set('parcels', p);
    if (e) q.set('earliest', new Date(e).toISOString());
    if (l) q.set('latest', new Date(l).toISOString());
    if (sort) q.set('sort', sort);
    try {
      const { trips } = await API.req('/api/trips?' + q.toString());
      list.innerHTML = '';
      if (!trips.length) { list.appendChild(el('<div class="card muted" style="text-align:center; padding:60px; font-size:1.1rem;">No trips match your filters.</div>')); return; }
      trips.forEach(t => list.appendChild(renderTripCard(t)));
    } catch (e) { toast(e.message, 'error'); }
  }

  function renderTripCard(t) {
    const canBook = ['Open', 'Leaving Soon'].includes(t.status);
    const hasMap = t.origin_lat && t.dest_lat;
    const mapHtml = hasMap
      ? `<div class="map-embed"><iframe width="100%" height="100%" frameborder="0" style="border:0"
           src="${osmEmbed(t.origin_lat, t.origin_lng, 13)}"></iframe></div>
         <a class="map-link" target="_blank" rel="noopener"
            href="https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(t.origin)}&destination=${encodeURIComponent(t.destination)}">
            🗺️ Open route in Google Maps
         </a>`
      : '';
    const card = el(`
      <div class="card trip-card">
        <h3><span>${t.origin} <span style="color:var(--border);font-weight:400">→</span> ${t.destination}</span> ${statusPill(t.status)}</h3>
        <div class="meta">📅 <strong>${fmtTime(t.departure_time)}</strong></div>
        ${t.distance_km ? `<div class="meta">📏 Approx. distance: <strong>${t.distance_km} km</strong></div>` : ''}
        <div class="meta">👤 Driver: <strong>${t.driver_name}</strong> ${t.driver_verified ? '<span class="pill Verified" style="margin-left:4px;">Verified</span>' : '<span class="pill Unverified" style="margin-left:4px;">Pending</span>'}</div>
        ${t.vehicle_type ? `<div class="meta">🚗 Vehicle: <strong>${t.vehicle_colour} ${t.vehicle_type}</strong> (${t.license_plate})</div>` : ''}
        <div class="meta">💺 Seats: <strong>${t.available_seats}</strong> / ${t.total_seats} open</div>
        <div class="meta">💰 Contribution: <strong>R${t.contribution_zar}</strong></div>
        <div class="meta">${t.accepts_parcels ? `📦 Parcels OK <span class="muted">(${t.max_parcel_note || 'Small items'})</span>` : '🚫 No parcels'}</div>
        ${t.notes ? `<div class="meta" style="margin-top:16px; padding-top:16px; border-top:1px dashed var(--border); color:var(--text-muted); font-style:italic;">"${t.notes}"</div>` : ''}
        ${mapHtml}
        <div class="row mt" style="margin-top:20px;">
          <button class="btn small" data-act="seat" ${t.available_seats < 1 || !canBook ? 'disabled' : ''}>Reserve seat</button>
          <button class="btn small accent" data-act="parcel" ${!t.accepts_parcels || !canBook ? 'disabled' : ''}>Send parcel</button>
        </div>
        <div class="row" style="margin-top:8px;">
          <button class="btn small secondary" data-report>🚩 Report trip</button>
        </div>
      </div>`);
    card.querySelector('[data-act=seat]').onclick = () => openSeatModal(t, () => { loadTrips(); loadMine(); });
    card.querySelector('[data-act=parcel]').onclick = () => openParcelModal(t, () => { loadTrips(); loadMine(); });
    card.querySelector('[data-report]').onclick = () => openReportModal({
      target_type: 'trip', trip_id: t.id,
      title: `Report this trip: ${t.origin} → ${t.destination}`
    });
    return card;
  }

  async function loadMine() {
    try {
      const { requests } = await API.req('/api/requests/mine');
      my.innerHTML = '';
      if (!requests.length) { my.appendChild(el('<div class="card muted" style="text-align:center; padding:40px;">You have no bookings yet.</div>')); return; }
      requests.forEach(r => {
        const approved = r.status === 'Approved';
        const card = el(`
          <div class="card spaced">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px;">
              <strong style="font-size:1.1rem;">${r.origin} → ${r.destination}</strong> ${statusPill(r.status)}
            </div>
            <div class="muted">${r.type === 'seat' ? `💺 Seat request × ${r.seats}` : `📦 Parcel: ${r.item_description}`} · Driver: ${r.driver_name}</div>
            <div class="muted">📅 Departure: ${fmtTime(r.departure_time)} · Trip status: ${statusPill(r.trip_status)}</div>
            ${r.driver_notes ? `<div class="muted" style="margin-top:8px; background:#f8fafc; padding:8px; border-radius:6px;">Driver Note: ${r.driver_notes}</div>` : ''}
            ${approved ? `<div class="contact-box">📞 Driver contact (test): <strong>${r.driver_phone || '000-000-0003'}</strong></div>` : ''}
            <div class="row mt">
              ${approved ? `<button class="btn small secondary" data-chat>💬 Chat with driver</button>` : ''}
              ${approved ? `<button class="btn small secondary" data-loc>📍 View driver's live location</button>` : ''}
              ${['Pending','Approved'].includes(r.status) ? `<button class="btn small danger" data-cancel style="flex:none; width:auto;">Cancel Request</button>` : ''}
              <button class="btn small secondary" data-report>🚩 Report</button>
            </div>
          </div>`);
        const chatBtn = card.querySelector('[data-chat]');
        if (chatBtn) chatBtn.onclick = () => openChatModal(r.trip_id, `${r.origin} → ${r.destination}`, r.driver_name);
        const locBtn = card.querySelector('[data-loc]');
        if (locBtn) locBtn.onclick = () => openDriverLocationModal(r.trip_id, `${r.origin} → ${r.destination}`, r.driver_name);
        const reportBtn = card.querySelector('[data-report]');
        if (reportBtn) reportBtn.onclick = () => openReportModal({
          target_type: 'driver', target_id: r.driver_id, trip_id: r.trip_id,
          title: `Report driver ${r.driver_name} on trip ${r.origin} → ${r.destination}`
        });
        const btn = card.querySelector('[data-cancel]');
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
        <p class="muted" style="margin-top:-12px; margin-bottom:24px;">Submit your details for admin review. Use fictional test data.</p>
        <label>Vehicle Type & Model</label><input id="v-type" placeholder="e.g. Toyota Avanza">
        <label>Vehicle Colour</label><input id="v-colour" placeholder="e.g. White">
        <label>License Plate (Dummy format)</label><input id="v-plate" placeholder="e.g. CA 123-456">
        <label>Contact Phone (Dummy test number)</label><input id="v-phone" placeholder="e.g. 000-000-0000">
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
      contact_phone: m.querySelector('#v-phone').value.trim(),
      parcel_capable: m.querySelector('#v-parcel').checked,
      parcel_limit_note: m.querySelector('#v-parcel-note').value.trim(),
      route_note: m.querySelector('#v-route').value.trim()
    };
    if (!body.vehicle_type || !body.license_plate) return toast('Vehicle type and plate are required', 'error');
    try {
      await API.req('/api/auth/apply-driver', { method: 'POST', body: JSON.stringify(body) });
      toast('Application submitted successfully!', 'success');
      m.remove();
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

// ---------- CHAT MODAL ----------
function openChatModal(tripId, routeTitle, otherName) {
  const wrap = el(`
    <div class="modal-backdrop">
      <div class="modal">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
          <h2 style="margin:0;">💬 Trip Chat</h2>
          <button class="btn small secondary" id="close" style="flex:none;">Close</button>
        </div>
        <p class="muted" style="margin-top:-6px; margin-bottom:14px;">${routeTitle}${otherName ? ` · with ${otherName}` : ''}</p>
        <div class="chat-messages" id="msgs"><div class="spinner"></div></div>
        <div style="display:flex; gap:8px;">
          <input id="chat-input" placeholder="Type a message..." style="margin:0; flex:1;">
          <button class="btn" id="send" style="flex:none;">Send</button>
        </div>
      </div>
    </div>`);
  document.body.appendChild(wrap);

  let interval;
  const msgsBox = wrap.querySelector('#msgs');

  async function loadMessages(scroll = false) {
    try {
      const { messages } = await API.req(`/api/chat/${tripId}`);
      msgsBox.innerHTML = '';
      if (!messages.length) {
        msgsBox.innerHTML = '<div class="muted" style="text-align:center; margin:auto;">No messages yet. Say hello!</div>';
        return;
      }
      messages.forEach(m => {
        const mine = m.sender_id === API.user.id;
        const b = el(`
          <div class="chat-bubble ${mine ? 'me' : 'them'}">
            <div class="chat-meta">${mine ? 'You' : m.sender_name} · ${new Date(m.created_at).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}</div>
            ${m.body}
          </div>`);
        msgsBox.appendChild(b);
      });
      if (scroll) msgsBox.scrollTop = msgsBox.scrollHeight;
    } catch (e) {
      msgsBox.innerHTML = `<div class="muted">${e.message}</div>`;
    }
  }

  async function send() {
    const input = wrap.querySelector('#chat-input');
    const body = input.value.trim();
    if (!body) return;
    input.value = '';
    try {
      await API.req(`/api/chat/${tripId}`, { method: 'POST', body: JSON.stringify({ body }) });
      await loadMessages(true);
    } catch (e) { toast(e.message, 'error'); }
  }

  wrap.querySelector('#send').onclick = send;
  wrap.querySelector('#chat-input').onkeydown = (e) => { if (e.key === 'Enter') send(); };
  wrap.querySelector('#close').onclick = () => { clearInterval(interval); wrap.remove(); };

  loadMessages(true);
  interval = setInterval(() => loadMessages(true), 4000);
  msgsBox.scrollTop = msgsBox.scrollHeight;
}

// ---------- LIVE DRIVER LOCATION MODAL (for passengers) ----------
function openDriverLocationModal(tripId, routeTitle, driverName) {
  const m = el(`
    <div class="modal-backdrop">
      <div class="modal">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
          <h2 style="margin:0;">📍 Driver's live location</h2>
          <button class="btn small secondary" id="close" style="flex:none;">Close</button>
        </div>
        <p class="muted" style="margin-top:-6px; margin-bottom:14px;">${routeTitle} · ${driverName}</p>
        <div id="loc-body"><div class="loading-box"><div class="spinner"></div></div></div>
      </div>
    </div>`);
  document.body.appendChild(m);

  const interval = setInterval(load, 10000);
  m.querySelector('#close').onclick = () => { clearInterval(interval); m.remove(); };

  async function load() {
    const body = m.querySelector('#loc-body');
    try {
      const data = await API.req(`/api/requests/trip/${tripId}/location`);
      if (data.lat == null || data.lng == null) {
        body.innerHTML = `
          <div class="muted" style="text-align:center; padding:20px;">
            The driver hasn't shared a live location yet.<br>
            Ask them to tap <strong>Share my location</strong> from their Driver dashboard.
          </div>`;
        return;
      }
      body.innerHTML = `
        <div class="map-embed" style="height:260px;">
          <iframe width="100%" height="100%" frameborder="0" style="border:0"
            src="${osmEmbed(data.lat, data.lng, 15)}"></iframe>
        </div>
        <div class="muted" style="margin-top:10px;">
          🚗 <strong>${data.vehicle || data.driver_name}</strong><br>
          📍 Last updated: ${fmtTime(data.last_location_at)}
        </div>
        <a class="map-link" target="_blank" rel="noopener"
           href="https://maps.google.com/?q=${data.lat},${data.lng}">
          🗺️ Open pinpoint in Google Maps
        </a>`;
    } catch (e) {
      body.innerHTML = `<div class="muted">${e.message}</div>`;
    }
  }
  load();
}

// ---------- DRIVER ----------
function viewDriver() {
  const wrap = el(`<div>
    <div id="approval-notice"></div>
    <div id="inbox-panel"></div>
    <div id="location-banner"></div>
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:24px; flex-wrap:wrap; gap:16px;">
      <h1 style="margin:0;">My trips</h1>
      <button class="btn" id="new-trip" ${API.user.driver_status !== 'Approved' ? 'disabled' : ''}>+ Post New Trip</button>
    </div>
    <div id="trips"><div class="card loading-box"><div class="spinner"></div><p class="muted">Loading your trips...</p></div></div>
  </div>`);

  wrap.querySelector('#new-trip').onclick = () => openTripModal(null, loadMine);

  async function loadInbox() {
    try {
      const data = await API.req('/api/driver/inbox');
      const noticeBox = wrap.querySelector('#approval-notice');
      if (data.show_approved_notice) {
        noticeBox.innerHTML = `
          <div class="approval-banner">
            <div>
              <h3>🎉 You're an approved KasiLink driver!</h3>
              <p style="margin:0;">The community admin has approved your account. You can now post trips and manage requests.</p>
            </div>
            <button class="btn small" id="dismiss-approval">Got it</button>
          </div>`;
        noticeBox.querySelector('#dismiss-approval').onclick = async () => {
          await API.req('/api/driver/approval-notice/seen', { method: 'PATCH' });
          noticeBox.innerHTML = '';
        };
      } else {
        noticeBox.innerHTML = '';
      }

      const inbox = wrap.querySelector('#inbox-panel');
      if (data.messages.length) {
        const items = data.messages.map(m => `
          <div class="inbox-item ${m.read_at ? '' : 'unread'}">
            <div class="meta">👤 ${m.admin_name} (Admin) · ${fmtTime(m.created_at)}</div>
            <div>${m.body}</div>
          </div>`).join('');
        inbox.innerHTML = `
          <div class="card" style="margin-bottom:20px;">
            <h2 style="margin:0 0 12px 0; font-size:1.1rem;">📬 Admin Messages ${data.unread ? `<span class="pill Unverified">${data.unread} new</span>` : ''}</h2>
            ${items}
          </div>`;
      } else {
        inbox.innerHTML = '';
      }
    } catch (e) { /* ignore */ }
  }

  function setupLocationSharing() {
    const banner = wrap.querySelector('#location-banner');
    banner.innerHTML = `
      <div class="card" style="margin-bottom:20px; background:#f8fafc;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
          <div>
            <strong>📍 Share live location</strong>
            <p class="muted" style="margin:4px 0 0 0; font-size:0.88rem;">
              Helps the admin and approved passengers see where you are while on a trip.
            </p>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button class="btn small" id="share-loc-once">Share once</button>
            <button class="btn small secondary" id="share-loc-live">Start live sharing</button>
          </div>
        </div>
      </div>`;

    let watchId = null;
    let timer = null;

    const sendPosition = (pos) => API.req('/api/driver/location', {
      method: 'POST',
      body: JSON.stringify({ lat: pos.coords.latitude, lng: pos.coords.longitude })
    });

    banner.querySelector('#share-loc-once').onclick = () => {
      if (!navigator.geolocation) return toast('Geolocation not supported', 'error');
      navigator.geolocation.getCurrentPosition(async (pos) => {
        try {
          await sendPosition(pos);
          toast('Location shared', 'success');
        } catch (e) { toast(e.message, 'error'); }
      }, () => toast('Location permission denied', 'error'));
    };

    banner.querySelector('#share-loc-live').onclick = () => {
      if (!navigator.geolocation) return toast('Geolocation not supported', 'error');
      if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
      if (timer) { clearInterval(timer); timer = null; }

      watchId = navigator.geolocation.watchPosition(async (pos) => {
        try { await sendPosition(pos); } catch { /* ignore */ }
      }, () => toast('Location permission denied', 'error'), {
        enableHighAccuracy: true, maximumAge: 5000, timeout: 15000
      });

      timer = setInterval(() => {
        navigator.geolocation.getCurrentPosition(async (pos) => {
          try { await sendPosition(pos); } catch { /* ignore */ }
        });
      }, 30000);

      toast('Live sharing started — keep this page open', 'success');
    };
  }

  async function loadMine() {
    const box = wrap.querySelector('#trips');
    box.innerHTML = '<div class="card loading-box"><div class="spinner"></div></div>';
    try {
      const { trips } = await API.req('/api/trips/mine');
      box.innerHTML = '';
      if (!trips.length) {
        box.appendChild(el('<div class="card muted" style="text-align:center; padding:60px;">You have not posted any trips yet. Click "+ Post New Trip" to get started.</div>'));
        return;
      }
      for (const t of trips) {
        const card = el(`
          <div class="card trip-card">
            <h3><span>${t.origin} <span style="color:var(--border);font-weight:400">→</span> ${t.destination}</span> ${statusPill(t.status)}</h3>
            <div class="meta">📅 ${fmtTime(t.departure_time)} · 💺 Seats ${t.available_seats}/${t.total_seats} · 💰 R${t.contribution_zar}</div>
            ${t.distance_km ? `<div class="meta">📏 Approx. ${t.distance_km} km</div>` : ''}
            <div class="meta">${t.accepts_parcels ? '📦 Accepts parcels' + (t.max_parcel_note ? ` — ${t.max_parcel_note}` : '') : '🚫 No parcels'}</div>
            <div class="row mt" style="margin-top:20px; background:#f8fafc; padding:16px; border-radius:var(--radius-md); border:1px solid var(--border);">
              <select data-status style="margin:0; flex:1; background:#fff;">
                ${['Open','Leaving Soon','Departed','Completed','Cancelled'].map(s =>
                  `<option ${s===t.status?'selected':''}>${s}</option>`).join('')}
              </select>
              <button class="btn small" data-save style="flex:none; width:auto;">Update status</button>
            </div>
            <div class="row mt" style="margin-top:12px;">
              <button class="btn small secondary" data-chat>💬 Trip chat</button>
              <button class="btn small secondary" data-edit ${t.status !== 'Open' ? 'disabled' : ''}>✏️ Edit trip</button>
              <button class="btn small danger" data-del ${!['Open','Cancelled'].includes(t.status) ? 'disabled' : ''}>🗑️ Delete</button>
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
        card.querySelector('[data-chat]').onclick = () => openChatModal(t.id, `${t.origin} → ${t.destination}`, 'passengers');
        card.querySelector('[data-edit]').onclick = () => openTripModal(t, loadMine);
        card.querySelector('[data-del]').onclick = async () => {
          if (!confirm('Delete this trip permanently?')) return;
          try {
            await API.req(`/api/trips/${t.id}`, { method: 'DELETE' });
            toast('Trip deleted', 'success');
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

  setupLocationSharing();
  loadInbox();
  loadMine();

  if (API.user.driver_status !== 'Approved') {
    return el(`
      <div>
        <div id="approval-notice"></div>
        <h1>Driver Dashboard</h1>
        <div class="card" style="text-align:center; padding:40px;">
          <h2 style="color:var(--danger);">Account Not Approved</h2>
          <p class="muted">Your driver status is currently: <strong>${API.user.driver_status}</strong>.</p>
          <p class="muted">You cannot post trips or manage requests until an admin approves your account.</p>
        </div>
      </div>`);
  }

  return wrap;
}

function openTripModal(trip, onDone) {
  const editing = !!trip;
  const defTime = trip ? new Date(trip.departure_time) : new Date(Date.now() + 3600*1000);
  const local = new Date(defTime.getTime() - defTime.getTimezoneOffset()*60000).toISOString().slice(0,16);
  const m = el(`
    <div class="modal-backdrop">
      <div class="modal">
        <h2>${editing ? 'Edit trip' : 'Post a new trip'}</h2>
        <label>Origin</label><input id="o" value="${trip ? trip.origin : ''}" placeholder="e.g. Kayamandi Taxi Rank">
        <label>Destination</label><input id="d" value="${trip ? trip.destination : ''}" placeholder="e.g. Stellenbosch Campus">
        <label>Departure time</label><input id="dt" type="datetime-local" value="${local}">
        <div class="row">
          <div><label>Total seats</label><input id="ts" type="number" min="1" value="${trip ? trip.total_seats : 3}"></div>
          <div><label>Available seats</label><input id="as" type="number" min="0" value="${trip ? trip.available_seats : 3}"></div>
        </div>
        <label>Contribution per seat (ZAR)</label><input id="cz" type="number" min="0" value="${trip ? trip.contribution_zar : 40}">
        <div style="display:flex; align-items:center; gap:12px; margin: 20px 0; background:#f8fafc; padding:16px; border-radius:var(--radius-md); border:1px solid var(--border);">
          <input id="ap" type="checkbox" style="width:20px; height:20px; margin:0; cursor:pointer;" ${trip && trip.accepts_parcels ? 'checked' : ''}>
          <label for="ap" style="margin:0; cursor:pointer; font-size:1rem;">Accepts small parcels</label>
        </div>
        <label>Max parcel note</label><input id="mp" value="${trip && trip.max_parcel_note ? trip.max_parcel_note : ''}" placeholder="e.g. Fits in boot, up to 5kg">
        <label>Notes</label><textarea id="n" placeholder="Any extra info for passengers">${trip && trip.notes ? trip.notes : ''}</textarea>
        <div class="row mt" style="margin-top:28px;">
          <button class="btn secondary" id="cancel">Cancel</button>
          <button class="btn" id="submit">${editing ? 'Save changes' : 'Create trip'}</button>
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
      if (editing) {
        await API.req(`/api/trips/${trip.id}`, { method: 'PATCH', body: JSON.stringify(body) });
        toast('Trip updated', 'success');
      } else {
        await API.req('/api/trips', { method: 'POST', body: JSON.stringify(body) });
        toast('Trip posted successfully', 'success');
      }
      m.remove(); onDone();
    } catch (e) { toast(e.message, 'error'); }
  };
  document.body.appendChild(m);
}

// ---------- ADMIN ----------
function viewAdmin() {
  const wrap = el(`<div>
    <h1>Community admin</h1>
    <div class="stat-grid" id="stats"><div class="card loading-box" style="grid-column:1/-1"><div class="spinner"></div></div></div>
    <h2>Driver Applications</h2>
    <div id="pending-drivers" class="grid"></div>
    <h2>Reports & Complaints</h2>
    <div id="reports"></div>
    <h2>Live driver tracking</h2>
    <div id="tracking"></div>
    <h2>All Members</h2>
    <div id="users"></div>
    <h2>Flagged trips</h2>
    <div id="flagged"></div>
  </div>`);

  // Clickable stat modal
  async function openStatModal(title, loader, renderer) {
    const m = el(`
      <div class="modal-backdrop">
        <div class="modal">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
            <h2 style="margin:0;">${title}</h2>
            <button class="btn small secondary" id="close" style="flex:none;">Close</button>
          </div>
          <div id="stat-body"><div class="loading-box"><div class="spinner"></div></div></div>
        </div>
      </div>`);
    document.body.appendChild(m);
    m.querySelector('#close').onclick = () => m.remove();
    const body = m.querySelector('#stat-body');
    try {
      const data = await loader();
      body.innerHTML = renderer(data);
    } catch (e) {
      body.innerHTML = `<div class="muted">${e.message}</div>`;
    }
  }

  async function loadStats() {
    try {
      const s = await API.req('/api/admin/summary');
      const statsEl = wrap.querySelector('#stats');
      statsEl.innerHTML = `
        <div class="stat clickable" data-stat="activeTrips" style="cursor:pointer;">
          <div class="num">${s.activeTrips}</div><div class="muted">Active trips</div>
        </div>
        <div class="stat clickable" data-stat="openSeats" style="cursor:pointer;">
          <div class="num">${s.openSeats}</div><div class="muted">Open seats</div>
        </div>
        <div class="stat clickable" data-stat="pending" style="cursor:pointer;">
          <div class="num">${s.pending}</div><div class="muted">Pending requests</div>
        </div>
        <div class="stat clickable" data-stat="flagged" style="cursor:pointer;">
          <div class="num">${s.flagged}</div><div class="muted">Flagged items</div>
        </div>
        <div class="stat clickable" data-stat="pendingDrivers" style="cursor:pointer;">
          <div class="num" style="color:var(--accent);">${s.pendingDrivers}</div><div class="muted">Pending Drivers</div>
        </div>
        <div class="stat clickable" data-stat="approvedDrivers" style="cursor:pointer;">
          <div class="num">${s.approvedDrivers}</div><div class="muted">Approved Drivers</div>
        </div>
        <div class="stat clickable" data-stat="disabledDrivers" style="cursor:pointer;">
          <div class="num" style="color:var(--danger);">${s.disabledDrivers}</div><div class="muted">Disabled accounts</div>
        </div>
        <div class="stat clickable" data-stat="totalRequests" style="cursor:pointer;">
          <div class="num">${s.totalRequests}</div><div class="muted">Total Requests</div>
        </div>
        <div class="stat clickable" data-stat="totalParcels" style="cursor:pointer;">
          <div class="num">${s.totalParcels}</div><div class="muted">Parcels Sent</div>
        </div>
        <div class="stat clickable" data-stat="seatsBooked" style="cursor:pointer;">
          <div class="num">${s.seatsBooked}</div><div class="muted">Seats Booked</div>
        </div>
        <div class="stat clickable" data-stat="openReports" style="cursor:pointer;">
          <div class="num" style="color:var(--danger);">${s.openReports}</div><div class="muted">Open reports</div>
        </div>`;

      statsEl.querySelectorAll('.stat.clickable').forEach(card => {
        card.onclick = () => {
          const stat = card.dataset.stat;
          if (stat === 'pendingDrivers') {
            wrap.querySelector('#pending-drivers').scrollIntoView({ behavior: 'smooth', block: 'start' });
          } else if (stat === 'openReports') {
            wrap.querySelector('#reports').scrollIntoView({ behavior: 'smooth', block: 'start' });
          } else if (stat === 'flagged') {
            wrap.querySelector('#flagged').scrollIntoView({ behavior: 'smooth', block: 'start' });
          } else if (stat === 'disabledDrivers') {
            wrap.querySelector('#users').scrollIntoView({ behavior: 'smooth', block: 'start' });
          } else if (stat === 'activeTrips' || stat === 'openSeats') {
            openStatModal(stat === 'activeTrips' ? 'Active Trips' : 'Open Seats',
              () => API.req('/api/trips'),
              ({ trips }) => {
                const filtered = stat === 'openSeats'
                  ? trips.filter(t => ['Open','Leaving Soon'].includes(t.status) && t.available_seats > 0)
                  : trips.filter(t => ['Open','Leaving Soon'].includes(t.status));
                if (!filtered.length) return '<div class="muted">No active trips right now.</div>';
                return filtered.map(t => `
                  <div class="card" style="margin-bottom:10px;">
                    <strong>${t.origin} → ${t.destination}</strong><br>
                    <span class="muted">${fmtTime(t.departure_time)} · Seats ${t.available_seats}/${t.total_seats} · Driver: ${t.driver_name}</span>
                  </div>`).join('');
              });
          } else if (stat === 'pending' || stat === 'totalRequests' || stat === 'totalParcels' || stat === 'seatsBooked') {
            openStatModal('Requests Overview',
              () => API.req('/api/admin/users').then(() => API.req('/api/admin/reports')), // ensure we have data
              () => {
                // We'll fetch requests via admin users + trips workaround:
                // Actually we need a dedicated requests list; simple fallback shows summary text.
                return `<div class="muted">View individual requests on each trip's detail page or via the driver dashboard.</div>`;
              });
          } else if (stat === 'approvedDrivers') {
            openStatModal('Approved Drivers',
              () => API.req('/api/admin/users'),
              ({ users }) => {
                const drivers = users.filter(u => u.driver_status === 'Approved' && !u.disabled);
                if (!drivers.length) return '<div class="muted">No approved drivers.</div>';
                return drivers.map(u => `
                  <div class="card" style="margin-bottom:10px;">
                    <strong>${u.name}</strong> ${u.verified ? '<span class="pill Verified">Verified</span>' : ''}<br>
                    <span class="muted">${u.email} · ${u.vehicle_colour || ''} ${u.vehicle_type || ''} (${u.license_plate || '—'})</span>
                  </div>`).join('');
              });
          }
        };
      });
    } catch (e) { toast(e.message, 'error'); }
  }

  async function loadReports() {
    const box = wrap.querySelector('#reports');
    try {
      const { reports } = await API.req('/api/admin/reports');
      box.innerHTML = '';
      if (!reports.length) { box.appendChild(el('<div class="card muted" style="text-align:center; padding:30px;">No reports yet.</div>')); return; }
      reports.forEach(r => {
        const card = el(`
          <div class="card report-card ${r.status.toLowerCase()}" style="margin-bottom:12px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap;">
              <div>
                <strong>${r.category}</strong>
                <div class="muted" style="font-size:0.85rem;">
                  Reported by ${r.reporter_name} (${r.reporter_role})
                  ${r.trip_origin ? ` · Trip: ${r.trip_origin} → ${r.trip_destination}` : ''}
                </div>
              </div>
              ${statusPill(r.status)}
            </div>
            <div class="muted" style="margin-top:8px;">${r.description}</div>
            ${r.admin_notes ? `<div class="muted" style="margin-top:8px; background:#f8fafc; padding:10px; border-radius:6px;"><strong>Admin notes:</strong> ${r.admin_notes}</div>` : ''}
            <div class="row mt" style="margin-top:12px;">
              ${r.status === 'Open' ? `
                <button class="btn small" data-resolve>Mark Resolved</button>
                <button class="btn small secondary" data-dismiss>Dismiss</button>
              ` : ''}
            </div>
          </div>`);
        const resolveBtn = card.querySelector('[data-resolve]');
        const dismissBtn = card.querySelector('[data-dismiss]');
        if (resolveBtn) resolveBtn.onclick = async () => {
          const notes = prompt('Optional admin notes:') || '';
          await API.req(`/api/admin/reports/${r.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'Resolved', admin_notes: notes }) });
          toast('Report resolved', 'success'); loadReports(); loadStats();
        };
        if (dismissBtn) dismissBtn.onclick = async () => {
          await API.req(`/api/admin/reports/${r.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'Dismissed' }) });
          toast('Report dismissed', 'success'); loadReports(); loadStats();
        };
        box.appendChild(card);
      });
    } catch (e) { box.innerHTML = `<div class="muted">${e.message}</div>`; }
  }

  async function loadTracking() {
    const box = wrap.querySelector('#tracking');
    box.innerHTML = '<div class="card loading-box"><div class="spinner"></div></div>';
    try {
      const { drivers } = await API.req('/api/admin/tracking');
      box.innerHTML = `
        <div style="display:flex; justify-content:flex-end; margin-bottom:10px;">
          <button class="btn small secondary" id="refresh-tracking">🔄 Refresh tracking</button>
        </div>`;
      box.querySelector('#refresh-tracking').onclick = loadTracking;

      if (!drivers.length) {
        box.appendChild(el('<div class="card muted" style="text-align:center; padding:30px;">No active drivers.</div>'));
        return;
      }

      drivers.forEach(d => {
        const hasLoc = d.last_lat != null && d.last_lng != null;
        const lastSeen = hasLoc ? fmtTime(d.last_location_at) : 'Never';
        const mapHtml = hasLoc
          ? `<div class="map-embed" style="height:220px; margin-top:10px;">
               <iframe width="100%" height="100%" frameborder="0" style="border:0"
                 src="${osmEmbed(d.last_lat, d.last_lng, 15)}"></iframe>
             </div>
             <a class="map-link" target="_blank" rel="noopener"
                href="https://maps.google.com/?q=${d.last_lat},${d.last_lng}">
                🗺️ Open in Google Maps
             </a>`
          : '';
        const card = el(`
          <div class="card tracking-row">
            <div style="flex:1;">
              <div style="font-weight:700; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                ${d.name}
                ${hasLoc ? '<span class="pill Verified">📍 Tracking active</span>' : '<span class="pill Unverified">No location yet</span>'}
                ${d.trip_id ? `<span class="pill LeavingSoon">On trip: ${d.trip_status}</span>` : ''}
              </div>
              <div class="tracking-meta">📞 ${d.contact_phone || '—'}</div>
              ${d.trip_id ? `<div class="tracking-meta">🚐 ${d.origin} → ${d.destination}${d.distance_km ? ` · ${d.distance_km} km` : ''}</div>` : ''}
              <div class="tracking-meta">📍 Last seen: ${lastSeen}</div>
              ${mapHtml}
            </div>
            <div style="display:flex; flex-direction:column; gap:8px;">
              <button class="btn small secondary" data-msg>📨 Message driver</button>
              <button class="btn small danger" data-disable>🚫 Disable account</button>
            </div>
          </div>`);
        card.querySelector('[data-msg]').onclick = () => openAdminMessageModal(d.id, d.name);
        card.querySelector('[data-disable]').onclick = () => disableUser(d.id, d.name, () => { loadTracking(); loadUsers(); loadStats(); });
        box.appendChild(card);
      });
    } catch (e) { box.innerHTML = `<div class="muted">${e.message}</div>`; }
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
                  📞 <strong>Contact:</strong> ${u.contact_phone || '—'}<br>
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
          <div class="card spaced" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:16px; ${u.disabled ? 'opacity:0.7; border-left:4px solid var(--danger);' : ''}">
            <div>
              <div style="font-weight:700; font-size:1.1rem; margin-bottom:6px; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                ${u.name}
                ${u.verified ? '<span class="pill Verified">Verified</span>' : '<span class="pill Unverified">Pending Verification</span>'}
                ${u.driver_status !== 'None' && u.driver_status !== 'Approved' ? `<span class="pill ${u.driver_status.replace(/\s/g, '')}">${u.driver_status}</span>` : ''}
                ${u.disabled ? `<span class="pill Flag">DISABLED</span>` : ''}
              </div>
              <div class="muted" style="font-size:0.9rem;">${u.email} · <span style="text-transform:capitalize;">${u.role}</span></div>
              ${u.disabled && u.disabled_reason ? `<div class="muted" style="font-size:0.85rem; color:var(--danger);">Reason: ${u.disabled_reason}</div>` : ''}
            </div>
            <div class="row" style="flex:none;">
              <button class="btn small secondary" data-verify>Toggle Verify</button>
              ${u.role === 'driver' || u.driver_status === 'Approved' ? `<button class="btn small secondary" data-msg>📨 Message</button>` : ''}
              <button class="btn small ${u.disabled ? '' : 'danger'}" data-disable>${u.disabled ? 'Re-enable' : 'Disable'}</button>
            </div>
          </div>`);
        card.querySelector('[data-verify]').onclick = async () => {
          try {
            await API.req(`/api/admin/users/${u.id}/verify`, { method: 'PATCH', body: JSON.stringify({ verified: !u.verified }) });
            toast('Verification updated', 'success'); loadUsers();
          } catch (e) { toast(e.message, 'error'); }
        };
        const msgBtn = card.querySelector('[data-msg]');
        if (msgBtn) msgBtn.onclick = () => openAdminMessageModal(u.id, u.name);
        card.querySelector('[data-disable]').onclick = () => {
          if (u.disabled) {
            disableUser(u.id, u.name, () => { loadUsers(); loadStats(); }, false);
          } else {
            disableUser(u.id, u.name, () => { loadUsers(); loadStats(); }, true);
          }
        };
        box.appendChild(card);
      });
    } catch (e) { toast(e.message, 'error'); }
  }

  async function disableUser(id, name, cb, askReason = true) {
    let reason = null;
    if (askReason) {
      reason = prompt(`Reason for disabling ${name}?`, 'Suspended by admin');
      if (reason === null) return;
    }
    try {
      await API.req(`/api/admin/users/${id}/disable`, {
        method: 'PATCH',
        body: JSON.stringify({ disabled: askReason, reason })
      });
      toast(askReason ? 'Account disabled' : 'Account re-enabled', 'success');
      cb();
    } catch (e) { toast(e.message, 'error'); }
  }

  function openAdminMessageModal(userId, userName) {
    const m = el(`
      <div class="modal-backdrop">
        <div class="modal">
          <h2>Message ${userName}</h2>
          <label>Message</label>
          <textarea id="msg-body" placeholder="Write your message..."></textarea>
          <div class="row mt" style="margin-top:20px;">
            <button class="btn secondary" id="cancel">Cancel</button>
            <button class="btn" id="send">Send</button>
          </div>
        </div>
      </div>`);
    m.querySelector('#cancel').onclick = () => m.remove();
    m.querySelector('#send').onclick = async () => {
      const body = m.querySelector('#msg-body').value.trim();
      if (!body) return toast('Message cannot be empty', 'error');
      try {
        await API.req('/api/admin/messages', { method: 'POST', body: JSON.stringify({ recipient_id: userId, body }) });
        toast('Message sent', 'success');
        m.remove();
      } catch (e) { toast(e.message, 'error'); }
    };
    document.body.appendChild(m);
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

  loadStats(); loadReports(); loadTracking(); loadUsers(); loadFlagged();
  return wrap;
}

// Boot: refresh session (role/status) then render
refreshSessionIfPossible().then(render).catch(render);
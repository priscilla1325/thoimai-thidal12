/**
 * CLEAN MADURAI – Main App Controller
 * Roles: citizen | sanitation_worker | admin
 * Overflow: 60%=warning | 80%=almost_full (yellow) | 95%=pending_collection (auto cleaning request)
 */

// ══════════════════════════════════════
// STATE
// ══════════════════════════════════════
const AppState = {
    currentPage: 'dashboard',
    currentWard: '12',
    currentRole: 'citizen',
    iotRunning: true,
    alertCount: 0,
    resolvedCount: 0,
    warningCount: 0,
    cleaningRequests: [],
    reportHistory: [],
    pointsHistory: [],
    leaderboard: [
        { name: 'Priya S', ward: 'Ward 14', pts: 350, avatar: 'P' },
        { name: 'Murugan K', ward: 'Ward 12', pts: 275, avatar: 'M' },
        { name: 'Lakshmi R', ward: 'Ward 13', pts: 210, avatar: 'L' },
        { name: 'Arjun T', ward: 'Ward 16', pts: 195, avatar: 'A' },
        { name: 'Deepa N', ward: 'Ward 15', pts: 140, avatar: 'D' },
    ],
    audioCtx: null,
    buzzerActive: false,
    // Overflow tier tracking
    prevBioFill: 0,
    prevNonbioFill: 0,
    bioAlmostFull: false,
    bioPending: false,
    nonbioAlmostFull: false,
    nonbioPending: false,
};

// ══════════════════════════════════════
// INIT
// ══════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
    startClock();
    startIoTLoop();
    renderLeaderboard();
    updateRewardsUI();
    renderAlertsPage();
    updateReportDateTime();
    setInterval(updateReportDateTime, 1000);
    renderESP32Code();
    renderBinStatusGrid();
    renderRoleBadge();
    renderCleaningRequestsPanel();
    setTimeout(() => {
        if (window.MapEngine) {
            MapEngine.renderMarkers();
            MapEngine.renderAllBinsList();
        }
    }, 120);
    showToast('🟢 CleanMadurai online · Firebase connected · Ward 12', 'success');
});

// ══════════════════════════════════════
// ROLE MANAGEMENT
// ══════════════════════════════════════
function switchRole(role) {
    AppState.currentRole = role;
    FirebaseSim.setActiveRole(role);
    renderRoleBadge();
    const roleInfo = FirebaseSim.getRoles()[role];
    // Hide/show role-gated sections
    document.querySelectorAll('[data-role]').forEach(el => {
        const allowed = el.dataset.role.split(',').map(s => s.trim());
        el.style.display = allowed.includes(role) ? '' : 'none';
    });
    renderCleaningRequestsPanel();
    if (AppState.currentPage === 'alerts') renderAlertsPage();
    showToast(roleInfo.icon + ' Role: ' + roleInfo.label, 'success');
    // Close dropdown
    const dd = document.getElementById('roleDropdown');
    if (dd) dd.classList.remove('open');
}

function renderRoleBadge() {
    const badge = document.getElementById('roleBadge');
    if (!badge) return;
    const r = FirebaseSim.getRoles()[AppState.currentRole];
    badge.textContent = r ? r.icon + ' ' + r.label : '';
    badge.style.color = r ? r.color : '#fff';
}

function toggleRoleDropdown() {
    const dd = document.getElementById('roleDropdown');
    if (dd) dd.classList.toggle('open');
}

// ══════════════════════════════════════
// CLOCK
// ══════════════════════════════════════
function startClock() {
    function tick() {
        const now = new Date();
        const t = now.toLocaleTimeString('en-IN', { hour12: false });
        const el = document.getElementById('headerClock');
        if (el) el.textContent = t;
        const sync = document.getElementById('cloudSyncTime');
        if (sync) sync.textContent = t;
    }
    tick();
    setInterval(tick, 1000);
}

// ══════════════════════════════════════
// NAVIGATION
// ══════════════════════════════════════
function navigate(page) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    const pageEl = document.getElementById('page-' + page);
    const navEl = document.getElementById('nav-' + page);
    if (pageEl) pageEl.classList.add('active');
    if (navEl) navEl.classList.add('active');
    AppState.currentPage = page;
    if (page === 'map') { setTimeout(() => { MapEngine.renderMarkers(); MapEngine.renderAllBinsList(); }, 50); }
    if (page === 'rewards') updateRewardsUI();
    if (page === 'alerts') renderAlertsPage();
    if (page === 'iot') renderFirebaseJson();
    // Scroll to top smoothly
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Navigate to the previous or next page in the page order
const PAGE_ORDER = ['dashboard', 'iot', 'map', 'report', 'rewards', 'alerts', 'admin'];
function navigatePage(dir, current) {
    const idx = PAGE_ORDER.indexOf(current);
    if (idx === -1) return;
    const targetIdx = dir === 'next' ? idx + 1 : idx - 1;
    if (targetIdx < 0 || targetIdx >= PAGE_ORDER.length) return;
    navigate(PAGE_ORDER[targetIdx]);
}

// ══════════════════════════════════════
// WARD CHANGE
// ══════════════════════════════════════
function changeWard(ward) {
    AppState.currentWard = ward;
    const wardNames = { 12: 'Ward 12 – Anna Nagar', 13: 'Ward 13 – KK Nagar', 14: 'Ward 14 – Koodal Nagar', 15: 'Ward 15 – Goripalayam', 16: 'Ward 16 – Meenakshi Nagar' };
    const lbl = document.getElementById('dashWardLabel');
    if (lbl) lbl.textContent = (wardNames[ward] || 'Ward ' + ward) + ' · Madurai Municipal Corporation';
    showToast('📍 Switched to ' + (wardNames[ward] || 'Ward ' + ward), 'info');
}

// ══════════════════════════════════════
// IOT TICK LOOP (3s)
// ══════════════════════════════════════
function startIoTLoop() {
    setInterval(() => {
        if (!AppState.iotRunning) return;
        const reading = IoTEngine.tick();
        FirebaseSim.writeIoTData(reading.bio, reading.nonbio);
        updateDashboard(reading);
        emitPacket(reading);
        updateFirebaseJson();
        checkFillAlerts('bio', reading.bio);
        checkFillAlerts('nonbio', reading.nonbio);
        if (reading.bio.wrong_waste && !AppState.buzzerActive) autoWrongWaste('bio');
        if (reading.nonbio.wrong_waste && !AppState.buzzerActive) autoWrongWaste('nonbio');
        if (AppState.currentPage === 'map') { MapEngine.renderMarkers(); MapEngine.renderAllBinsList(); }
        if (AppState.currentPage === 'alerts') renderBinStatusGrid();
    }, 3000);
}

// ══════════════════════════════════════
// DASHBOARD UPDATE
// ══════════════════════════════════════
function updateDashboard(reading) {
    const bio = reading.bio;
    const nonbio = reading.nonbio;

    // BIO
    setText('bioFillPct', Math.round(bio.fill_percent) + '%');
    setBar('bioFillBar', bio.fill_percent, 'bio');
    setText('bioMoisture', bio.moisture_pct.toFixed(1) + '%');
    setText('bioUltrasonic', bio.ultrasonic_cm + ' cm');
    setText('bioDetection', bio.detection);
    setText('bioLastUpdate', new Date().toLocaleTimeString('en-IN'));
    colorEl('bioFillPct', bio.fill_percent >= 95 ? 'var(--red)' : bio.fill_percent >= 80 ? 'var(--yellow)' : bio.fill_percent >= 60 ? 'var(--orange)' : 'var(--green)');
    colorSensor('bioMoisture', bio.moisture_pct >= 60 ? 'green' : 'orange');
    colorSensor('bioDetection', bio.wrong_waste ? 'red' : bio.detection.includes('✓') ? 'green' : 'orange');
    updateBadge('bioStatus', bio.status);
    updateBinCard('bioBinCard', bio.fill_percent);

    // NON-BIO
    setText('nonbioFillPct', Math.round(nonbio.fill_percent) + '%');
    setBar('nonbioFillBar', nonbio.fill_percent, 'nonbio');
    setText('nonbioMetal', nonbio.metal_detected ? '✓ Detected' : 'Not Detected');
    setText('nonbioIR', nonbio.ir_detected ? '✓ Active' : 'Inactive');
    setText('nonbioUltrasonic', nonbio.ultrasonic_cm + ' cm');
    setText('nonbioLastUpdate', new Date().toLocaleTimeString('en-IN'));
    colorEl('nonbioFillPct', nonbio.fill_percent >= 95 ? 'var(--red)' : nonbio.fill_percent >= 80 ? 'var(--yellow)' : nonbio.fill_percent >= 60 ? 'var(--orange)' : 'var(--blue)');
    colorSensor('nonbioMetal', nonbio.metal_detected ? 'blue' : null);
    colorSensor('nonbioIR', nonbio.ir_detected ? 'blue' : null);
    updateBadge('nonbioStatus', nonbio.status);
    updateBinCard('nonbioBinCard', nonbio.fill_percent);

    // Stats
    setText('statAlerts', AppState.alertCount);
    setText('statMyPoints', FirebaseSim.getPoints());
    updateAlertBadge(Math.max(0, AppState.alertCount - AppState.resolvedCount));
}

function setBar(id, pct, type) {
    const el = document.getElementById(id);
    if (!el) return;
    el.style.width = Math.min(100, pct) + '%';
    el.className = 'fill-bar';
    if (pct >= 95) el.classList.add('danger');
    else if (pct >= 80) el.classList.add('warn');
    else if (pct >= 60) el.classList.add('warn');
    else el.classList.add(type);
}

function updateBadge(id, status) {
    const el = document.getElementById(id);
    if (!el) return;
    const labels = {
        available: 'Available',
        warning: '🟡 Warning (>60%)',
        almost_full: '🟠 Almost Full (>80%)',
        pending_collection: '🔴 Pending Collection',
        collecting: '🚛 Collecting',
    };
    el.textContent = labels[status] || status;
    el.className = 'bin-status-badge ' + (status === 'almost_full' ? 'warning' : status === 'pending_collection' ? 'alert_sent' : status);
}

function updateBinCard(cardId, fill) {
    const card = document.getElementById(cardId);
    if (!card) return;
    card.className = card.className.replace(/\b(warning|alert-sent)\b/g, '').trim();
    if (fill >= 95) card.classList.add('alert-sent');
    else if (fill >= 80) card.classList.add('warning');
    else if (fill >= 60) card.classList.add('warning');
}

function setText(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; }
function colorEl(id, color) { const el = document.getElementById(id); if (el) el.style.color = color; }
function colorSensor(id, c) {
    const el = document.getElementById(id);
    if (!el) return;
    el.className = 'sensor-value';
    if (c) el.classList.add(c);
}

// ══════════════════════════════════════
// TWO-TIER OVERFLOW DETECTION
// 60% → warning
// 80% → almost_full → Yellow Alert modal
// 95% → pending_collection → Auto cleaning request + assign sanitation worker
// ══════════════════════════════════════
function checkFillAlerts(which, data) {
    const pct = data.fill_percent;
    const prev = which === 'bio' ? AppState.prevBioFill : AppState.prevNonbioFill;
    const binId = which === 'bio' ? 'B-12-01' : 'N-12-01';
    const binLabel = which === 'bio' ? '🌿 Biodegradable Bin' : '♻️ Non-Bio Bin';
    const afKey = which === 'bio' ? 'bioAlmostFull' : 'nonbioAlmostFull';
    const pcKey = which === 'bio' ? 'bioPending' : 'nonbioPending';

    // ── Tier 1: 80% Almost Full (Yellow Alert) ──
    if (pct >= 80 && prev < 80 && !AppState[afKey]) {
        AppState[afKey] = true;
        AppState.alertCount++;
        AppState.warningCount++;
        const alertId = FirebaseSim.addAlert(binId, 'almost_full',
            `${binLabel} reached 80% – Status: Almost Full`);
        updateAlertBadge(AppState.alertCount - AppState.resolvedCount);
        showAlertModal('🟡', `${binLabel} – Almost Full`,
            `Fill level: ${pct.toFixed(1)}%\nStatus: ALMOST FULL (>80%)\n\nWard ${AppState.currentWard} municipal officer has been notified.\nPlease arrange collection soon to avoid overflow.`);
        addAlertToFeed(
            `🟡 ALMOST FULL: ${binLabel} (${binId}) at ${pct.toFixed(1)}% – Yellow Alert · Ward ${AppState.currentWard}`,
            'warning', alertId);
        setText('aStatWarning', AppState.warningCount);
        playAlertBeep();
    }

    // ── Tier 2: 95% Pending Collection (Auto Cleaning Request) ──
    if (pct >= 95 && prev < 95 && !AppState[pcKey]) {
        AppState[pcKey] = true;
        AppState.alertCount++;
        updateAlertBadge(AppState.alertCount - AppState.resolvedCount);
        const { reqId, worker } = FirebaseSim.addCleaningRequest(binId, AppState.currentWard, which, pct);
        AppState.cleaningRequests.push(reqId);
        const alertId = FirebaseSim.addAlert(binId, 'pending_collection',
            `${binLabel} at ${pct.toFixed(1)}% – Cleaning request ${reqId} auto-generated. Worker ${worker.name} notified.`);
        showAlertModal('🔴', `${binLabel} – Cleaning Request Generated!`,
            `Fill: ${pct.toFixed(1)}% — Status: PENDING COLLECTION\n\n🧹 Assigned Worker: ${worker.name}\n📍 Area: ${worker.area}\n📞 ${worker.phone}\n🆔 Request: ${reqId}\n\nSanitation worker notified via SMS automatically.`);
        addAlertToFeed(
            `🔴 PENDING COLLECTION: ${binLabel} at ${pct.toFixed(1)}% – Request ${reqId} → 🧹 ${worker.name} (${worker.area}) notified`,
            'danger', alertId);
        setText('aStatCritical', AppState.alertCount);
        showToast(`🧹 ${worker.name} notified · Cleaning request ${reqId} sent`, 'warning');
        renderBinStatusGrid();
        renderCleaningRequestsPanel();
        playAlertBeep();
    }

    // Reset flags if bin was emptied
    if (pct < 75) AppState[afKey] = false;
    if (pct < 90) AppState[pcKey] = false;

    if (which === 'bio') AppState.prevBioFill = pct;
    else AppState.prevNonbioFill = pct;
}

function showAlertModal(icon, title, body) {
    setText('alertModalIcon', icon);
    setText('alertModalTitle', title);
    setText('alertModalBody', body);
    const m = document.getElementById('alertModal');
    if (m) m.classList.add('show');
}

// ══════════════════════════════════════
// WRONG WASTE BUZZER
// ══════════════════════════════════════
function triggerWrongWaste(bin) {
    const msg = bin === 'bio'
        ? 'Dry/Metal waste detected in Biodegradable bin! Please use the ♻️ Non-Bio bin.'
        : 'Organic/Wet waste detected in Non-Bio bin! Please use the 🌿 Bio bin.';
    showWrongWasteOverlay('⚠️', msg);
    FirebaseSim.addAlert(bin === 'bio' ? 'B-12-01' : 'N-12-01', 'wrong_waste',
        `Wrong waste in ${bin === 'bio' ? 'Bio' : 'Non-Bio'} bin – Buzzer triggered`);
    addAlertToFeed(
        `🔔 WRONG BIN: Wrong waste in ${bin === 'bio' ? '🌿 Bio' : '♻️ Non-Bio'} Bin – Buzzer activated · Ward ${AppState.currentWard}`,
        'warning', null);
    AppState.warningCount++;
    AppState.alertCount++;
    updateAlertBadge(AppState.alertCount - AppState.resolvedCount);
    setText('aStatWarning', AppState.warningCount);
}

function autoWrongWaste(bin) {
    const msg = bin === 'bio'
        ? 'Sensor: Moisture below threshold → Non-organic waste in Bio bin detected!'
        : 'Sensor: High moisture in Non-Bio bin detected!';
    showWrongWasteOverlay('⚠️', msg);
    addAlertToFeed(
        `🔬 AUTO-DETECT: Wrong waste in ${bin === 'bio' ? '🌿 Bio' : '♻️ Non-Bio'} Bin – Sensor logic triggered buzzer`,
        'warning', null);
}

function showWrongWasteOverlay(emoji, msg) {
    if (AppState.buzzerActive) return;
    AppState.buzzerActive = true;
    setText('wrongWasteEmoji', emoji);
    setText('wrongWasteMsg', msg);
    const ov = document.getElementById('wrongWasteOverlay');
    if (ov) ov.classList.add('show');
    playBuzzer();
}

function dismissWrongWaste() {
    const ov = document.getElementById('wrongWasteOverlay');
    if (ov) ov.classList.remove('show');
    stopBuzzer();
    AppState.buzzerActive = false;
    addAlertToFeed('✅ Wrong bin alert acknowledged by user', 'success', null);
}

// ══════════════════════════════════════
// ALERT MODAL
// ══════════════════════════════════════
function dismissAlertModal() {
    const m = document.getElementById('alertModal');
    if (m) m.classList.remove('show');
}

function resolveAlert() {
    dismissAlertModal();
    AppState.resolvedCount++;
    setText('aStatResolved', AppState.resolvedCount);
    updateAlertBadge(Math.max(0, AppState.alertCount - AppState.resolvedCount));
    addAlertToFeed('✅ Ward Officer notified – Collection truck dispatched', 'success', null);
    showToast('🚛 Collection truck dispatched to Ward ' + AppState.currentWard, 'success');
}

function updateAlertBadge(count) {
    const b = document.getElementById('alertBadge');
    if (!b) return;
    b.style.display = count > 0 ? 'flex' : 'none';
    b.textContent = count;
}

// ══════════════════════════════════════
// CLEANING REQUESTS PANEL (Worker/Admin)
// ══════════════════════════════════════
function renderCleaningRequestsPanel() {
    const panel = document.getElementById('cleaningRequestsPanel');
    if (!panel) return;
    const isVisible = ['sanitation_worker', 'admin'].includes(AppState.currentRole);
    const wrapper = document.getElementById('cleaningRequestsWrap');
    if (wrapper) wrapper.style.display = isVisible ? '' : 'none';
    if (!isVisible) return;

    const requests = FirebaseSim.getCleaningRequests();
    const keys = Object.keys(requests);
    if (keys.length === 0) {
        panel.innerHTML = '<div style="color:var(--text-muted);font-size:0.78rem;padding:8px 0;">No active cleaning requests 🟢</div>';
        return;
    }
    panel.innerHTML = keys.slice(-8).reverse().map(k => {
        const r = requests[k];
        const statusColor = { pending: 'var(--orange)', en_route: 'var(--blue)', completed: 'var(--green)' }[r.status] || 'var(--text-muted)';
        const typeLabel = r.bin_type === 'bio' ? '🌿 Bio' : '♻️ Non-Bio';
        const actionBtns = r.status !== 'completed' ? `
      <button onclick="markEnRoute('${k}')" style="background:var(--blue-dim);color:var(--blue);border:1px solid rgba(14,165,233,0.3);border-radius:6px;padding:4px 10px;font-size:0.62rem;font-weight:700;cursor:pointer">🚛 En Route</button>
      <button onclick="markDone('${k}')"    style="background:var(--green-dim);color:var(--green);border:1px solid rgba(18,183,106,0.3);border-radius:6px;padding:4px 10px;font-size:0.62rem;font-weight:700;cursor:pointer">✓ Completed</button>` : `<span style="font-size:0.65rem;color:var(--green);font-weight:700">✅ Done</span>`;
        return `<div style="background:var(--bg-card);border:1px solid var(--border);border-radius:var(--radius-sm);padding:10px 12px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px">
        <span style="font-size:0.72rem;font-weight:700">${typeLabel} · ${r.request_id}</span>
        <span style="font-size:0.62rem;font-weight:700;color:${statusColor};background:rgba(255,255,255,0.06);padding:2px 8px;border-radius:10px">${r.status.replace('_', ' ').toUpperCase()}</span>
      </div>
      <div style="font-size:0.68rem;color:var(--text-secondary)">🧹 ${r.assigned_worker.name} · ${r.assigned_worker.area} · ${r.assigned_worker.phone}</div>
      <div style="font-size:0.65rem;color:var(--text-muted);margin-top:2px">Fill: ${r.fill_percent?.toFixed(1)}% · Generated: ${r.generated_at?.substring(11, 19)}</div>
      <div style="display:flex;gap:6px;margin-top:8px">${actionBtns}</div>
    </div>`;
    }).join('');
}

function markEnRoute(reqId) {
    FirebaseSim.updateCleaningRequest(reqId, 'en_route');
    addAlertToFeed(`🚛 Worker en route · Request ${reqId}`, 'info', null);
    showToast('🚛 Worker marked as En Route', 'success');
    renderCleaningRequestsPanel();
}

function markDone(reqId) {
    FirebaseSim.updateCleaningRequest(reqId, 'completed');
    IoTEngine.resetBin('bio'); IoTEngine.resetBin('nonbio');
    AppState.bioPending = false; AppState.bioAlmostFull = false; AppState.prevBioFill = 0;
    AppState.nonbioPending = false; AppState.nonbioAlmostFull = false; AppState.prevNonbioFill = 0;
    AppState.resolvedCount++;
    setText('aStatResolved', AppState.resolvedCount);
    updateAlertBadge(Math.max(0, AppState.alertCount - AppState.resolvedCount));
    addAlertToFeed(`✅ Cleaning request ${reqId} completed – Bin reset to 0%`, 'success', null);
    showToast('✅ Collection completed – Bin reset', 'success');
    renderCleaningRequestsPanel();
    renderBinStatusGrid();
}

// ══════════════════════════════════════
// BIN ACTIONS
// ══════════════════════════════════════
function markCollected(bin) {
    IoTEngine.resetBin(bin);
    if (bin === 'bio') { AppState.bioPending = false; AppState.bioAlmostFull = false; AppState.prevBioFill = 0; }
    else { AppState.nonbioPending = false; AppState.nonbioAlmostFull = false; AppState.prevNonbioFill = 0; }
    addAlertToFeed(`🚛 ${bin === 'bio' ? '🌿 Bio' : '♻️ Non-Bio'} bin collected & reset – Ward ${AppState.currentWard}`, 'success', null);
    showToast('✅ Bin marked as collected & reset to 0%', 'success');
    renderBinStatusGrid();
}

function showBinDetails(which) {
    const s = IoTEngine.getState()[which];
    const label = which === 'bio' ? '🌿 Biodegradable Bin' : '♻️ Non-Bio Bin';
    const details = which === 'bio'
        ? `Fill: ${s.fill_percent.toFixed(1)}% | Status: ${s.status}\nMoisture (DHT11): ${s.moisture_pct.toFixed(1)}%\nUltrasonic: ${s.ultrasonic_cm} cm\nDetection: ${s.detection}`
        : `Fill: ${s.fill_percent.toFixed(1)}% | Status: ${s.status}\nMetal Sensor: ${s.metal_detected ? 'Detected' : 'None'}\nIR Proximity: ${s.ir_detected ? 'Active' : 'Inactive'}\nUltrasonic: ${s.ultrasonic_cm} cm`;
    showAlertModal(which === 'bio' ? '🌿' : '♻️', label + ' – Live Sensor Data', details);
}

// ══════════════════════════════════════
// REPORT FORM
// ══════════════════════════════════════
let selectedBinType = 'bio';
let reportLat = null, reportLng = null;

function selectBinType(type) {
    selectedBinType = type;
    document.getElementById('toggleBio').classList.toggle('active', type === 'bio');
    document.getElementById('toggleNonbio').classList.toggle('active', type === 'nonbio');
}

function previewPhoto(input) {
    if (!input.files || !input.files[0]) return;
    const reader = new FileReader();
    reader.onload = e => {
        const p = document.getElementById('photoPreview');
        if (p) { p.src = e.target.result; p.style.display = 'block'; }
    };
    reader.readAsDataURL(input.files[0]);
    const zone = document.getElementById('photoUploadZone');
    if (zone) zone.style.borderColor = 'var(--green)';
    showToast('📷 Photo attached', 'success');
}

function detectLocation() {
    showToast('📍 Detecting GPS...', 'info');
    const fallback = () => {
        reportLat = 9.9252 + (Math.random() - 0.5) * 0.01;
        reportLng = 78.1198 + (Math.random() - 0.5) * 0.01;
        setText2('reportLocation', 'Anna Nagar, Madurai (approx)');
        setText2('reportCoords', `📍 ${reportLat.toFixed(5)}, ${reportLng.toFixed(5)}`);
        showToast('📍 Using approximate Madurai location', 'info');
    };
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(pos => {
            reportLat = pos.coords.latitude; reportLng = pos.coords.longitude;
            setText2('reportLocation', 'Madurai, Tamil Nadu (GPS)');
            setText2('reportCoords', `📍 ${reportLat.toFixed(5)}, ${reportLng.toFixed(5)}`);
            showToast('📍 GPS location detected', 'success');
        }, fallback);
    } else { fallback(); }
}

function setText2(id, val) {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') el.value = val;
    else el.textContent = val;
}

function updateReportDateTime() {
    const el = document.getElementById('reportDateTime');
    if (el) el.value = new Date().toLocaleDateString('en-IN') + ' ' + new Date().toLocaleTimeString('en-IN');
}

function submitReport() {
    const name = document.getElementById('reportName')?.value?.trim();
    const location = document.getElementById('reportLocation')?.value?.trim();
    const desc = document.getElementById('reportDesc')?.value?.trim();
    const ward = document.getElementById('reportWard')?.value;
    if (!name) { showToast('👤 Please enter your name', 'error'); return; }
    if (!location) { showToast('📍 Please enter your location', 'error'); return; }
    const isFirst = !AppState.reportHistory.some(r => r.ward === ward && r.binType === selectedBinType);
    const pts = isFirst ? 50 : 25;
    const reportId = FirebaseSim.addReport({ username: name, latitude: reportLat, longitude: reportLng, location_label: location, bin_type: selectedBinType, description: desc, is_first_reporter: isFirst, status: 'pending', ward });
    FirebaseSim.awardPoints(pts);
    AppState.reportHistory.push({ ward, binType: selectedBinType, name, id: reportId, time: new Date().toLocaleTimeString() });
    AppState.pointsHistory.unshift({
        type: 'earn',
        reason: isFirst ? `🥇 First Reporter – ${selectedBinType === 'bio' ? '🌿' : '♻️'} bin overflow` : `📸 Report – ${selectedBinType === 'bio' ? '🌿' : '♻️'} bin`,
        pts, time: new Date().toLocaleTimeString('en-IN')
    });
    setText('statReports', AppState.reportHistory.length);
    setText('statMyPoints', FirebaseSim.getPoints());
    addAlertToFeed(`📸 Report by ${name}: ${selectedBinType === 'bio' ? '🌿 Bio' : '♻️ Non-Bio'} overflow at ${location} · +${pts} pts`, 'info', null);
    AppState.alertCount++;
    updateAlertBadge(AppState.alertCount - AppState.resolvedCount);
    showToast(`🎉 Submitted! +${pts} pts${isFirst ? ' (First Reporter Bonus!)' : ''}`, 'success');
    // Reset form
    if (document.getElementById('photoPreview')) document.getElementById('photoPreview').style.display = 'none';
    ['reportName', 'reportDesc', 'reportLocation', 'reportCoords'].forEach(id => { const el = document.getElementById(id); if (el) { if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') el.value = ''; else el.textContent = ''; } });
    updateRewardsUI();
    navigate('rewards');
}

// ══════════════════════════════════════
// REWARDS (Updated)
// ══════════════════════════════════════

// ── Reward Tab Switching ──
function switchRewardTab(tab) {
    document.querySelectorAll('.rwd-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.rwd-panel').forEach(p => p.classList.remove('active'));
    const tabEl = document.getElementById('rtab-' + tab);
    const panel = document.getElementById('rpanel-' + tab);
    if (tabEl) tabEl.classList.add('active');
    if (panel) panel.classList.add('active');
    if (tab === 'leaderboard') { renderLeaderboard(); updateCertificate(); }
    if (tab === 'redeem') { updateRedeemCards(); }
    if (tab === 'community') { renderWardRankings(); }
    if (tab === 'points') { renderHistory(); }
}

// ── Updated Points Values ──
const POINT_VALUES = {
    report: 20,   // Valid overflow report
    firstReporter: 30,   // First reporter bonus
    segregation: 5,   // Correct segregation
    daily: 2,   // Daily participation
};

function updateRewardsUI() {
    const pts = FirebaseSim.getPoints();
    const level = LEVELS.find(l => pts >= l.min && pts <= l.max) || LEVELS[0];
    setText('rewardsTotal', pts);
    setText('rewardsLevel', level.name);
    const next = LEVELS.find(l => l.min > pts);
    if (next) {
        const pct = Math.min(100, ((pts - level.min) / (next.min - level.min)) * 100);
        const pf = document.getElementById('progressFill');
        if (pf) pf.style.width = pct + '%';
        setText('progressFrom', pts + ' pts');
        setText('progressTo', next.min + ' pts');
        setText('progressLabel', '→ ' + next.name + ' at ' + next.min + ' pts');
    } else {
        const pf = document.getElementById('progressFill');
        if (pf) pf.style.width = '100%';
        setText('progressLabel', '🏆 Maximum Level Reached!');
    }
    updateRedeemCards();
    renderHistory();
    renderLeaderboard();
    updateCertificate();
}

// ── Redeem Card Unlock ──
function updateRedeemCards() {
    const pts = FirebaseSim.getPoints();
    [['redeemBus', 80], ['redeemTax', 150], ['redeemCivic', 30], ['redeemParks', 50]].forEach(([id, cost]) => {
        const card = document.getElementById(id);
        if (card) card.classList.toggle('disabled', pts < cost);
    });
}

// ── Top 10 Monthly Leaderboard ──
function renderLeaderboard() {
    const list = document.getElementById('leaderboardList');
    if (!list) return;

    const me = {
        name: document.getElementById('reportName')?.value?.trim() || 'You',
        ward: 'Ward ' + AppState.currentWard,
        pts: FirebaseSim.getPoints(),
        avatar: 'Y'
    };

    // Extended leaderboard — top 10
    const allPlayers = [
        { name: 'Priya S', ward: 'Ward 14', pts: 350, avatar: 'P' },
        { name: 'Selvi M', ward: 'Ward 12', pts: 248, avatar: 'S' },
        { name: 'Murugan K', ward: 'Ward 13', pts: 210, avatar: 'M' },
        { name: 'Lakshmi R', ward: 'Ward 16', pts: 195, avatar: 'L' },
        { name: 'Arjun T', ward: 'Ward 15', pts: 175, avatar: 'A' },
        { name: 'Deepa N', ward: 'Ward 14', pts: 140, avatar: 'D' },
        { name: 'Ravi S', ward: 'Ward 13', pts: 128, avatar: 'R' },
        { name: 'Kavitha P', ward: 'Ward 12', pts: 112, avatar: 'K' },
        { name: 'Senthil K', ward: 'Ward 16', pts: 95, avatar: 'S' },
        { name: 'Meena J', ward: 'Ward 15', pts: 80, avatar: 'M' },
        me,
    ];

    const sorted = allPlayers.sort((a, b) => b.pts - a.pts).slice(0, 10);

    list.innerHTML = sorted.map((l, i) => {
        const rankIcon = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1);
        const rankClass = i === 0 ? 'rank-1' : i === 1 ? 'rank-2' : i === 2 ? 'rank-3' : '';
        const isMe = l.name === me.name || l.name === 'You';
        return `<div class="leader-item" style="${isMe ? 'border-color:var(--green);background:var(--green-dim)' : ''}">
      <div class="leader-rank ${rankClass}">${rankIcon}</div>
      <div class="leader-avatar" style="${i === 0 ? 'background:linear-gradient(135deg,#F59E0B,#EAB308);color:#000' : ''}">
        ${l.avatar}
      </div>
      <div>
        <div class="leader-name">${l.name}${isMe ? ' <span style="color:var(--green);font-size:0.6rem">(You)</span>' : ''}</div>
        <div class="leader-ward">${l.ward}</div>
      </div>
      <div class="leader-pts">${l.pts} pts</div>
    </div>`;
    }).join('');

    // Update month label
    const now = new Date();
    const monthLabel = document.getElementById('lbMonthLabel');
    if (monthLabel) monthLabel.textContent = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) + ' — Monthly Rankings';
}

// ── Digital Certificate ──
function updateCertificate() {
    const pts = FirebaseSim.getPoints();
    const level = LEVELS.find(l => pts >= l.min && pts <= l.max) || LEVELS[0];
    const nameInput = document.getElementById('reportName')?.value?.trim();
    const name = nameInput || 'Citizen';
    const now = new Date();

    setText('certName', name);
    setText('certPts', pts + ' Points Earned');
    setText('certLevel', level.name);
    setText('certDate', now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }));

    const reason = pts >= 500 ? 'For exceptional contribution to waste management in Madurai city'
        : pts >= 200 ? 'For outstanding participation in thooimai thidal campaign'
            : pts >= 100 ? 'For active reporting and correct waste segregation'
                : 'For active participation in keeping Madurai clean';
    setText('certReason', reason);
}

function downloadCertificate() {
    updateCertificate();
    showToast('📥 Certificate download feature available in the full app', 'info');
    // In real app: use html2canvas or jsPDF to render cert-box
    showAlertModal('🏅', 'Certificate Ready!',
        `Your Digital Recognition Certificate has been generated!\n\nIn the production app, this will be downloaded as a high-quality PDF or PNG.\n\nShare it on social media to inspire others! 🌿`);
}

// ── Ward Cleanliness Rankings ──
const wardData = [
    { name: 'Ward 14 – Koodal Nagar', score: 97.3, color: '#12B76A' },
    { name: 'Ward 12 – Anna Nagar', score: 94.1, color: '#12B76A' },
    { name: 'Ward 16 – Meenakshi Nagar', score: 91.8, color: '#0EA5E9' },
    { name: 'Ward 13 – KK Nagar', score: 88.5, color: '#EAB308' },
    { name: 'Ward 15 – Goripalayam', score: 82.4, color: '#F97316' },
];

function renderWardRankings() {
    const el = document.getElementById('wardRankings');
    if (!el) return;
    el.innerHTML = wardData.map((w, i) => `
    <div class="ward-rank-row">
      <div class="ward-rank-num" style="color:${i < 3 ? w.color : 'var(--text-muted)'}">${i + 1}</div>
      <div style="flex:1">
        <div class="ward-rank-name">${w.name}</div>
        <div class="ward-rank-bar-wrap" style="margin-top:4px">
          <div class="ward-rank-bar" style="width:${w.score}%;background:linear-gradient(90deg,${w.color},${w.color}88)"></div>
        </div>
      </div>
      <div class="ward-rank-score">${w.score}%</div>
    </div>`).join('');
}



function redeemReward(type, label, cost) {
    if (FirebaseSim.getPoints() < cost) { showToast(`❌ Need ${cost} pts to redeem`, 'error'); return; }
    if (!confirm(`Redeem "${label}" for ${cost} points?`)) return;
    FirebaseSim.spendPoints(cost);
    AppState.pointsHistory.unshift({ type: 'spend', reason: '🎁 Redeemed: ' + label, pts: cost, time: new Date().toLocaleTimeString('en-IN') });
    setText('statMyPoints', FirebaseSim.getPoints());
    showToast(`🎁 Redeemed: ${label} (−${cost} pts)! Check your MCC app.`, 'success');
    updateRewardsUI();
}

function renderHistory() {
    const list = document.getElementById('historyList');
    if (!list) return;
    if (!AppState.pointsHistory.length) {
        list.innerHTML = '<div style="text-align:center;color:var(--text-muted);font-size:0.8rem;padding:20px;">Submit reports to earn points! 🌿</div>';
        return;
    }
    list.innerHTML = AppState.pointsHistory.slice(0, 10).map(h => `
    <div class="history-item">
      <div class="history-icon-wrap ${h.type}">${h.type === 'earn' ? '⬆️' : '⬇️'}</div>
      <div class="history-text"><div class="history-reason">${h.reason}</div><div class="history-time">${h.time}</div></div>
      <div class="history-pts ${h.type}">${h.type === 'earn' ? '+' : '−'}${h.pts}</div>
    </div>`).join('');
}

function renderLeaderboard() {
    const list = document.getElementById('leaderboardList');
    if (!list) return;
    const me = { name: 'You', ward: 'Ward ' + AppState.currentWard, pts: FirebaseSim.getPoints(), avatar: 'Y' };
    const all = [...AppState.leaderboard, me].sort((a, b) => b.pts - a.pts).slice(0, 8);
    list.innerHTML = all.map((l, i) => `
    <div class="leader-item" style="${l.name === 'You' ? 'border-color:var(--green);background:var(--green-dim)' : ''}">
      <div class="leader-rank ${['rank-1', 'rank-2', 'rank-3'][i] || ''}">${i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</div>
      <div class="leader-avatar">${l.avatar}</div>
      <div><div class="leader-name">${l.name}${l.name === 'You' ? ' (Me)' : ''}</div><div class="leader-ward">${l.ward}</div></div>
      <div class="leader-pts">${l.pts} pts</div>
    </div>`).join('');
}

// ══════════════════════════════════════
// ALERTS PAGE
// ══════════════════════════════════════
function addAlertToFeed(msg, type, alertId) {
    const feed = document.getElementById('alertFeed');
    if (!feed) return;
    const placeholder = feed.querySelector('[data-placeholder]');
    if (placeholder) placeholder.remove();
    const dotClass = { danger: 'danger', warning: 'warning', info: 'info', success: 'success' }[type] || 'info';
    const time = new Date().toLocaleTimeString('en-IN');
    const entry = document.createElement('div');
    entry.className = 'alert-entry new';
    entry.innerHTML = `
    <div class="alert-dot ${dotClass}"></div>
    <div class="alert-msg">${msg}<div class="alert-msg-time">${time}</div></div>
    ${alertId ? `<button class="alert-resolve-btn" onclick="resolveAlertFeed(this,'${alertId}')">Resolve</button>` : ''}`;
    feed.insertBefore(entry, feed.firstChild);
    while (feed.children.length > 20) feed.removeChild(feed.lastChild);
    setTimeout(() => entry.classList.remove('new'), 3000);
}

function resolveAlertFeed(btn, alertId) {
    FirebaseSim.resolveAlert(alertId);
    AppState.resolvedCount++;
    setText('aStatResolved', AppState.resolvedCount);
    updateAlertBadge(Math.max(0, AppState.alertCount - AppState.resolvedCount));
    btn.parentElement.style.opacity = '0.5';
    btn.textContent = '✓ Done'; btn.style.pointerEvents = 'none';
    showToast('✅ Alert resolved', 'success');
    renderBinStatusGrid();
}

function clearFeed() {
    const feed = document.getElementById('alertFeed');
    if (feed) feed.innerHTML = '<div data-placeholder style="text-align:center;color:var(--text-muted);font-size:0.8rem;padding:20px;">Feed cleared 🟢</div>';
}

function renderAlertsPage() {
    renderBinStatusGrid();
    setText('aStatCritical', AppState.alertCount);
    setText('aStatWarning', AppState.warningCount);
    setText('aStatResolved', AppState.resolvedCount);
    renderCleaningRequestsPanel();
}

function renderBinStatusGrid() {
    const grid = document.getElementById('binStatusGrid');
    if (!grid) return;
    const wardBins = FirebaseSim.getAllWardBins()['ward' + AppState.currentWard] || FirebaseSim.getAllWardBins().ward12;
    const statusColor = { available: '#12B76A', warning: '#F97316', almost_full: '#EAB308', pending_collection: '#EF4444', collecting: '#8B5CF6' };
    const statusLabel = { available: '🟢 Available', warning: '🟠 Warning (>60%)', almost_full: '🟡 Almost Full (>80%)', pending_collection: '🔴 Pending Collection (>95%)', collecting: '🟣 Collecting' };
    grid.innerHTML = ['bio', 'nonbio'].map(type => {
        const bin = wardBins[type];
        const color = statusColor[bin.status] || '#12B76A';
        const label = type === 'bio' ? '🌿 Biodegradable Bin (B-12-01)' : '♻️ Non-Bio Bin (N-12-01)';
        const badge = bin.status === 'pending_collection'
            ? `<span style="font-size:0.58rem;background:rgba(239,68,68,0.15);color:#EF4444;border:1px solid rgba(239,68,68,0.3);border-radius:5px;padding:1px 5px;margin-left:4px">AUTO REQUEST</span>` : '';
        return `<div class="bin-status-row">
      <div class="bin-status-color" style="background:${color}"></div>
      <div class="bin-status-info">
        <div class="bin-status-name">${label}${badge}</div>
        <div class="bin-status-sub">${statusLabel[bin.status] || bin.status} · Ward ${AppState.currentWard}</div>
      </div>
      <div class="bin-status-fill" style="color:${color}">${bin.fill_percent?.toFixed(0)}%</div>
    </div>`;
    }).join('');
}

// ══════════════════════════════════════
// IOT PAGE
// ══════════════════════════════════════
let packetCount = 0;

function emitPacket(reading) {
    const stream = document.getElementById('packetStream');
    if (!stream || !AppState.iotRunning) return;
    const t = new Date().toTimeString().substring(0, 8);
    const all = [
        { src: 'BIO  ', path: '/bins/madurai/ward12/bio/fill_percent', val: reading.bio.fill_percent.toFixed(1) + '%' },
        { src: 'BIO  ', path: '/bins/madurai/ward12/bio/moisture_pct', val: reading.bio.moisture_pct.toFixed(1) + '%' },
        { src: 'BIO  ', path: '/bins/madurai/ward12/bio/status', val: reading.bio.status },
        { src: 'NBIO ', path: '/bins/madurai/ward12/nonbio/fill_percent', val: reading.nonbio.fill_percent.toFixed(1) + '%' },
        { src: 'NBIO ', path: '/bins/madurai/ward12/nonbio/metal_detected', val: String(reading.nonbio.metal_detected) },
        { src: 'NBIO ', path: '/bins/madurai/ward12/nonbio/ir_detected', val: String(reading.nonbio.ir_detected) },
    ];
    const p = all[packetCount++ % all.length];
    const el = document.createElement('div');
    el.className = 'packet';
    el.innerHTML = `<span class="packet-time">${t}</span><span class="packet-source">${p.src}</span><span class="packet-path">${p.path}</span><span class="packet-val">${p.val}</span>`;
    stream.insertBefore(el, stream.firstChild);
    while (stream.children.length > 12) stream.removeChild(stream.lastChild);
}

function updateFirebaseJson() { if (AppState.currentPage === 'iot') renderFirebaseJson(); }
function renderFirebaseJson() {
    const el = document.getElementById('firebaseJsonView');
    if (el) el.innerHTML = FirebaseSim.renderFirebaseView();
}

function toggleStream() {
    AppState.iotRunning = !AppState.iotRunning;
    const btn = document.getElementById('streamToggle');
    if (btn) btn.textContent = AppState.iotRunning ? '⏸ Pause' : '▶ Resume';
    showToast(AppState.iotRunning ? '📡 IoT stream resumed' : '⏸ IoT stream paused', 'info');
}

function overrideSensor(key, value) {
    IoTEngine.override(key, value);
    const map = { bioMoisture: ['slBioMoistureVal', v => v + '%'], bioFill: ['slBioFillVal', v => v + '%'], nonbioFill: ['slNonbioFillVal', v => v + '%'] };
    if (map[key]) { const [id, fmt] = map[key]; setText(id, fmt(parseFloat(value).toFixed(0))); }
}

// ══════════════════════════════════════
// ESP32 CODE
// ══════════════════════════════════════
function renderESP32Code() {
    const el = document.getElementById('esp32Code');
    if (!el) return;
    el.innerHTML = `<span class="c-comment">// CleanMadurai ESP32 Smart Bin Firmware
// Sensors: DHT11 (moisture), HC-SR04 (ultrasonic), Metal, IR
// Overflow: 80%=Almost Full | 95%=Pending Collection (auto request)</span>

<span class="c-keyword">#include</span> <span class="c-string">&lt;WiFi.h&gt;</span>
<span class="c-keyword">#include</span> <span class="c-string">&lt;FirebaseESP32.h&gt;</span>
<span class="c-keyword">#include</span> <span class="c-string">&lt;DHT.h&gt;</span>

<span class="c-keyword">#define</span> <span class="c-var">TRIG_PIN      </span><span class="c-number">5</span>
<span class="c-keyword">#define</span> <span class="c-var">ECHO_PIN      </span><span class="c-number">18</span>
<span class="c-keyword">#define</span> <span class="c-var">DHT_PIN       </span><span class="c-number">4</span>
<span class="c-keyword">#define</span> <span class="c-var">METAL_PIN     </span><span class="c-number">34</span>
<span class="c-keyword">#define</span> <span class="c-var">IR_PIN        </span><span class="c-number">35</span>
<span class="c-keyword">#define</span> <span class="c-var">BUZZER_PIN    </span><span class="c-number">2</span>

<span class="c-keyword">#define</span> <span class="c-var">MOISTURE_THR  </span><span class="c-number">60.0</span>   <span class="c-comment">// % → Biodegradable</span>
<span class="c-keyword">#define</span> <span class="c-var">BIN_HEIGHT_CM </span><span class="c-number">30</span>
<span class="c-keyword">#define</span> <span class="c-var">ALMOST_FULL   </span><span class="c-number">80</span>     <span class="c-comment">// % → Yellow Alert</span>
<span class="c-keyword">#define</span> <span class="c-var">PENDING_COL   </span><span class="c-number">95</span>     <span class="c-comment">// % → Auto Cleaning Request</span>

<span class="c-type">DHT</span> <span class="c-var">dht</span>(<span class="c-var">DHT_PIN</span>, <span class="c-var">DHT11</span>);
<span class="c-type">FirebaseData</span> <span class="c-var">fbData</span>;

<span class="c-type">void</span> <span class="c-func">loop</span>() {
  <span class="c-type">float</span> <span class="c-var">dist</span>    = <span class="c-func">readUltrasonic</span>();
  <span class="c-type">float</span> <span class="c-var">fill</span>    = ((<span class="c-var">BIN_HEIGHT_CM</span> - <span class="c-var">dist</span>) / <span class="c-var">BIN_HEIGHT_CM</span>) * <span class="c-number">100.0</span>;
  <span class="c-type">float</span> <span class="c-var">moisture</span>= <span class="c-var">dht</span>.<span class="c-func">readHumidity</span>();
  <span class="c-type">bool</span>  <span class="c-var">metal</span>   = <span class="c-func">analogRead</span>(<span class="c-var">METAL_PIN</span>) > <span class="c-number">2000</span>;
  <span class="c-type">bool</span>  <span class="c-var">ir</span>      = <span class="c-func">digitalRead</span>(<span class="c-var">IR_PIN</span>) == <span class="c-var">LOW</span>;

  <span class="c-comment">// ── Waste Detection Logic ──
  // moisture &gt; threshold → Biodegradable
  // metal OR ir → Non-Biodegradable
  // mismatch → Wrong bin → Buzzer</span>
  <span class="c-type">bool</span> <span class="c-var">isBio</span>     = (<span class="c-var">moisture</span> > <span class="c-var">MOISTURE_THR</span>);
  <span class="c-type">bool</span> <span class="c-var">wrongBin</span>  = !<span class="c-var">isBio</span>; <span class="c-comment">// In bio bin context</span>
  <span class="c-keyword">if</span> (<span class="c-var">wrongBin</span>) { <span class="c-func">buzz</span>(<span class="c-var">BUZZER_PIN</span>, <span class="c-number">2000</span>); }

  <span class="c-comment">// ── Two-Tier Overflow ──</span>
  <span class="c-type">String</span> <span class="c-var">status</span> = <span class="c-string">"available"</span>;
  <span class="c-keyword">if</span>      (<span class="c-var">fill</span> >= <span class="c-var">PENDING_COL</span>) <span class="c-var">status</span> = <span class="c-string">"pending_collection"</span>;
  <span class="c-keyword">else if</span> (<span class="c-var">fill</span> >= <span class="c-var">ALMOST_FULL</span>)  <span class="c-var">status</span> = <span class="c-string">"almost_full"</span>;
  <span class="c-keyword">else if</span> (<span class="c-var">fill</span> >= <span class="c-number">60</span>)            <span class="c-var">status</span> = <span class="c-string">"warning"</span>;

  <span class="c-comment">// ── Push to Firebase RTDB ──</span>
  Firebase.<span class="c-func">setFloat</span> (<span class="c-var">fbData</span>, <span class="c-string">BIN_PATH "/fill_percent"</span>,   <span class="c-var">fill</span>);
  Firebase.<span class="c-func">setFloat</span> (<span class="c-var">fbData</span>, <span class="c-string">BIN_PATH "/moisture_pct"</span>,   <span class="c-var">moisture</span>);
  Firebase.<span class="c-func">setFloat</span> (<span class="c-var">fbData</span>, <span class="c-string">BIN_PATH "/ultrasonic_cm"</span>,  <span class="c-var">dist</span>);
  Firebase.<span class="c-func">setBool</span>  (<span class="c-var">fbData</span>, <span class="c-string">BIN_PATH "/wrong_waste"</span>,    <span class="c-var">wrongBin</span>);
  Firebase.<span class="c-func">setString</span>(<span class="c-var">fbData</span>, <span class="c-string">BIN_PATH "/status"</span>,         <span class="c-var">status</span>);

  <span class="c-func">delay</span>(<span class="c-number">3000</span>);
}`;
}

// ══════════════════════════════════════
// AUDIO
// ══════════════════════════════════════
function getAudioCtx() {
    if (!AppState.audioCtx) {
        try { AppState.audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { }
    }
    return AppState.audioCtx;
}

function playBuzzer() {
    const ctx = getAudioCtx(); if (!ctx) return;
    const freqs = [880, 660, 880, 660, 880];
    let t = ctx.currentTime;
    freqs.forEach(freq => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square'; osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.3, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(t); osc.stop(t + 0.2);
        t += 0.22;
    });
}

function stopBuzzer() { }

function playAlertBeep() {
    const ctx = getAudioCtx(); if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine'; osc.frequency.value = 523;
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + 0.4);
}

// ══════════════════════════════════════
// TOAST
// ══════════════════════════════════════
function showToast(msg, type) {
    const icons = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'toast ' + (type || 'info');
    toast.innerHTML = `<span>${icons[type] || 'ℹ️'}</span><span>${msg}</span>`;
    container.appendChild(toast);
    setTimeout(() => { if (toast.parentNode) toast.parentNode.removeChild(toast); }, 3100);
}

// ══════════════════════════════════════
// CITIZEN HUB
// ══════════════════════════════════════

// ── State ──
const CitizenHub = {
    complaints: [],   // [{id, binType, location, lat, lng, username, dateTime, status, ward, photo}]
    photoAttached: false,
    reportDateTime: null,
};

// ── Tab Switching ──
function switchCitizenTab(tab) {
    document.querySelectorAll('.ctab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.ctab-panel').forEach(p => p.classList.remove('active'));
    const tabEl = document.getElementById('ctab-' + tab);
    const panel = document.getElementById('cpanel-' + tab);
    if (tabEl) tabEl.classList.add('active');
    if (panel) panel.classList.add('active');
    if (tab === 'track') renderComplaintList();
    if (tab === 'monitor') updateCitizenMonitor();
}

// ── Live Bin Monitoring — Gauge Update ──
function updateCitizenMonitor() {
    const state = IoTEngine.getState();
    if (!state) return;
    updateCitizenGauge('bio', state.bio.fill_percent, state.bio);
    updateCitizenGauge('nonbio', state.nonbio.fill_percent, state.nonbio);
    const wardEl = document.getElementById('cMonitorWard');
    if (wardEl) wardEl.textContent = AppState.currentWard;
}

function updateCitizenGauge(which, pct, data) {
    const circumference = 2 * Math.PI * 52; // r=52 → ~326.7
    const filled = (pct / 100) * circumference;
    const gaugeEl = document.getElementById(which === 'bio' ? 'cBioGaugeFill' : 'cNonbioGaugeFill');
    if (gaugeEl) {
        gaugeEl.setAttribute('stroke-dasharray', `${filled.toFixed(1)} ${circumference.toFixed(1)}`);
        // Color by fill level
        const color = pct >= 80 ? '#EF4444' : pct >= 60 ? '#EAB308' : (which === 'bio' ? '#12B76A' : '#0EA5E9');
        gaugeEl.style.stroke = color;
    }

    // Pct text
    const pctEl = document.getElementById(which === 'bio' ? 'cBioFillPct' : 'cNonbioFillPct');
    if (pctEl) {
        pctEl.textContent = Math.round(pct) + '%';
        pctEl.style.color = pct >= 80 ? 'var(--red)' : pct >= 60 ? 'var(--yellow)' : '';
    }

    // Status badge
    const badgeEl = document.getElementById(which === 'bio' ? 'cBioStatusBadge' : 'cNonbioStatusBadge');
    const cardEl = document.getElementById(which === 'bio' ? 'cBioBinCard' : 'cNonbioBinCard');
    if (badgeEl) {
        if (pct >= 80) {
            badgeEl.textContent = '🔴 Alert';
            badgeEl.className = 'cbin-status-badge red';
            if (cardEl) { cardEl.classList.remove('status-yellow'); cardEl.classList.add('status-red'); }
        } else if (pct >= 60) {
            badgeEl.textContent = '🟡 Warning';
            badgeEl.className = 'cbin-status-badge yellow';
            if (cardEl) { cardEl.classList.add('status-yellow'); cardEl.classList.remove('status-red'); }
        } else {
            badgeEl.textContent = '🟢 OK';
            badgeEl.className = 'cbin-status-badge green';
            if (cardEl) { cardEl.classList.remove('status-yellow', 'status-red'); }
        }
    }

    // Strip
    const stripIds = which === 'bio'
        ? ['cBioStripGreen', 'cBioStripYellow', 'cBioStripRed']
        : ['cNonbioStripGreen', 'cNonbioStripYellow', 'cNonbioStripRed'];
    const activeIdx = pct >= 80 ? 2 : pct >= 60 ? 1 : 0;
    stripIds.forEach((id, i) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('active', i === activeIdx);
    });

    // Detail values
    if (which === 'bio') {
        const vColor = pct >= 80 ? 'red' : pct >= 60 ? 'orange' : 'green';
        setDetailVal('cBioMoisture', data.moisture_pct?.toFixed(1) + '%', vColor);
        setDetailVal('cBioDistance', data.ultrasonic_cm + ' cm', vColor);
        setDetailVal('cBioDetection', data.detection, vColor);
        setDetailVal('cBioUpdated', new Date().toLocaleTimeString('en-IN'));
    } else {
        const vColor = pct >= 80 ? 'red' : pct >= 60 ? 'orange' : 'blue';
        setDetailVal('cNonbioMetal', data.metal_detected ? '✓ Detected' : 'None', vColor);
        setDetailVal('cNonbioIR', data.ir_detected ? '✓ Active' : 'Inactive', vColor);
        setDetailVal('cNonbioDistance', data.ultrasonic_cm + ' cm', vColor);
        setDetailVal('cNonbioUpdated', new Date().toLocaleTimeString('en-IN'));
    }
}

function setDetailVal(id, val, colorClass) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = val;
    if (colorClass) { el.className = 'cbin-detail-val ' + colorClass; }
}

// Hook into IoT loop to keep citizen monitor live
const _origUpdateDashboard = updateDashboard;
function updateDashboard(reading) {
    _origUpdateDashboard(reading);
    if (AppState.currentPage === 'report') updateCitizenMonitor();
}

// ── Auto Username ──
function updateAutoUsername(val) {
    const disp = document.getElementById('autoUsername');
    const stat = document.getElementById('autoUserStatus');
    if (disp) disp.textContent = val.trim() || 'Not set';
    if (stat) stat.style.color = val.trim() ? 'var(--green)' : 'var(--orange)';
    if (stat) stat.textContent = val.trim() ? '✓' : '⚠';
}

// ── Auto DateTime ticker (Report tab) ──
function updateReportDateTime() {
    const now = new Date();
    const dateStr = now.toLocaleDateString('en-IN') + ' ' + now.toLocaleTimeString('en-IN');
    // Legacy field (keep for backward compat)
    const el = document.getElementById('reportDateTime');
    if (el) el.value = dateStr;
    // Citizen hub auto-capture display
    const auto = document.getElementById('autoDateTime');
    if (auto) auto.textContent = now.toLocaleTimeString('en-IN');
    CitizenHub.reportDateTime = dateStr;
}

// ── Photo preview (Citizen Hub) ──
function previewPhoto(input) {
    if (!input.files || !input.files[0]) return;
    const reader = new FileReader();
    reader.onload = e => {
        const p = document.getElementById('photoPreview');
        if (p) { p.src = e.target.result; p.style.display = 'block'; }
        CitizenHub.photoAttached = true;
        // update summary
        const sumPhoto = document.getElementById('sumPhoto');
        if (sumPhoto) sumPhoto.textContent = '✓ Attached';
        showReportSummary();
    };
    reader.readAsDataURL(input.files[0]);
    const zone = document.getElementById('photoUploadZone');
    if (zone) zone.style.borderColor = 'var(--green)';
    showToast('📷 Photo attached', 'success');
}

// ── GPS Detection (enhanced) ──
function detectLocation() {
    const btn = document.getElementById('gpsBtn');
    const coordsEl = document.getElementById('reportCoords');
    if (btn) { btn.textContent = '⏳ Detecting...'; btn.disabled = true; }
    if (coordsEl) coordsEl.innerHTML = '<span style="color:var(--blue);font-size:0.68rem">📡 Fetching GPS signal...</span>';
    showToast('📍 Detecting GPS...', 'info');

    const finish = (lat, lng, label) => {
        reportLat = lat; reportLng = lng;
        setText2('reportLocation', label);
        if (coordsEl) coordsEl.innerHTML =
            `<span style="color:var(--green);font-size:0.68rem">✅ GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}</span>`;
        if (btn) { btn.textContent = '✓ GPS'; btn.disabled = false; btn.style.color = 'var(--green)'; }
        const sumGPS = document.getElementById('sumGPS');
        if (sumGPS) sumGPS.textContent = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
        showReportSummary();
        showToast('📍 GPS location captured!', 'success');
    };

    const fallback = () => {
        const lat = 9.9252 + (Math.random() - 0.5) * 0.01;
        const lng = 78.1198 + (Math.random() - 0.5) * 0.01;
        finish(lat, lng, 'Anna Nagar, Madurai (approx)');
        showToast('📍 Using approximate location', 'info');
    };

    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            pos => finish(pos.coords.latitude, pos.coords.longitude, 'Madurai, Tamil Nadu (GPS)'),
            fallback, { timeout: 5000 }
        );
    } else { fallback(); }
}

// ── Report Summary Preview ──
function showReportSummary() {
    const box = document.getElementById('reportSummaryBox');
    if (!box) return;
    const name = document.getElementById('reportName')?.value?.trim();
    if (!name) return;
    box.style.display = 'block';
    const n = document.getElementById('sumName'); if (n) n.textContent = name || '—';
    const t = document.getElementById('sumTime'); if (t) t.textContent = CitizenHub.reportDateTime || '—';
}

// ── Submit Report (Citizen Hub enhanced) ──
function submitReport() {
    const name = document.getElementById('reportName')?.value?.trim();
    const location = document.getElementById('reportLocation')?.value?.trim();
    const desc = document.getElementById('reportDesc')?.value?.trim();
    const ward = document.getElementById('reportWard')?.value;

    if (!name) { showToast('👤 Please enter your name', 'error'); return; }
    if (!location) { showToast('📍 Please detect or enter a location', 'error'); return; }

    const isFirst = !AppState.reportHistory.some(r => r.ward === ward && r.binType === selectedBinType);
    const pts = isFirst ? 50 : 25;
    const reportId = FirebaseSim.addReport({
        username: name, latitude: reportLat, longitude: reportLng,
        location_label: location, bin_type: selectedBinType,
        description: desc, is_first_reporter: isFirst, status: 'submitted', ward
    });

    FirebaseSim.awardPoints(pts);

    // Build complaint object
    const complaint = {
        id: reportId,
        binType: selectedBinType,
        location,
        lat: reportLat,
        lng: reportLng,
        username: name,
        dateTime: CitizenHub.reportDateTime,
        status: 'submitted',
        ward,
        desc: desc || '',
        photo: CitizenHub.photoAttached,
        createdAt: new Date().toISOString(),
    };
    CitizenHub.complaints.unshift(complaint);

    AppState.reportHistory.push({ ward, binType: selectedBinType, name, id: reportId, time: new Date().toLocaleTimeString() });
    AppState.pointsHistory.unshift({
        type: 'earn',
        reason: isFirst
            ? `🥇 First Reporter – ${selectedBinType === 'bio' ? '🌿' : '♻️'} bin overflow`
            : `📸 Report – ${selectedBinType === 'bio' ? '🌿' : '♻️'} bin`,
        pts, time: new Date().toLocaleTimeString('en-IN')
    });

    setText('statReports', AppState.reportHistory.length);
    setText('statMyPoints', FirebaseSim.getPoints());
    addAlertToFeed(`📸 Report by ${name}: ${selectedBinType === 'bio' ? '🌿 Bio' : '♻️ Non-Bio'} overflow at ${location} · +${pts} pts`, 'info', null);
    AppState.alertCount++;
    updateAlertBadge(AppState.alertCount - AppState.resolvedCount);
    showToast(`🎉 Submitted! +${pts} pts${isFirst ? ' (First Reporter Bonus!)' : ''}`, 'success');

    // Update complaint badge
    updateCtabTrackBadge();

    // Simulate auto-progression after submission
    simulateComplaintProgression(complaint);

    // Reset form
    if (document.getElementById('photoPreview')) {
        document.getElementById('photoPreview').style.display = 'none';
    }
    ['reportName', 'reportDesc', 'reportLocation'].forEach(id => {
        const el = document.getElementById(id);
        if (el) { if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') el.value = ''; }
    });
    const coords = document.getElementById('reportCoords');
    if (coords) coords.innerHTML = '<span style="color:var(--text-muted);font-size:0.68rem">📡 GPS coordinates will appear here after detection</span>';
    const btn = document.getElementById('gpsBtn');
    if (btn) { btn.textContent = '📍 GPS'; btn.disabled = false; btn.style.color = ''; }
    const sumBox = document.getElementById('reportSummaryBox');
    if (sumBox) sumBox.style.display = 'none';
    const auUser = document.getElementById('autoUsername');
    if (auUser) auUser.textContent = 'Not set';
    CitizenHub.photoAttached = false;

    updateRewardsUI();
    // Switch to Track tab
    switchCitizenTab('track');
    renderComplaintList();
}

// ── Complaint status progression sim ──
function simulateComplaintProgression(complaint) {
    const steps = [
        { status: 'assigned', delay: 4000, toast: `📋 Complaint ${complaint.id} assigned to sanitation team` },
        { status: 'in_progress', delay: 12000, toast: `🚛 Worker en route for ${complaint.id}` },
        { status: 'resolved', delay: 25000, toast: `✅ Complaint ${complaint.id} resolved!` },
    ];
    steps.forEach(({ status, delay, toast }) => {
        setTimeout(() => {
            const c = CitizenHub.complaints.find(x => x.id === complaint.id);
            if (c) {
                c.status = status;
                updateComplaintStats();
                if (AppState.currentPage === 'report') renderComplaintList();
                showToast(toast, status === 'resolved' ? 'success' : 'info');
                addAlertToFeed(toast, status === 'resolved' ? 'success' : 'info', null);
            }
        }, delay);
    });
}

// ── Render Complaint List ──
function renderComplaintList() {
    const list = document.getElementById('complaintList');
    if (!list) return;

    updateComplaintStats();

    if (!CitizenHub.complaints.length) {
        list.innerHTML = `<div class="empty-complaints">
      <div style="font-size:2.5rem;margin-bottom:8px">📋</div>
      <div style="font-size:0.85rem;color:var(--text-secondary);font-weight:600">No complaints yet</div>
      <div style="font-size:0.72rem;color:var(--text-muted);margin-top:4px">Submit a report to start tracking</div>
      <button onclick="switchCitizenTab('report')"
        style="margin-top:12px;background:var(--green-dim);color:var(--green);border:1px solid rgba(18,183,106,0.3);border-radius:8px;padding:8px 18px;font-size:0.75rem;font-weight:700;cursor:pointer">
        📸 Report Now
      </button>
    </div>`;
        return;
    }

    list.innerHTML = CitizenHub.complaints.map(c => {
        const statusLabels = {
            submitted: '📤 Submitted',
            assigned: '📋 Assigned',
            in_progress: '🚛 In Progress',
            resolved: '✅ Resolved',
        };
        const miniDone = {
            submitted: ['done-s', '', '', ''], assigned: ['done-s', 'done-a', '', ''],
            in_progress: ['done-s', 'done-a', 'done-p', ''], resolved: ['done-s', 'done-a', 'done-p', 'done-r']
        };
        const steps = miniDone[c.status] || ['done-s', '', '', ''];
        return `<div class="complaint-card">
      <div class="complaint-top">
        <div class="complaint-id">🆔 ${c.id} · ${c.binType === 'bio' ? '🌿 Bio' : '♻️ Non-Bio'}</div>
        <div class="complaint-status ${c.status}">${statusLabels[c.status] || c.status}</div>
      </div>
      <div class="complaint-info">
        <span>👤 ${c.username}</span>
        <span>📍 ${c.location}</span>
        <span>🏘️ ${c.ward}</span>
        <span>🕐 ${c.dateTime || '—'}</span>
        ${c.photo ? '<span style="color:var(--green)">📷 Photo ✓</span>' : ''}
      </div>
      ${c.desc ? `<div style="font-size:0.68rem;color:var(--text-muted);margin-top:6px;padding:5px 8px;background:rgba(255,255,255,0.03);border-radius:6px;">${c.desc}</div>` : ''}
      <div class="complaint-mini-pipeline">
        ${steps.map(cls => `<div class="mini-step ${cls}"></div>`).join('')}
      </div>
    </div>`;
    }).join('');
}

function updateComplaintStats() {
    const counts = { submitted: 0, assigned: 0, in_progress: 0, resolved: 0 };
    CitizenHub.complaints.forEach(c => { if (counts[c.status] !== undefined) counts[c.status]++; });
    setText('tStatSubmitted', counts.submitted);
    setText('tStatAssigned', counts.assigned);
    setText('tStatInProgress', counts.in_progress);
    setText('tStatResolved', counts.resolved);
    updateCtabTrackBadge();

    // Update global pipeline based on latest complaint
    const latest = CitizenHub.complaints[0];
    if (latest) updateGlobalPipeline(latest.status);
}

function updateGlobalPipeline(status) {
    const order = ['submitted', 'assigned', 'in_progress', 'resolved'];
    const stepIds = ['pipe-submitted', 'pipe-assigned', 'pipe-inprogress', 'pipe-resolved'];
    const lineIds = ['pipeLine1', 'pipeLine2', 'pipeLine3'];
    const curIdx = order.indexOf(status);
    stepIds.forEach((id, i) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.remove('done', 'active-step');
        if (i < curIdx) el.classList.add('done');
        else if (i === curIdx) el.classList.add('active-step');
    });
    lineIds.forEach((id, i) => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('filled', i < curIdx);
    });
}

function updateCtabTrackBadge() {
    const badge = document.getElementById('ctabTrackBadge');
    if (!badge) return;
    const active = CitizenHub.complaints.filter(c => c.status !== 'resolved').length;
    badge.style.display = active > 0 ? 'flex' : 'none';
    badge.textContent = active;
}


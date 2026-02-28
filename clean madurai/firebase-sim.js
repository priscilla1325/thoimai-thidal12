/**
 * CLEAN MADURAI – Firebase Realtime DB Simulation
 * Mirrors the exact data structure an ESP32 would write to Firebase RTDB
 * Path: /bins/madurai/ward{N}/{bio|nonbio}/
 * Roles: citizen | sanitation_worker | admin
 */

window.FirebaseSim = (function () {

    // ── Role Registry ──
    const ROLES = {
        citizen: { label: '👤 Citizen', color: '#12B76A', icon: '👤' },
        sanitation_worker: { label: '🧹 Sanitation Worker', color: '#0EA5E9', icon: '🧹' },
        admin: { label: '🏛️ Admin/Municipality', color: '#8B5CF6', icon: '🏛️' },
    };

    let activeRole = 'citizen';

    // Sanitation workers assigned per ward
    const workers = {
        ward12: { id: 'W001', name: 'Murugan R.', phone: '+91 98421 11111', area: 'Anna Nagar' },
        ward13: { id: 'W002', name: 'Selvam K.', phone: '+91 98421 22222', area: 'KK Nagar' },
        ward14: { id: 'W003', name: 'Lakshmi D.', phone: '+91 98421 33333', area: 'Koodal Nagar' },
        ward15: { id: 'W004', name: 'Rajan P.', phone: '+91 98421 44444', area: 'Goripalayam' },
        ward16: { id: 'W005', name: 'Priya S.', phone: '+91 98421 55555', area: 'Meenakshi Nagar' },
    };

    // Complete Firebase DB structure
    let db = {
        bins: {
            madurai: {
                ward12: {
                    bio: { fill_percent: 40, moisture_pct: 65.0, ultrasonic_cm: 18.0, wrong_waste: false, status: 'available', detection: 'Biodegradable ✓', last_updated: '' },
                    nonbio: { fill_percent: 25, metal_detected: false, ir_detected: true, ultrasonic_cm: 22.5, wrong_waste: false, status: 'available', detection: 'Non-Biodegradable ✓', last_updated: '' }
                },
                ward13: {
                    bio: { fill_percent: 72, moisture_pct: 78.2, ultrasonic_cm: 8.4, wrong_waste: false, status: 'almost_full', detection: 'Biodegradable ✓', last_updated: '' },
                    nonbio: { fill_percent: 96, metal_detected: true, ir_detected: true, ultrasonic_cm: 1.2, wrong_waste: false, status: 'pending_collection', detection: 'Non-Biodegradable ✓', last_updated: '' }
                },
                ward14: {
                    bio: { fill_percent: 15, moisture_pct: 55.1, ultrasonic_cm: 25.5, wrong_waste: false, status: 'available', detection: 'Biodegradable ✓', last_updated: '' },
                    nonbio: { fill_percent: 47, metal_detected: false, ir_detected: true, ultrasonic_cm: 15.9, wrong_waste: false, status: 'available', detection: 'Non-Biodegradable ✓', last_updated: '' }
                },
                ward15: {
                    bio: { fill_percent: 63, moisture_pct: 71.3, ultrasonic_cm: 11.1, wrong_waste: false, status: 'warning', detection: 'Biodegradable ✓', last_updated: '' },
                    nonbio: { fill_percent: 31, metal_detected: false, ir_detected: false, ultrasonic_cm: 20.7, wrong_waste: false, status: 'available', detection: 'Scanning...', last_updated: '' }
                },
                ward16: {
                    bio: { fill_percent: 5, moisture_pct: 48.2, ultrasonic_cm: 28.5, wrong_waste: false, status: 'available', detection: 'Biodegradable ✓', last_updated: '' },
                    nonbio: { fill_percent: 95.2, metal_detected: true, ir_detected: true, ultrasonic_cm: 1.4, wrong_waste: false, status: 'pending_collection', detection: 'Non-Biodegradable ✓', last_updated: '' }
                }
            }
        },
        alerts: {},
        reports: [],
        cleaning_requests: {},
        users: {
            citizen001: { name: 'Ravi K.', ward: 'ward12', role: 'citizen', rewards: { points: 0, level: 'Rising Citizen' }, reports_count: 0 },
            worker001: { name: 'Murugan R.', ward: 'ward12', role: 'sanitation_worker', assigned_wards: ['ward12'], active_requests: [] },
            admin001: { name: 'Admin', ward: 'all', role: 'admin', municipality: 'Madurai City Corporation' },
        }
    };

    let alertCounter = 1;
    let reportCounter = 1;
    let cleaningReqCounter = 1;

    function timestamp() {
        return new Date().toISOString().replace('T', ' ').substring(0, 19);
    }

    function shortTime() {
        const now = new Date();
        return now.getHours().toString().padStart(2, '0') + ':' +
            now.getMinutes().toString().padStart(2, '0') + ':' +
            now.getSeconds().toString().padStart(2, '0');
    }

    // Update ward12 with live IoT engine data
    function writeIoTData(bioData, nonbioData) {
        const ts = timestamp();
        const w = db.bins.madurai.ward12;

        w.bio.fill_percent = Math.round(bioData.fill_percent * 10) / 10;
        w.bio.moisture_pct = Math.round(bioData.moisture_pct * 10) / 10;
        w.bio.ultrasonic_cm = bioData.ultrasonic_cm;
        w.bio.wrong_waste = bioData.wrong_waste;
        w.bio.status = bioData.status;
        w.bio.detection = bioData.detection;
        w.bio.last_updated = ts;

        w.nonbio.fill_percent = Math.round(nonbioData.fill_percent * 10) / 10;
        w.nonbio.metal_detected = nonbioData.metal_detected;
        w.nonbio.ir_detected = nonbioData.ir_detected;
        w.nonbio.ultrasonic_cm = nonbioData.ultrasonic_cm;
        w.nonbio.wrong_waste = nonbioData.wrong_waste;
        w.nonbio.status = nonbioData.status;
        w.nonbio.detection = nonbioData.detection;
        w.nonbio.last_updated = ts;

        // Drift other wards slowly
        ['ward13', 'ward14', 'ward15', 'ward16'].forEach(ward => {
            ['bio', 'nonbio'].forEach(type => {
                const bin = db.bins.madurai[ward][type];
                if (bin.status === 'pending_collection') return; // frozen until collected
                bin.fill_percent = Math.min(100, bin.fill_percent + (Math.random() * 0.08));
                bin.fill_percent = Math.round(bin.fill_percent * 10) / 10;
                if (bin.fill_percent >= 95) bin.status = 'pending_collection';
                else if (bin.fill_percent >= 80) bin.status = 'almost_full';
                else if (bin.fill_percent >= 60) bin.status = 'warning';
                else bin.status = 'available';
                bin.last_updated = ts;
            });
        });
    }

    function addAlert(binId, alertType, message) {
        const id = 'ALT-' + String(alertCounter++).padStart(4, '0');
        db.alerts[id] = {
            alert_id: id, bin_id: binId,
            alert_type: alertType, // almost_full | pending_collection | wrong_waste
            message,
            notified_municipal: true,
            resolved_at: null,
            created_at: timestamp()
        };
        return id;
    }

    function resolveAlert(alertId) {
        if (db.alerts[alertId]) db.alerts[alertId].resolved_at = timestamp();
    }

    // Auto-generate cleaning request when bin hits 95%
    function addCleaningRequest(binId, ward, binType, fillPct) {
        const wardKey = 'ward' + ward;
        const worker = workers[wardKey] || workers.ward12;
        const reqId = 'CRQ-' + String(cleaningReqCounter++).padStart(4, '0');
        db.cleaning_requests[reqId] = {
            request_id: reqId,
            bin_id: binId,
            ward: wardKey,
            bin_type: binType,
            fill_percent: fillPct,
            assigned_worker: worker,
            status: 'pending',      // pending → en_route → completed
            generated_at: timestamp(),
            notified_at: timestamp(),
            completed_at: null,
        };
        return { reqId, worker };
    }

    function updateCleaningRequest(reqId, newStatus) {
        if (db.cleaning_requests[reqId]) {
            db.cleaning_requests[reqId].status = newStatus;
            if (newStatus === 'completed') db.cleaning_requests[reqId].completed_at = timestamp();
        }
    }

    function addReport(data) {
        const id = 'RPT-' + String(reportCounter++).padStart(4, '0');
        db.reports.push({ report_id: id, ...data, submitted_at: timestamp() });
        return id;
    }

    function awardPoints(pts) {
        db.users.citizen001.rewards.points += pts;
        db.users.citizen001.reports_count += 1;
        const total = db.users.citizen001.rewards.points;
        if (total >= 500) db.users.citizen001.rewards.level = '🏆 Smart City Champion';
        else if (total >= 200) db.users.citizen001.rewards.level = '🌳 Eco Warrior';
        else if (total >= 100) db.users.citizen001.rewards.level = '💪 Green Hero';
        else db.users.citizen001.rewards.level = '🌱 Rising Citizen';
    }

    function spendPoints(pts) {
        if (db.users.citizen001.rewards.points >= pts) {
            db.users.citizen001.rewards.points -= pts;
            return true;
        }
        return false;
    }

    function getPoints() { return db.users.citizen001.rewards.points; }
    function getUserLevel() { return db.users.citizen001.rewards.level; }
    function getDB() { return db; }
    function getWardBins(ward) { return db.bins.madurai['ward' + ward] || db.bins.madurai.ward12; }
    function getAllWardBins() { return db.bins.madurai; }
    function getAlerts() { return db.alerts; }
    function getShortTime() { return shortTime(); }
    function getCleaningRequests() { return db.cleaning_requests; }
    function getWorker(ward) { return workers['ward' + ward] || workers.ward12; }
    function getRoles() { return ROLES; }
    function getActiveRole() { return activeRole; }
    function setActiveRole(role) { activeRole = role; return ROLES[role]; }

    // Render Firebase JSON as colored HTML
    function renderJSON(obj, indent) {
        indent = indent || 0;
        const pad = '&nbsp;'.repeat(indent * 2);
        let html = '';
        if (typeof obj === 'object' && obj !== null && !Array.isArray(obj)) {
            html += '{\n';
            const keys = Object.keys(obj);
            keys.forEach((k, i) => {
                html += pad + '&nbsp;&nbsp;<span class="json-key">"' + k + '"</span>: ';
                html += renderJSON(obj[k], indent + 1);
                if (i < keys.length - 1) html += ',';
                html += '\n';
            });
            html += pad + '}';
        } else if (Array.isArray(obj)) {
            html += '[...]';
        } else if (typeof obj === 'string') {
            html += '<span class="json-string">"' + obj + '"</span>';
        } else if (typeof obj === 'boolean') {
            html += '<span class="json-bool">' + obj + '</span>';
        } else if (obj === null) {
            html += '<span class="json-bool">null</span>';
        } else {
            html += '<span class="json-number">' + obj + '</span>';
        }
        return html;
    }

    function renderFirebaseView() {
        const w = db.bins.madurai.ward12;
        const view = {
            'bins/madurai/ward12': {
                bio: {
                    fill_percent: w.bio.fill_percent,
                    moisture_pct: w.bio.moisture_pct,
                    ultrasonic_cm: w.bio.ultrasonic_cm,
                    wrong_waste: w.bio.wrong_waste,
                    status: w.bio.status,
                    last_updated: w.bio.last_updated
                },
                nonbio: {
                    fill_percent: w.nonbio.fill_percent,
                    metal_detected: w.nonbio.metal_detected,
                    ir_detected: w.nonbio.ir_detected,
                    ultrasonic_cm: w.nonbio.ultrasonic_cm,
                    wrong_waste: w.nonbio.wrong_waste,
                    status: w.nonbio.status,
                    last_updated: w.nonbio.last_updated
                }
            }
        };
        return '<span class="json-path">madurai-smartwaste-default-rtdb/</span>\n' + renderJSON(view);
    }

    return {
        writeIoTData, addAlert, resolveAlert, addReport,
        awardPoints, spendPoints, getPoints, getUserLevel,
        getDB, getWardBins, getAllWardBins, getAlerts,
        getShortTime, renderFirebaseView,
        addCleaningRequest, updateCleaningRequest, getCleaningRequests,
        getWorker, getRoles, getActiveRole, setActiveRole,
    };
})();

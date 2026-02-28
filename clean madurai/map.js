/**
 * CLEAN MADURAI – Madurai City Map (SVG)
 * Ward bin markers with click popups
 */

window.MapEngine = (function () {

    // Bin positions on SVG (500x360 viewBox)
    const binPositions = [
        // Ward 12 – Anna Nagar (top-left area)
        { id: 'B-12-01', ward: 'ward12', type: 'bio', x: 110, y: 120, label: 'Anna Nagar Bio' },
        { id: 'N-12-01', ward: 'ward12', type: 'nonbio', x: 145, y: 150, label: 'Anna Nagar NonBio' },
        // Ward 13 – KK Nagar (top-right)
        { id: 'B-13-01', ward: 'ward13', type: 'bio', x: 370, y: 110, label: 'KK Nagar Bio' },
        { id: 'N-13-01', ward: 'ward13', type: 'nonbio', x: 400, y: 140, label: 'KK Nagar NonBio' },
        // Ward 14 – Koodal Nagar (bottom-right)
        { id: 'B-14-01', ward: 'ward14', type: 'bio', x: 370, y: 260, label: 'Koodal Nagar Bio' },
        { id: 'N-14-01', ward: 'ward14', type: 'nonbio', x: 400, y: 290, label: 'Koodal Nagar NonBio' },
        // Ward 15 – Goripalayam (bottom-left)
        { id: 'B-15-01', ward: 'ward15', type: 'bio', x: 115, y: 265, label: 'Goripalayam Bio' },
        { id: 'N-15-01', ward: 'ward15', type: 'nonbio', x: 148, y: 290, label: 'Goripalayam NonBio' },
        // Ward 16 – Meenakshi Nagar (bottom-center)
        { id: 'B-16-01', ward: 'ward16', type: 'bio', x: 222, y: 300, label: 'Meenakshi Nagar Bio' },
        { id: 'N-16-01', ward: 'ward16', type: 'nonbio', x: 278, y: 300, label: 'Meenakshi Nagar NonBio' },
    ];

    function getFillColor(pct, status) {
        if (status === 'collecting') return '#8B5CF6';
        if (pct >= 80) return '#EF4444';
        if (pct >= 60) return '#F97316';
        return '#12B76A';
    }

    function renderMarkers() {
        const g = document.getElementById('mapBinMarkers');
        if (!g) return;
        const allWards = FirebaseSim.getAllWardBins();

        let svgMarkup = '';
        binPositions.forEach(pos => {
            const wardData = allWards[pos.ward];
            if (!wardData) return;
            const binData = wardData[pos.type];
            const fill = binData ? binData.fill_percent : 0;
            const status = binData ? binData.status : 'available';
            const color = getFillColor(fill, status);
            const emoji = pos.type === 'bio' ? '🌿' : '♻️';

            // Pulse ring for alerts
            const pulse = (fill >= 80) ?
                `<circle cx="${pos.x}" cy="${pos.y}" r="14" fill="none" stroke="${color}" stroke-width="1.5" opacity="0.4">
          <animate attributeName="r" values="14;20;14" dur="1.5s" repeatCount="indefinite"/>
          <animate attributeName="opacity" values="0.4;0;0.4" dur="1.5s" repeatCount="indefinite"/>
        </circle>` : '';

            svgMarkup += `
        <g class="map-bin-marker" data-id="${pos.id}" data-ward="${pos.ward}" data-type="${pos.type}" style="cursor:pointer"
           onclick="MapEngine.showPopup('${pos.id}','${pos.ward}','${pos.type}',${pos.x},${pos.y})">
          ${pulse}
          <circle cx="${pos.x}" cy="${pos.y}" r="11" fill="${color}" opacity="0.9"/>
          <circle cx="${pos.x}" cy="${pos.y}" r="11" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="1"/>
          <text x="${pos.x}" y="${pos.y + 5}" text-anchor="middle" font-size="10">${emoji}</text>
        </g>`;
        });

        g.innerHTML = svgMarkup;
    }

    function showPopup(binId, ward, type, svgX, svgY) {
        const allWards = FirebaseSim.getAllWardBins();
        const wardData = allWards[ward];
        if (!wardData) return;
        const binData = wardData[type];

        const popup = document.getElementById('mapPopup');
        const mapContainer = document.querySelector('.map-container');
        if (!popup || !mapContainer) return;

        const typeLabel = type === 'bio' ? '🌿 Biodegradable' : '♻️ Non-Biodegradable';
        const fillColor = getFillColor(binData.fill_percent, binData.status);
        const statusLabels = { available: '🟢 Available', warning: '🟡 Warning', alert_sent: '🔴 Alert Sent', collecting: '🟣 Collecting' };

        let sensors = '';
        if (type === 'bio') {
            sensors = `<div class="popup-row"><span>Moisture</span><span>${binData.moisture_pct?.toFixed(1)}%</span></div>
                 <div class="popup-row"><span>Ultrasonic</span><span>${binData.ultrasonic_cm} cm</span></div>`;
        } else {
            sensors = `<div class="popup-row"><span>Metal</span><span>${binData.metal_detected ? '✓ Detected' : 'None'}</span></div>
                 <div class="popup-row"><span>IR Proximity</span><span>${binData.ir_detected ? '✓ Active' : 'Inactive'}</span></div>`;
        }

        popup.innerHTML = `
      <div class="popup-title">${typeLabel} · ${binId}</div>
      <div class="popup-row"><span>Ward</span><span>${ward.replace('ward', 'Ward ')}</span></div>
      <div class="popup-row"><span>Fill</span><span style="color:${fillColor};font-weight:700">${binData.fill_percent?.toFixed(1)}%</span></div>
      ${sensors}
      <div class="popup-row"><span>Status</span><span>${statusLabels[binData.status] || '—'}</span></div>
      <div class="popup-row"><span>Updated</span><span style="font-size:0.62rem">${binData.last_updated?.substring(11, 19) || '—'}</span></div>
    `;
        popup.style.display = 'block';

        // Position popup near the SVG viewBox coordinate
        const svg = document.getElementById('maduraiMap');
        const rect = svg.getBoundingClientRect();
        const scaleX = rect.width / 500;
        const scaleY = rect.height / 360;
        const containerRect = mapContainer.getBoundingClientRect();

        let left = rect.left - containerRect.left + svgX * scaleX + 14;
        let top = rect.top - containerRect.top + svgY * scaleY - 60;
        if (left + 200 > containerRect.width) left -= 210;
        if (top < 0) top = 4;

        popup.style.left = left + 'px';
        popup.style.top = top + 'px';
        popup.style.position = 'absolute';

        // Hide after 4s or on next click
        clearTimeout(window._popupTimeout);
        window._popupTimeout = setTimeout(() => { popup.style.display = 'none'; }, 4000);
    }

    function renderAllBinsList() {
        const list = document.getElementById('allBinsList');
        if (!list) return;
        const allWards = FirebaseSim.getAllWardBins();
        const wardNames = { ward12: 'Ward 12 – Anna Nagar', ward13: 'Ward 13 – KK Nagar', ward14: 'Ward 14 – Koodal Nagar', ward15: 'Ward 15 – Goripalayam', ward16: 'Ward 16 – Meenakshi Nagar' };
        const statusDots = { available: '#12B76A', warning: '#F97316', alert_sent: '#EF4444', collecting: '#8B5CF6' };

        let html = '';
        Object.keys(allWards).forEach(ward => {
            ['bio', 'nonbio'].forEach(type => {
                const bin = allWards[ward][type];
                const color = statusDots[bin.status] || '#12B76A';
                const typeLabel = type === 'bio' ? '🌿 Biodegradable' : '♻️ Non-Biodegradable';
                html += `
          <div class="bin-status-row">
            <div class="bin-status-color" style="background:${color}"></div>
            <div class="bin-status-info">
              <div class="bin-status-name">${typeLabel}</div>
              <div class="bin-status-sub">${wardNames[ward]}</div>
            </div>
            <div class="bin-status-fill" style="color:${getFillColor(bin.fill_percent, bin.status)}">${bin.fill_percent?.toFixed(0)}%</div>
          </div>`;
            });
        });
        list.innerHTML = html;
    }

    return { renderMarkers, showPopup, renderAllBinsList };
})();

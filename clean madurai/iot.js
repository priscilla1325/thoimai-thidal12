/**
 * CLEAN MADURAI – IoT Sensor Engine
 * Simulates ESP32 sensor readings for Bio & Non-Bio smart bins
 * Hardware: Moisture (DHT11), Ultrasonic (HC-SR04), Metal Sensor, IR Sensor
 */

window.IoTEngine = (function () {
  // Sensor thresholds (matches ESP32 firmware logic)
  const THRESHOLDS = {
    moisture: 60,               // >60% = Biodegradable
    ultrasonic_max: 30,         // cm at full capacity
    fill_warning: 60,           // % → warning (orange)
    fill_almost_full: 80,       // % → almost_full (yellow alert)
    fill_pending_collection: 95,// % → auto cleaning request + Pending Collection
  };

  // Current sensor state
  let state = {
    bio: {
      moisture_pct: 65.0,
      ultrasonic_cm: 18.0,
      fill_percent: 40.0,
      wrong_waste: false,
      status: 'available',
      detection: 'Biodegradable ✓',
      buzzer: false,
    },
    nonbio: {
      metal_detected: false,
      ir_detected: true,
      ultrasonic_cm: 22.5,
      fill_percent: 25.0,
      wrong_waste: false,
      status: 'available',
      detection: 'Non-Biodegradable ✓',
      buzzer: false,
    }
  };

  // Manual overrides from slider panel
  let overrides = {};

  /**
   * SENSOR LOGIC – matches the actual ESP32 firmware decision tree:
   *
   * BIO BIN:
   *   if (moisture > MOISTURE_THRESHOLD) → Biodegradable detected ✓
   *   else if (metalDetected OR dryWaste) → WRONG BIN → trigger buzzer
   *
   * NON-BIO BIN:
   *   if (metalDetected || irDetected && !moisture) → Non-Biodegradable ✓
   *   else if (moisture > THRESHOLD) → WRONG BIN → trigger buzzer
   */
  function applySensorLogic(bin, readings) {
    if (bin === 'bio') {
      const moisture = readings.moisture_pct;
      if (moisture > THRESHOLDS.moisture) {
        readings.detection = 'Biodegradable ✓';
        readings.wrong_waste = false;
      } else {
        // Dry/non-organic waste in bio bin
        readings.detection = '⚠ Non-Bio detected!';
        readings.wrong_waste = true;
      }
    } else {
      const metal = readings.metal_detected;
      const ir = readings.ir_detected;
      const moistureLevel = state.bio.moisture_pct; // shared context

      if (metal || ir) {
        readings.detection = 'Non-Biodegradable ✓';
        readings.wrong_waste = false;
      } else if (moistureLevel > THRESHOLDS.moisture) {
        // Wet/organic waste in non-bio bin
        readings.detection = '⚠ Bio waste detected!';
        readings.wrong_waste = true;
      } else {
        readings.detection = 'Scanning...';
        readings.wrong_waste = false;
      }
    }
    return readings;
  }

  function jitter(val, range) {
    return Math.min(100, Math.max(0, val + (Math.random() - 0.5) * range));
  }

  function computeFillColor(pct) {
    if (pct >= 80) return 'danger';
    if (pct >= 60) return 'warn';
    return null; // use bin default color class
  }

  function computeStatus(pct) {
    if (pct >= 95) return 'pending_collection';  // Auto cleaning request
    if (pct >= 80) return 'almost_full';         // Yellow alert
    if (pct >= 60) return 'warning';             // Orange warning
    return 'available';
  }

  function tick() {
    // Apply overrides or natural drift
    if (overrides.bioMoisture !== undefined) {
      state.bio.moisture_pct = parseFloat(overrides.bioMoisture);
    } else {
      state.bio.moisture_pct = jitter(state.bio.moisture_pct, 2.5);
    }

    if (overrides.bioFill !== undefined) {
      state.bio.fill_percent = parseFloat(overrides.bioFill);
    } else {
      // Natural fill increase 0–0.4% per tick, reset after collected
      state.bio.fill_percent = Math.min(100, state.bio.fill_percent + Math.random() * 0.4);
    }

    // Ultrasonic: inversely related to fill
    state.bio.ultrasonic_cm = parseFloat(
      (THRESHOLDS.ultrasonic_max * (1 - state.bio.fill_percent / 100)).toFixed(1)
    );

    if (overrides.nonbioFill !== undefined) {
      state.nonbio.fill_percent = parseFloat(overrides.nonbioFill);
    } else {
      state.nonbio.fill_percent = Math.min(100, state.nonbio.fill_percent + Math.random() * 0.3);
    }

    state.nonbio.ultrasonic_cm = parseFloat(
      (THRESHOLDS.ultrasonic_max * (1 - state.nonbio.fill_percent / 100)).toFixed(1)
    );

    if (overrides.metal !== undefined) state.nonbio.metal_detected = overrides.metal;
    if (overrides.ir !== undefined) state.nonbio.ir_detected = overrides.ir;

    // Randomly toggle metal/IR with low probability
    if (overrides.metal === undefined && Math.random() < 0.1) {
      state.nonbio.metal_detected = Math.random() > 0.7;
    }
    if (overrides.ir === undefined) {
      state.nonbio.ir_detected = Math.random() > 0.3;
    }

    // Apply waste detection logic
    state.bio = applySensorLogic('bio', state.bio);
    state.nonbio = applySensorLogic('nonbio', state.nonbio);

    // Update statuses
    state.bio.status = computeStatus(state.bio.fill_percent);
    state.nonbio.status = computeStatus(state.nonbio.fill_percent);

    return { bio: { ...state.bio }, nonbio: { ...state.nonbio } };
  }

  function override(key, value) {
    overrides[key] = value;
  }

  function resetBin(bin) {
    if (bin === 'bio') {
      state.bio.fill_percent = Math.random() * 5;
      state.bio.moisture_pct = 40 + Math.random() * 30;
      delete overrides.bioFill;
      delete overrides.bioMoisture;
    } else {
      state.nonbio.fill_percent = Math.random() * 5;
      delete overrides.nonbioFill;
    }
  }

  function getThresholds() { return THRESHOLDS; }
  function getState() { return { bio: { ...state.bio }, nonbio: { ...state.nonbio } }; }

  return { tick, override, resetBin, getThresholds, getState };
})();

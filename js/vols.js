// =========================================================================
// BILLETS (hydratés depuis iceland_trip_config) & TRANSPORT AÉROPORT
// =========================================================================
(function () {
  'use strict';

  var TRANSPORT_KEY = "iceland_transport_v1";
  var LEGACY_MODE_MAP = {
    'Voiture de location': 'car',
    'Bus Flybus / Airport Direct': 'flybus',
    'Taxi / VTC': 'taxi',
    "Navette de l'hôtel": 'shuttle',
    'À pied': 'walk',
    'Autre': 'other'
  };
  var VALID_MODES = new Set(['', 'car', 'flybus', 'taxi', 'shuttle', 'walk', 'other']);
  var saveTimers = {};

  function normalizeMode(raw) {
    var v = String(raw || '').trim();
    if (VALID_MODES.has(v)) return v;
    if (LEGACY_MODE_MAP[v]) return LEGACY_MODE_MAP[v];
    return v ? 'other' : '';
  }

  function getTransport() {
    var data = window.safeJsonGet(TRANSPORT_KEY, {});
    return (data && typeof data === 'object' && !Array.isArray(data)) ? data : {};
  }

  function setText(id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = val || '—';
  }

  window.applyTripConfigToFlights = function (cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    setText('fl-out-no', cfg.outbound_flight_no ? ('Vol Aller · ' + cfg.outbound_flight_no) : 'Vol Aller');
    setText('fl-out-date', cfg.outbound_date_label || '—');
    setText('fl-out-from-code', cfg.outbound_from_code || '---');
    setText('fl-out-from-city', cfg.outbound_from_city || 'Départ');
    setText('fl-out-to-code', cfg.outbound_to_code || '---');
    setText('fl-out-to-city', cfg.outbound_to_city || 'Arrivée');
    setText('fl-out-dep-time', cfg.outbound_dep_time || '--:--');
    setText('fl-out-arr-time', cfg.outbound_arr_time || '--:--');
    setText('fl-out-from-detail', cfg.outbound_from_detail || '—');
    setText('fl-out-to-detail', cfg.outbound_to_detail || '—');
    setText('fl-out-pax', cfg.passengers_label || '—');
    setText('fl-out-bag-open', cfg.outbound_bag_open || '—');
    setText('fl-out-bag-close', cfg.outbound_bag_close || '—');
    setText('fl-out-checkin-end', cfg.outbound_checkin_end || '—');

    setText('fl-ret-no', cfg.return_flight_no ? ('Vol Retour · ' + cfg.return_flight_no) : 'Vol Retour');
    setText('fl-ret-date', cfg.return_date_label || '—');
    setText('fl-ret-from-code', cfg.return_from_code || '---');
    setText('fl-ret-from-city', cfg.return_from_city || 'Départ');
    setText('fl-ret-to-code', cfg.return_to_code || '---');
    setText('fl-ret-to-city', cfg.return_to_city || 'Arrivée');
    setText('fl-ret-dep-time', cfg.return_dep_time || '--:--');
    setText('fl-ret-arr-time', cfg.return_arr_time || '--:--');
    setText('fl-ret-from-detail', cfg.return_from_detail || '—');
    setText('fl-ret-to-detail', cfg.return_to_detail || '—');
    setText('fl-ret-pax', cfg.passengers_label || '—');
    setText('fl-ret-bag-open', cfg.return_bag_open || '—');
    setText('fl-ret-bag-close', cfg.return_bag_close || '—');
    setText('fl-ret-car-note', cfg.return_car_note || '—');
  };

  function renderTransport() {
    var t = getTransport();
    ['arrival', 'departure'].forEach(function (id) {
      var sel = document.getElementById('tr-' + id + '-mode');
      var inp = document.getElementById('tr-' + id + '-notes');
      if (sel && document.activeElement !== sel) {
        sel.value = normalizeMode(t[id] && t[id].mode);
      }
      if (inp && document.activeElement !== inp) {
        inp.value = (t[id] && t[id].notes) || '';
      }
    });
  }

  function saveTransport(id) {
    if (id !== 'arrival' && id !== 'departure') return;
    var sel = document.getElementById('tr-' + id + '-mode');
    var inp = document.getElementById('tr-' + id + '-notes');
    if (!sel || !inp) return;

    var t = getTransport();
    var entry = {
      mode: normalizeMode(sel.value),
      notes: inp.value.trim()
    };
    t[id] = entry;
    window.safeJsonSet(TRANSPORT_KEY, t);
    if (window.notifyLocalSync) window.notifyLocalSync('transport');
    if (window.queueSyncOp) {
      window.queueSyncOp('transport', 'upsert', id, {
        id: id,
        mode: entry.mode,
        notes: entry.notes,
        updated_at: new Date().toISOString()
      });
    }
  }

  function scheduleSave(id) {
    clearTimeout(saveTimers[id]);
    saveTimers[id] = setTimeout(function () { saveTransport(id); }, 400);
  }

  window.applyTransportRowsFromCloud = function (rows) {
    if (!Array.isArray(rows)) return;
    var pending = window.getPendingDomainOps ? window.getPendingDomainOps('transport') : { upserts: new Map() };
    var current = getTransport();
    var next = { arrival: current.arrival || { mode: '', notes: '' }, departure: current.departure || { mode: '', notes: '' } };

    rows.forEach(function (r) {
      if (r.id !== 'arrival' && r.id !== 'departure') return;
      if (pending.upserts.has(r.id)) return;
      next[r.id] = { mode: normalizeMode(r.mode), notes: r.notes || '' };
    });

    if (localStorage.getItem(TRANSPORT_KEY) !== JSON.stringify(next)) {
      window.safeJsonSet(TRANSPORT_KEY, next);
      renderTransport();
    }
  };

  function wire() {
    ['arrival', 'departure'].forEach(function (id) {
      var sel = document.getElementById('tr-' + id + '-mode');
      var inp = document.getElementById('tr-' + id + '-notes');
      if (sel) sel.addEventListener('change', function () { saveTransport(id); });
      if (inp) inp.addEventListener('input', function () { scheduleSave(id); });
    });

    // Flush immédiat si l'utilisateur ferme ou quitte l'onglet en pleine saisie
    window.addEventListener('pagehide', function () {
      ['arrival', 'departure'].forEach(function (id) {
        if (saveTimers[id]) {
          clearTimeout(saveTimers[id]);
          saveTimers[id] = null;
          saveTransport(id);
        }
      });
    });

    var cachedCfg = window.getTripConfig ? window.getTripConfig() : null;
    if (cachedCfg) window.applyTripConfigToFlights(cachedCfg);
    renderTransport();
  }

  window.renderTransport = renderTransport;
  window.saveTransport = saveTransport;
  wire();
})();

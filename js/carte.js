// =========================================================================
// CARTE LEAFLET (tuiles OSM officielles, cache OSRM, anti-race condition)
// =========================================================================
(function () {
  'use strict';

  var OSRM_CACHE_KEY = 'iceland_osrm_cache_v1';
  var MAX_CACHE_SEGMENTS = 60;
  var map = null;
  var markerLayers = [];
  var gasLayers = [];
  var polylines = [];
  var currentFilterMode = 'all';
  var showGas = true;
  var mapRunId = 0;
  var activeAbort = null;

  var GAS_STATIONS = [
    { brand: "Orkan", name: "Orkan KEF Airport", lat: 63.9890, lng: -22.5850 },
    { brand: "N1", name: "N1 Keflavík Fitjar", lat: 63.9745, lng: -22.5185 },
    { brand: "N1", name: "N1 Selfoss", lat: 63.9374, lng: -21.0020 },
    { brand: "N1", name: "N1 Hella", lat: 63.8344, lng: -20.3995 },
    { brand: "N1", name: "N1 Hvolsvöllur", lat: 63.7505, lng: -20.2227 },
    { brand: "N1", name: "N1 Vík í Mýrdal", lat: 63.4186, lng: -19.0062 },
    { brand: "N1", name: "N1 Kirkjubæjarklaustur", lat: 63.7915, lng: -18.0514 },
    { brand: "Orkan", name: "Orkan Freysnes (Skaftafell)", lat: 63.9878, lng: -16.8962 },
    { brand: "N1", name: "N1 Fagurhólsmýri", lat: 63.8780, lng: -16.6470 },
    { brand: "N1", name: "N1 Reykholt", lat: 64.1755, lng: -20.4435 }
  ];

  function initMap() {
    var mapEl = document.getElementById('map');
    if (!mapEl || typeof window.L === 'undefined') {
      var banner = document.getElementById('mapOfflineBanner');
      if (banner) {
        banner.textContent = 'Carte interactive indisponible hors-ligne sans mise en cache Leaflet.';
        banner.classList.remove('hidden');
      }
      return;
    }
    map = window.L.map('map', { zoomControl: false }).setView([63.9, -19.5], 8);
    window.L.control.zoom({ position: 'bottomright' }).addTo(map);

    // Tuiles OpenStreetMap officielles + classe nocturne CSS
    var tilePane = map.getPane('tilePane');
    if (tilePane) tilePane.classList.add('map-dark-tiles');

    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    // Délégation clic photo popup Leaflet
    mapEl.addEventListener('click', function (e) {
      var box = e.target.closest('[data-popup-lb]');
      if (box && typeof window.openLightbox === 'function') {
        window.openLightbox(box.dataset.popupLb, box.dataset.popupTitle || 'Lieu');
      }
    });
  }

  function loadOsrmCache() {
    var raw = window.safeJsonGet(OSRM_CACHE_KEY, {});
    return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  }

  function saveOsrmCache(cache) {
    var keys = Object.keys(cache);
    if (keys.length > MAX_CACHE_SEGMENTS) {
      keys.slice(0, keys.length - MAX_CACHE_SEGMENTS).forEach(function (k) { delete cache[k]; });
    }
    window.safeJsonSet(OSRM_CACHE_KEY, cache);
  }

  function segKey(p1, p2) {
    return [p1.lat.toFixed(4), p1.lng.toFixed(4), p2.lat.toFixed(4), p2.lng.toFixed(4)].join(',');
  }

  function dayIndexFor(dateKey) {
    if (typeof window.DAYS_CONFIG === 'undefined') return 0;
    var i = window.DAYS_CONFIG.findIndex(function (d) { return d.key === dateKey; });
    return i >= 0 ? i : 0;
  }

  function makeCustomPin(dateKey) {
    var idx = dayIndexFor(dateKey);
    var cfg = window.DAYS_CONFIG[idx] || window.DAYS_CONFIG[0];
    return window.L.divIcon({
      className: 'custom-pin',
      html: '<div class="pin-wrap" data-dc-idx="' + idx + '"><div class="pin-body"><div class="pin-inner">' + window.escapeHtml(cfg.shortLabel.slice(0, 2)) + '</div></div></div>',
      iconSize: [30, 38], iconAnchor: [15, 36], popupAnchor: [0, -32]
    });
  }

  function makeGasPin() {
    return window.L.divIcon({
      className: 'gas-pin-custom',
      html: '<div class="gas-pin" aria-hidden="true">⛽</div>',
      iconSize: [22, 22], iconAnchor: [11, 11], popupAnchor: [0, -10]
    });
  }

  async function fetchSegmentCoords(p1, p2, signal, cache) {
    var key = segKey(p1, p2);
    if (Array.isArray(cache[key]) && cache[key].length >= 2) return cache[key];
    if (!navigator.onLine) return [[p1.lat, p1.lng], [p2.lat, p2.lng]];

    try {
      var url = 'https://router.project-osrm.org/route/v1/driving/' + p1.lng + ',' + p1.lat + ';' + p2.lng + ',' + p2.lat + '?overview=simplified&geometries=geojson';
      var res = await fetch(url, { signal: signal });
      if (!res.ok) throw new Error('OSRM HTTP ' + res.status);
      var data = await res.json();
      if (data && data.routes && data.routes[0] && data.routes[0].geometry && Array.isArray(data.routes[0].geometry.coordinates)) {
        var coords = data.routes[0].geometry.coordinates.map(function (c) { return [c[1], c[0]]; });
        cache[key] = coords;
        saveOsrmCache(cache);
        return coords;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return null;
    }
    return [[p1.lat, p1.lng], [p2.lat, p2.lng]];
  }

  async function recalculateMap() {
    if (!map) return;
    var runId = ++mapRunId;
    if (activeAbort) { try { activeAbort.abort(); } catch (e) {} }
    activeAbort = new AbortController();
    var signal = activeAbort.signal;

    var banner = document.getElementById('mapOfflineBanner');
    if (banner) banner.classList.toggle('hidden', navigator.onLine);

    markerLayers.forEach(function (m) { map.removeLayer(m); });
    gasLayers.forEach(function (g) { map.removeLayer(g); });
    polylines.forEach(function (p) { map.removeLayer(p); });
    markerLayers.length = 0;
    gasLayers.length = 0;
    polylines.length = 0;

    var steps = (typeof window.getSteps === 'function' ? window.getSteps() : []).filter(function (s) {
      return Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng));
    }).map(function (s) {
      return Object.assign({}, s, { lat: Number(s.lat), lng: Number(s.lng) });
    });

    var activeSteps = steps.filter(function (s) {
      if (currentFilterMode === 'out') return s.dateKey <= '2027-01-29';
      if (currentFilterMode === 'in') return s.dateKey >= '2027-01-30';
      return true;
    });

    activeSteps.forEach(function (s) {
      var idx = dayIndexFor(s.dateKey);
      var dayCfg = window.DAYS_CONFIG[idx] || window.DAYS_CONFIG[0];
      var imgSrc = window.getImgSrc ? window.getImgSrc(s.img) : '';
      var displayName = typeof window.getStepDisplayName === 'function' ? window.getStepDisplayName(s) : s.name;
      var popupContent =
        '<div>' +
          (imgSrc
            ? '<div class="popup-photo-box" data-popup-lb="' + window.escapeHtml(imgSrc) + '" data-popup-title="' + window.escapeHtml(displayName) + '">' +
                '<img src="' + window.escapeHtml(imgSrc) + '" class="popup-photo-img" alt="' + window.escapeHtml(displayName) + '" data-img-fallback="1" />' +
                '<div class="popup-photo-hint">Agrandir ⤢</div>' +
              '</div>'
            : '') +
          '<div class="popup-body">' +
            '<span class="popup-tag" data-dc-idx="' + idx + '">' + window.escapeHtml(dayCfg.fullLabel) + '</span>' +
            '<div class="popup-title">' + window.escapeHtml(displayName) + '</div>' +
            (s.time ? '<div class="popup-time">⏰ ' + window.escapeHtml(s.time) + '</div>' : '') +
            '<div class="popup-desc">' + window.escapeHtml(s.desc) + '</div>' +
            '<div class="popup-price">💶 ' + (window.escapeHtml(s.price) || 'Gratuit') + '</div>' +
            '<a href="https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(s.lat + ',' + s.lng) + '" target="_blank" rel="noopener noreferrer" class="popup-link">🗺️ Naviguer (Google Maps)</a>' +
          '</div>' +
        '</div>';

      var m = window.L.marker([s.lat, s.lng], { icon: makeCustomPin(s.dateKey) })
        .bindPopup(popupContent, { autoPanPadding: [24, 24] })
        .addTo(map);
      markerLayers.push(m);
    });

    if (showGas) {
      GAS_STATIONS.forEach(function (g) {
        var gm = window.L.marker([g.lat, g.lng], { icon: makeGasPin() })
          .bindPopup('<div class="gas-popup"><strong>Station ' + window.escapeHtml(g.brand) + '</strong><span>' + window.escapeHtml(g.name) + ' · 24/7</span></div>')
          .addTo(map);
        gasLayers.push(gm);
      });
    }

    var cache = loadOsrmCache();
    for (var i = 0; i < activeSteps.length - 1; i++) {
      if (runId !== mapRunId) return;
      var p1 = activeSteps[i];
      var p2 = activeSteps[i + 1];
      var coords = await fetchSegmentCoords(p1, p2, signal, cache);
      if (runId !== mapRunId || !coords) return;
      var targetCfg = window.DAYS_CONFIG[dayIndexFor(p2.dateKey)] || window.DAYS_CONFIG[0];
      var poly = window.L.polyline(coords, {
        color: targetCfg.color,
        weight: 4,
        opacity: 0.9,
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(map);
      polylines.push(poly);
    }
  }

  function setMode(mode) {
    currentFilterMode = mode;
    ['all', 'out', 'in'].forEach(function (m) {
      var btn = document.getElementById('btn-' + m);
      if (btn) {
        btn.classList.toggle('on', m === mode);
        btn.setAttribute('aria-pressed', String(m === mode));
      }
    });
    recalculateMap();
  }

  function toggleGasPins() {
    showGas = !showGas;
    var lbl = document.getElementById('gasFilterLabel');
    var btn = document.getElementById('gasFilterBtn');
    if (lbl) lbl.textContent = showGas ? 'Stations : ON' : 'Stations : OFF';
    if (btn) { btn.classList.toggle('on', showGas); btn.setAttribute('aria-pressed', String(showGas)); }
    recalculateMap();
  }

  function resetMapView() {
    if (map) map.setView([63.9, -19.5], 8);
  }

  function wire() {
    initMap();
    document.querySelectorAll('[data-map-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () { setMode(btn.dataset.mapMode); });
    });
    document.getElementById('gasFilterBtn')?.addEventListener('click', toggleGasPins);
    document.getElementById('mapResetBtn')?.addEventListener('click', resetMapView);
  }

  window.recalculateMap = recalculateMap;
  window.invalidateLeafletMap = function () { if (map) map.invalidateSize(); };
  window.focusMapCoord = function (lat, lng, zoom) { if (map) map.setView([lat, lng], zoom || 11); };
  wire();
})();

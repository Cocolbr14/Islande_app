// =========================================================================
// MÉTÉO 10 JOURS (cache local hors-ligne + erreur dédiée + timezone UTC+0)
// =========================================================================
(function () {
  'use strict';

  var CACHE_KEY = 'iceland_weather_cache_v1';

  function loadCache() {
    var raw = window.safeJsonGet(CACHE_KEY, {});
    return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  }

  function renderForecast(daily, isCached, savedAtIso) {
    var grid = document.getElementById("weatherForecastGrid");
    var summaryEl = document.getElementById("weatherSummary");
    var cacheNote = document.getElementById("weatherCacheNote");
    var loader = document.getElementById("weatherLoader");
    var errBox = document.getElementById("weatherErrorBox");
    if (!grid || !daily || !Array.isArray(daily.time) || !daily.time.length) return false;

    var days = daily.time;
    var codes = Array.isArray(daily.weathercode) ? daily.weathercode : [];
    var tMaxArr = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
    var tMinArr = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];
    var gustsArr = Array.isArray(daily.windgusts_10m_max) ? daily.windgusts_10m_max : [];

    var kindFn = typeof window.getWeatherKind === 'function' ? window.getWeatherKind : function () { return 'partly'; };
    var artFn = typeof window.weatherArt === 'function' ? window.weatherArt : function () { return ''; };
    var todayIso = new Date().toLocaleDateString('en-CA', { timeZone: 'Atlantic/Reykjavik' });

    var kinds = days.map(function (_, i) { return kindFn(Number(codes[i])); });
    var snowDays = kinds.filter(function (k) { return k === 'snow'; }).length;
    var rainDays = kinds.filter(function (k) { return k === 'rain' || k === 'storm'; }).length;
    var sunDays = kinds.filter(function (k) { return k === 'sun' || k === 'partly'; }).length;
    var validGusts = gustsArr.map(Number).filter(Number.isFinite);
    var validMins = tMinArr.map(Number).filter(Number.isFinite);
    var maxGust = validGusts.length ? Math.round(Math.max.apply(null, validGusts)) : 0;
    var coldest = validMins.length ? Math.round(Math.min.apply(null, validMins)) : 0;

    if (summaryEl) {
      summaryEl.innerHTML =
        'Dix jours devant nous : <b>' + snowDays + '</b> de neige, <b>' + rainDays + '</b> de pluie, <b>' + sunDays + '</b> de ciel dégagé. ' +
        'Le thermomètre descend à <b>' + coldest + '°</b>, rafales jusqu\'à <b>' + maxGust + ' km/h</b>' +
        (maxGust >= 50 ? ' — <span class="warn">tenez bien les portières.</span>' : ' — rien d\'effrayant.');
    }

    if (cacheNote) {
      if (isCached && savedAtIso) {
        var dt = new Date(savedAtIso);
        var label = isNaN(dt.getTime()) ? '' : dt.toLocaleString('fr-FR', { timeZone: 'Atlantic/Reykjavik', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        cacheNote.textContent = 'Données hors-ligne enregistrées le ' + label + ' (heure d\'Islande).';
        cacheNote.classList.remove('hidden');
      } else {
        cacheNote.classList.add('hidden');
      }
    }

    grid.innerHTML = days.map(function (dateStr, i) {
      var date = new Date(dateStr + 'T12:00:00Z');
      var dayName = isNaN(date.getTime()) ? dateStr : date.toLocaleDateString('fr-FR', { weekday: 'short', timeZone: 'Atlantic/Reykjavik' });
      var dayNum = isNaN(date.getTime()) ? '' : date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'numeric', timeZone: 'Atlantic/Reykjavik' });
      var tMin = Number.isFinite(Number(tMinArr[i])) ? Math.round(Number(tMinArr[i])) + '°' : '—';
      var tMax = Number.isFinite(Number(tMaxArr[i])) ? Math.round(Number(tMaxArr[i])) + '°' : '—';
      var gusts = Number.isFinite(Number(gustsArr[i])) ? Math.round(Number(gustsArr[i])) : 0;
      var windAlert = gusts >= 50;
      var isToday = (dateStr === todayIso);
      var gustPct = Math.max(6, Math.min(100, Math.round((gusts / 80) * 100)));

      return (
        '<div class="wx-card ' + (isToday ? 'is-today' : '') + '" data-kind="' + kinds[i] + '" role="img" aria-label="' + window.escapeHtml(dayName + ' ' + dayNum + ' ' + tMax + ' / ' + tMin + ', rafales ' + gusts + ' km/h') + '">' +
          (isToday ? '<span class="wx-today-tag">Aujourd\'hui</span>' : '') +
          '<div class="wx-day">' + window.escapeHtml(dayName) + '</div>' +
          '<div class="wx-date">' + window.escapeHtml(dayNum) + '</div>' +
          '<div class="wx-art-wrap">' + artFn(kinds[i]) + '</div>' +
          '<div class="wx-temp">' + tMax + '<small>' + tMin + '</small></div>' +
          '<div class="wx-wind ' + (windAlert ? 'alert' : '') + '">' +
            '<span class="wnd" aria-hidden="true">💨</span> ' + gusts + ' km/h' +
            '<div class="gust-bar"><i data-gust-pct="' + gustPct + '"></i></div>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    // Largeur de barre via DOM API (zéro style="" inline pour CSP)
    grid.querySelectorAll('[data-gust-pct]').forEach(function (bar) {
      bar.style.width = bar.dataset.gustPct + '%';
    });

    if (errBox) errBox.classList.add('hidden');
    if (loader) loader.classList.add('hidden');
    grid.classList.remove('hidden');

    var todayCard = grid.querySelector('.is-today');
    if (todayCard) grid.scrollTo({ left: Math.max(0, todayCard.offsetLeft - 16), behavior: 'auto' });
    return true;
  }

  async function fetchWeather() {
    var select = document.getElementById("weatherLocationSelect");
    var loader = document.getElementById("weatherLoader");
    var grid = document.getElementById("weatherForecastGrid");
    var errBox = document.getElementById("weatherErrorBox");
    var errText = document.getElementById("weatherErrorText");
    if (!select || !loader || !grid) return;

    var parts = String(select.value || '').split(',');
    var lat = Number(parts[0]);
    var lon = Number(parts[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

    var key = lat.toFixed(4) + ',' + lon.toFixed(4);
    var cache = loadCache();
    var cached = cache[key];

    loader.classList.remove("hidden");
    grid.classList.add("hidden");
    if (errBox) errBox.classList.add("hidden");

    if (!navigator.onLine) {
      if (cached && renderForecast(cached.daily, true, cached.savedAt)) return;
      loader.classList.add("hidden");
      if (errText) errText.textContent = "Hors-ligne et aucune prévision en cache pour cette zone.";
      if (errBox) errBox.classList.remove("hidden");
      return;
    }

    try {
      var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon +
                '&daily=weathercode,temperature_2m_max,temperature_2m_min,windgusts_10m_max&timezone=Atlantic%2FReykjavik&forecast_days=10';
      var res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      if (!data || !data.daily || !Array.isArray(data.daily.time) || !data.daily.time.length) {
        throw new Error('Réponse météo vide');
      }
      var nowIso = new Date().toISOString();
      cache[key] = { daily: data.daily, savedAt: nowIso };
      window.safeJsonSet(CACHE_KEY, cache);
      renderForecast(data.daily, false, nowIso);
    } catch (e) {
      if (cached && renderForecast(cached.daily, true, cached.savedAt)) return;
      loader.classList.add("hidden");
      if (errText) errText.textContent = "Erreur réseau lors du chargement météo.";
      if (errBox) errBox.classList.remove("hidden");
    }
  }

  document.getElementById('weatherLocationSelect')?.addEventListener('change', fetchWeather);
  document.getElementById('weatherRetryBtn')?.addEventListener('click', fetchWeather);
  document.getElementById('weatherErrorRetry')?.addEventListener('click', fetchWeather);

  window.fetchWeather = fetchWeather;
})();

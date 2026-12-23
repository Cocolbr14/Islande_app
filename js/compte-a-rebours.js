// =========================================================================
// COMPTE À REBOURS (cible fournie par iceland_trip_config après auth)
// =========================================================================
(function () {
  'use strict';

  var REDUCE = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var targetMs = null;
  var timer = null;

  var $ = function (id) { return document.getElementById(id); };

  function setNum(el, val) {
    if (!el || el.dataset.v === val) return;
    var old = el.dataset.v;
    el.dataset.v = val;
    el.classList.toggle('wide', val.length > 2);
    if (old === undefined || REDUCE) { el.textContent = val; return; }
    el.textContent = '';
    var out = document.createElement('span');
    out.className = 'cd-out';
    out.textContent = old;
    var inn = document.createElement('span');
    inn.className = 'cd-in';
    inn.textContent = val;
    el.appendChild(out);
    el.appendChild(inn);
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.textContent = val; }, 450);
  }

  function tick() {
    var dEl = $('cd-days'), hEl = $('cd-hours'), mEl = $('cd-minutes'), sEl = $('cd-seconds');
    if (!dEl || !hEl || !mEl || !sEl) return;
    if (!targetMs || !Number.isFinite(targetMs)) {
      ['--', '--', '--', '--'].forEach(function (v, idx) {
        [dEl, hEl, mEl, sEl][idx].textContent = v;
      });
      return;
    }
    var distance = Math.max(0, targetMs - Date.now());
    var days = Math.floor(distance / 86400000);
    var hours = Math.floor((distance % 86400000) / 3600000);
    var minutes = Math.floor((distance % 3600000) / 60000);
    var seconds = Math.floor((distance % 60000) / 1000);
    var p = function (n) { return String(n).padStart(2, '0'); };
    setNum(dEl, p(days));
    setNum(hEl, p(hours));
    setNum(mEl, p(minutes));
    setNum(sEl, p(seconds));

    if (distance === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function startTimer() {
    if (timer || !targetMs) return;
    tick();
    if (targetMs > Date.now()) {
      timer = setInterval(function () {
        if (!document.hidden) tick();
      }, 1000);
    }
  }

  function stopTimer() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  window.applyTripConfigToCountdown = function (cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    var meta = $('cd-flight-meta');
    if (meta) {
      var parts = [];
      if (cfg.outbound_flight_no) parts.push(cfg.outbound_flight_no);
      if (cfg.outbound_date_label) parts.push(cfg.outbound_date_label);
      if (cfg.outbound_dep_time) parts.push(cfg.outbound_dep_time);
      meta.textContent = parts.length ? parts.join(' · ') : 'Vol configuré';
    }
    var fromEl = $('cd-from-code');
    if (fromEl) fromEl.textContent = cfg.outbound_from_code || '---';
    var toEl = $('cd-to-code');
    if (toEl) toEl.textContent = cfg.outbound_to_code || '---';
    var sumEl = $('cd-dates-summary');
    if (sumEl) sumEl.textContent = cfg.countdown_summary || '';

    if (cfg.outbound_dep_iso) {
      var parsed = Date.parse(cfg.outbound_dep_iso);
      if (Number.isFinite(parsed)) {
        targetMs = parsed;
        stopTimer();
        startTimer();
      }
    }
  };

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stopTimer();
    else startTimer();
  });

  var cached = window.getTripConfig ? window.getTripConfig() : null;
  if (cached) window.applyTripConfigToCountdown(cached);
})();

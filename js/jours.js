// =========================================================================
// LISTE DES ÉTAPES, DRAG & DROP ET MENUS DU JOUR (zéro inline, outbox)
// =========================================================================
(function () {
  'use strict';

  var sortableInstances = [];
  window.__isDraggingStep = false;

  function populateDateSelect() {
    var sel = document.getElementById('newPlaceDateKey');
    if (!sel || typeof window.DAYS_CONFIG === 'undefined') return;
    sel.innerHTML = window.DAYS_CONFIG.map(function (d, idx) {
      return '<option value="' + window.escapeHtml(d.key) + '">J' + (idx + 1) + ' · ' + window.escapeHtml(d.fullLabel) + '</option>';
    }).join('');
  }

  function renderPlacesList() {
    sortableInstances.forEach(function (s) { try { s.destroy(); } catch (e) {} });
    sortableInstances = [];

    var container = document.getElementById("places-container");
    if (!container || typeof window.DAYS_CONFIG === 'undefined' || typeof window.getSteps !== 'function') return;

    var steps = window.getSteps();
    var meals = (typeof window.getMeals === 'function') ? window.getMeals() : {};

    container.innerHTML = window.DAYS_CONFIG.map(function (dayCfg, dayIdx) {
      var daySteps = steps.filter(function (s) { return s.dateKey === dayCfg.key; });
      var dayMeal = (meals && meals[dayCfg.key]) ? meals[dayCfg.key] : {};
      var lunch = dayMeal.lunch || { title: '', notes: '' };
      var dinner = dayMeal.dinner || { title: '', notes: '' };

      var prevLast = null;
      for (var j = dayIdx - 1; j >= 0 && !prevLast; j--) {
        var ps = steps.filter(function (x) { return x.dateKey === window.DAYS_CONFIG[j].key; });
        if (ps.length) prevLast = ps[ps.length - 1];
      }
      var approachKm = 0;
      if (prevLast && daySteps.length && typeof window.calculateDistance === 'function') {
        approachKm = window.calculateDistance(prevLast.lat, prevLast.lng, daySteps[0].lat, daySteps[0].lng);
      }
      var prevLastTitle = prevLast ? (typeof window.getStepDisplayName === 'function' ? window.getStepDisplayName(prevLast) : prevLast.name) : '';
      var approachTag = (prevLast && daySteps.length && approachKm > 0)
        ? '<div class="leg leg-day"><span>⇡ ~' + approachKm + ' km · depuis ' + window.escapeHtml(String(prevLastTitle).replace(/^Nuitée\s*:\s*/i, '')) + '</span></div>'
        : '';

      var totalDayKm = approachKm;
      for (var i = 0; i < daySteps.length - 1; i++) {
        if (typeof window.calculateDistance === 'function') {
          totalDayKm += window.calculateDistance(daySteps[i].lat, daySteps[i].lng, daySteps[i + 1].lat, daySteps[i + 1].lng);
        }
      }

      var art = (window.DAY_ART && window.DAY_ART[dayCfg.key]) || { t: dayCfg.fullLabel, e: '', p: '', img: './images/aurore' };
      var safeCover = window.getImgSrc ? window.getImgSrc(art.img) : '';

      return (
        '<article class="day" id="day-' + window.escapeHtml(dayCfg.key) + '" data-dc-idx="' + dayIdx + '">' +
          '<header class="day-hero" data-cover-url="' + window.escapeHtml(safeCover) + '">' +
            '<div class="day-top">' +
              '<span class="day-num">Jour <b>' + (dayIdx + 1) + '</b></span>' +
              '<span class="day-chips">' +
                '<span class="day-chip">~' + totalDayKm + ' km</span>' +
                '<span class="day-chip" id="badge-day-' + window.escapeHtml(dayCfg.key) + '">' + daySteps.length + ' arrêt(s)</span>' +
              '</span>' +
            '</div>' +
            '<div class="day-ttl">' +
              '<p class="day-date">' + window.escapeHtml(dayCfg.fullLabel) + '</p>' +
              '<h3>' + window.escapeHtml(art.t) + '<br/><em>' + window.escapeHtml(art.e) + '</em></h3>' +
              '<p class="day-pitch">' + window.escapeHtml(art.p) + '</p>' +
            '</div>' +
          '</header>' +
          '<div class="day-body">' +
            approachTag +
            '<div class="drop-zone tl" data-date="' + window.escapeHtml(dayCfg.key) + '" id="day-list-' + window.escapeHtml(dayCfg.key) + '">' +
              daySteps.map(function (s, idx) {
                var distanceTag = '';
                if (idx > 0 && typeof window.calculateDistance === 'function') {
                  var prev = daySteps[idx - 1];
                  var distKm = window.calculateDistance(prev.lat, prev.lng, s.lat, s.lng);
                  distanceTag = '<div class="leg"><span>⇣ ~' + distKm + ' km</span></div>';
                }
                var stepImg = window.getImgSrc ? window.getImgSrc(s.img) : '';
                var displayName = typeof window.getStepDisplayName === 'function' ? window.getStepDisplayName(s) : s.name;
                var displayZone = typeof window.getStepDisplayZone === 'function' ? window.getStepDisplayZone(s) : '';
                var safeId = window.escapeHtml(s.id);
                var lat = Number(s.lat);
                var lng = Number(s.lng);

                return distanceTag +
                  '<div class="step-card" data-id="' + safeId + '">' +
                    '<span class="drag-handle" title="Glisser pour réorganiser" aria-label="Déplacer">⋮⋮</span>' +
                    (stepImg
                      ? '<img src="' + window.escapeHtml(stepImg) + '" alt="' + window.escapeHtml(displayName) + '" data-lb-src="' + window.escapeHtml(stepImg) + '" data-lb-title="' + window.escapeHtml(displayName) + '" data-img-fallback="1" class="step-thumb" loading="lazy" />'
                      : '') +
                    '<div class="step-info">' +
                      '<div class="step-name">' + window.escapeHtml(displayName) + '</div>' +
                      '<div class="step-meta">' +
                        (s.time ? '<span class="step-time">' + window.escapeHtml(s.time) + '</span>' : '') +
                        (displayZone ? '<span class="step-price">📍 ' + window.escapeHtml(displayZone) + '</span>' : '') +
                        '<span class="step-price">💶 ' + (window.escapeHtml(s.price) || 'Gratuit') + '</span>' +
                      '</div>' +
                      (s.desc ? '<div class="step-desc">' + window.escapeHtml(s.desc) + '</div>' : '') +
                    '</div>' +
                    '<div class="step-actions">' +
                      '<button type="button" data-map-lat="' + (Number.isFinite(lat) ? lat : 0) + '" data-map-lng="' + (Number.isFinite(lng) ? lng : 0) + '" title="Voir sur la carte" aria-label="Voir sur la carte"><i data-lucide="eye"></i></button>' +
                      '<button type="button" data-del-step="' + safeId + '" title="Retirer" aria-label="Retirer l\'étape" class="del"><i data-lucide="trash-2"></i></button>' +
                    '</div>' +
                  '</div>';
              }).join('') +
            '</div>' +
            '<p class="drop-hint">Glisser ici pour réorganiser</p>' +
            '<div class="meals">' +
              '<div class="meals-head">' +
                '<span>🍽️ Menus du jour</span>' +
                '<button type="button" data-edit-meal="' + window.escapeHtml(dayCfg.key) + '"><i data-lucide="edit-3"></i> Modifier</button>' +
              '</div>' +
              '<div class="meal"><span class="meal-ico" aria-hidden="true">🥪</span><div>' +
                '<small class="lunch">Midi</small>' +
                '<p class="' + (lunch.title ? '' : 'empty') + '">' + (window.escapeHtml(lunch.title) || 'À définir') + '</p>' +
                (lunch.notes ? '<em>' + window.escapeHtml(lunch.notes) + '</em>' : '') +
              '</div></div>' +
              '<div class="meal"><span class="meal-ico" aria-hidden="true">🍲</span><div>' +
                '<small class="dinner">Soir</small>' +
                '<p class="' + (dinner.title ? '' : 'empty') + '">' + (window.escapeHtml(dinner.title) || 'À définir') + '</p>' +
                (dinner.notes ? '<em>' + window.escapeHtml(dinner.notes) + '</em>' : '') +
              '</div></div>' +
            '</div>' +
          '</div>' +
        '</article>'
      );
    }).join('');

    // Appliquer --cover via DOM API (zéro style="" inline pour CSP)
    container.querySelectorAll('.day-hero[data-cover-url]').forEach(function (h) {
      var u = h.getAttribute('data-cover-url');
      if (u) h.style.setProperty('--cover', 'url("' + u.replace(/"/g, '%22') + '")');
    });

    if (window.refreshIcons) window.refreshIcons(container);
    initSortable();
    if (typeof window.renderTodayWidget === 'function') window.renderTodayWidget();
  }

  function initSortable() {
    if (typeof window.Sortable !== 'function') return;
    window.DAYS_CONFIG.forEach(function (dayCfg) {
      var el = document.getElementById('day-list-' + dayCfg.key);
      if (!el) return;
      var sortable = new window.Sortable(el, {
        group: 'itineraryDates',
        animation: 180,
        ghostClass: 'sortable-ghost',
        chosenClass: 'sortable-chosen',
        handle: '.drag-handle',
        onStart: function () { window.__isDraggingStep = true; },
        onEnd: function () {
          window.__isDraggingStep = false;
          // Lecture UNIQUE dans une Map (fini le JSON.parse en boucle)
          var allSteps = window.getSteps();
          var byId = new Map(allSteps.map(function (s) { return [String(s.id), s]; }));
          var newOrder = [];
          var seen = new Set();

          window.DAYS_CONFIG.forEach(function (d) {
            var dayListEl = document.getElementById('day-list-' + d.key);
            if (!dayListEl) return;
            dayListEl.querySelectorAll('.step-card').forEach(function (card) {
              var id = String(card.getAttribute('data-id') || '');
              var existing = byId.get(id);
              if (existing) {
                seen.add(id);
                newOrder.push(Object.assign({}, existing, { dateKey: d.key, dateLabel: d.fullLabel }));
              }
            });
          });

          // Préserve les étapes qui n'étaient pas affichées (ex. dateKey atypique)
          allSteps.forEach(function (s) {
            if (!seen.has(String(s.id))) newOrder.push(s);
          });

          window.saveSteps(newOrder); // Optimistic UI + outbox
          renderPlacesList();
          if (typeof window.recalculateMap === 'function') window.recalculateMap();
        }
      });
      sortableInstances.push(sortable);
    });
  }

  function toggleAddPlaceForm() {
    document.getElementById("addPlaceBox")?.classList.toggle("hidden");
  }

  function saveNewPlace(e) {
    if (e && e.preventDefault) e.preventDefault();
    var name = (document.getElementById("newPlaceName")?.value || '').trim();
    var time = (document.getElementById("newPlaceTime")?.value || '').trim();
    var reqDate = document.getElementById("newPlaceDateKey")?.value;
    var dayCfg = window.DAYS_CONFIG.find(function (d) { return d.key === reqDate; }) || window.DAYS_CONFIG[0];
    var price = (document.getElementById("newPlacePrice")?.value || '').trim() || "Gratuit";
    var lat = window.parseDecimal(document.getElementById("newPlaceLat")?.value);
    var lng = window.parseDecimal(document.getElementById("newPlaceLng")?.value);

    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      alert("Nom et coordonnées GPS valides requis (latitude entre -90 et 90, longitude entre -180 et 180).");
      return;
    }

    var steps = window.getSteps();
    steps.push({
      id: window.uid('step'),
      dateKey: dayCfg.key,
      dateLabel: dayCfg.fullLabel,
      name: name,
      time: time,
      price: price,
      lat: lat,
      lng: lng,
      desc: "Étape ajoutée au trajet.",
      img: "./images/aurore"
    });

    window.saveSteps(steps);
    document.getElementById("addPlaceBox")?.reset();
    toggleAddPlaceForm();
    renderPlacesList();
    if (typeof window.recalculateMap === 'function') window.recalculateMap();
  }

  function removeStep(stepId) {
    if (!confirm("Supprimer cette étape ?")) return;
    var next = window.getSteps().filter(function (s) { return String(s.id) !== String(stepId); });
    window.safeJsonSet("iceland_custom_steps_v11", next);
    if (window.notifyLocalSync) window.notifyLocalSync('steps');
    if (window.queueSyncOp) window.queueSyncOp('steps', 'delete', stepId, null);
    renderPlacesList();
    if (typeof window.recalculateMap === 'function') window.recalculateMap();
  }

  function centerOnCoord(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    var sec = document.getElementById('map-section');
    if (!sec) return;
    var wait = window.openChapter ? window.openChapter('map-section') : 0;
    setTimeout(function () {
      sec.scrollIntoView({ behavior: 'smooth' });
      if (typeof window.invalidateLeafletMap === 'function') window.invalidateLeafletMap();
      if (typeof window.focusMapCoord === 'function') window.focusMapCoord(lat, lng, 11);
    }, wait + 20);
  }

  function wire() {
    populateDateSelect();
    document.getElementById('toggleAddPlaceBtn')?.addEventListener('click', toggleAddPlaceForm);
    document.getElementById('cancelAddPlaceBtn')?.addEventListener('click', toggleAddPlaceForm);
    document.getElementById('resetStepsBtn')?.addEventListener('click', function () {
      if (typeof window.resetDefaultSteps === 'function') window.resetDefaultSteps();
    });
    document.getElementById('addPlaceBox')?.addEventListener('submit', saveNewPlace);

    var container = document.getElementById('places-container');
    if (container) {
      container.addEventListener('click', function (e) {
        var img = e.target.closest('[data-lb-src]');
        if (img && typeof window.openLightbox === 'function') {
          window.openLightbox(img.dataset.lbSrc, img.dataset.lbTitle || 'Lieu');
          return;
        }
        var eye = e.target.closest('[data-map-lat]');
        if (eye) {
          centerOnCoord(Number(eye.dataset.mapLat), Number(eye.dataset.mapLng));
          return;
        }
        var del = e.target.closest('[data-del-step]');
        if (del) {
          removeStep(del.dataset.delStep);
          return;
        }
        var meal = e.target.closest('[data-edit-meal]');
        if (meal && typeof window.openMealModal === 'function') {
          window.openMealModal(meal.dataset.editMeal);
        }
      });
    }
    renderPlacesList();
  }

  window.renderPlacesList = renderPlacesList;
  wire();
})();

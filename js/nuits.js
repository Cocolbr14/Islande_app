// =========================================================================
// HÉBERGEMENTS PAR NUITÉE (liés au Budget, au Programme & au Coffre-fort)
// =========================================================================
(function () {
  'use strict';

  var LODGINGS_KEY = "iceland_lodgings_data_v11";
  var BLANK_LODGINGS = [
    { night: 1, date: "Mardi 26 Janvier", name: "", location: "Zone Selfoss", checkin: "Dès 15h00", address: "", phone: "", notes: "", booking_url: "" },
    { night: 2, date: "Mercredi 27 Janvier", name: "", location: "Zone Vík í Mýrdal", checkin: "Dès 16h00", address: "", phone: "", notes: "", booking_url: "" },
    { night: 3, date: "Jeudi 28 Janvier", name: "", location: "Zone Skaftafell / Hof", checkin: "Dès 16h00", address: "", phone: "", notes: "", booking_url: "" },
    { night: 4, date: "Vendredi 29 Janvier", name: "", location: "Zone Jökulsárlón / Glaciers", checkin: "Dès 16h00", address: "", phone: "", notes: "", booking_url: "" },
    { night: 5, date: "Samedi 30 Janvier", name: "", location: "Zone Hella / Repli Ouest", checkin: "Dès 17h00", address: "", phone: "", notes: "", booking_url: "" },
    { night: 6, date: "Dimanche 31 Janvier", name: "", location: "Zone Flúðir / Cercle d'Or", checkin: "Dès 16h00", address: "", phone: "", notes: "", booking_url: "" },
    { night: 7, date: "Lundi 01 Février", name: "", location: "Zone Aéroport Keflavík", checkin: "Dès 15h00", address: "", phone: "", notes: "", booking_url: "" }
  ];

  var NIGHT_STEP_IDS = new Set(["j1-5", "j2-6", "j3-5", "j4-4", "j5-3", "j6-5", "j7-5"]);

  function normalizeLodgings(rawList) {
    var byNight = new Map();
    if (Array.isArray(rawList)) {
      rawList.forEach(function (item, idx) {
        if (!item || typeof item !== 'object') return;
        var n = Number(item.night) || (idx + 1);
        byNight.set(n, item);
      });
    }
    return BLANK_LODGINGS.map(function (base) {
      var found = byNight.get(base.night) || {};
      return {
        night: base.night,
        date: found.date || found.date_label || base.date,
        name: found.name != null ? String(found.name) : base.name,
        location: found.location ? String(found.location) : base.location,
        checkin: found.checkin ? String(found.checkin) : base.checkin,
        address: found.address != null ? String(found.address) : base.address,
        phone: found.phone != null ? String(found.phone) : base.phone,
        notes: found.notes != null ? String(found.notes) : base.notes,
        booking_url: found.booking_url != null ? String(found.booking_url) : base.booking_url
      };
    });
  }

  function getLodgings() {
    var raw = window.safeJsonGet(LODGINGS_KEY, []);
    return normalizeLodgings(raw);
  }

  function getLodgingByNight(nightNum) {
    var n = Number(nightNum);
    if (!Number.isInteger(n) || n < 1 || n > BLANK_LODGINGS.length) return null;
    return getLodgings()[n - 1] || null;
  }

  function getLodgingForDateKey(dateKey) {
    if (!dateKey || typeof window.DAYS_CONFIG === 'undefined') return null;
    var idx = window.DAYS_CONFIG.findIndex(function (d) { return d.key === dateKey; });
    if (idx < 0) return null;
    return getLodgings()[idx] || null;
  }

  // Strictement basé sur NIGHT_STEP_IDS (aucun faux positif par regex)
  function isNightStep(step) {
    return Boolean(step && NIGHT_STEP_IDS.has(step.id));
  }

  function getStepDisplayName(step) {
    if (!step) return '';
    if (isNightStep(step)) {
      var lodging = getLodgingForDateKey(step.dateKey);
      if (lodging && lodging.name && lodging.name.trim()) {
        return 'Nuitée : ' + lodging.name.trim();
      }
    }
    return step.name || '';
  }

  function getStepDisplayZone(step) {
    if (!step || !isNightStep(step)) return '';
    var lodging = getLodgingForDateKey(step.dateKey);
    return lodging && lodging.location ? lodging.location.trim() : '';
  }

  function refreshLinkedLodgingViews(includeMap) {
    if (typeof window.renderPlacesList === 'function') window.renderPlacesList();
    if (includeMap && typeof window.recalculateMap === 'function') window.recalculateMap();
    if (typeof window.renderBudget === 'function') window.renderBudget();
  }

  function renderLodgings() {
    var container = document.getElementById('lodging-cards-container');
    if (!container) return;
    var lodgings = getLodgings();

    container.innerHTML = lodgings.map(function (l, index) {
      var isFilled = Boolean(l.name && l.name.trim() !== '');
      var href = window.safeHttpUrl ? window.safeHttpUrl(l.booking_url) : '';
      var tel = window.safePhoneHref ? window.safePhoneHref(l.phone) : '';
      var vaultDocs = (typeof window.getVaultDocsForNight === 'function') ? window.getVaultDocsForNight(l.night) : [];
      var vaultBtns = vaultDocs.map(function (d) {
        return '<button type="button" class="btn-ghost sm night-vault-link" data-open-vault-doc="' + window.escapeHtml(d.id) + '">🔒 PDF Coffre : ' + window.escapeHtml(d.title) + '</button>';
      }).join('');

      return (
        '<article class="night ' + (isFilled ? 'filled' : 'empty') + '" data-dc-idx="' + index + '">' +
          '<div class="night-sky" aria-hidden="true">' +
            '<span class="moon"></span>' +
            '<i class="ns1"></i><i class="ns2"></i><i class="ns3"></i><i class="ns4"></i><i class="ns5"></i>' +
            '<svg class="ridge" viewBox="0 0 300 50" preserveAspectRatio="none"><path d="M0 50V30l30-14 28 16 40-26 36 24 42-18 44 26 36-18 44 20v34z"/></svg>' +
          '</div>' +
          '<div class="night-body">' +
            '<div class="night-top">' +
              '<span class="night-no">Nuit <b>' + (index + 1) + '</b></span>' +
              '<span class="night-date">' + window.escapeHtml(l.date) + '</span>' +
            '</div>' +
            '<h3 class="night-name ' + (isFilled ? '' : 'blank') + '">' +
              (isFilled ? window.escapeHtml(l.name) : 'Aucun hébergement renseigné') +
            '</h3>' +
            '<p class="night-loc">' +
              '<i data-lucide="map-pin"></i> ' + (window.escapeHtml(l.location) || 'Localisation à préciser') +
            '</p>' +
            '<dl class="night-info">' +
              '<div><dt>Arrivée</dt><dd>' + (window.escapeHtml(l.checkin) || '—') + '</dd></div>' +
              '<div><dt>Contact</dt><dd>' + (tel ? '<a href="' + window.escapeHtml(tel) + '">' + window.escapeHtml(l.phone) + '</a>' : '—') + '</dd></div>' +
              '<div class="key"><dt>Accès / Boîte à clés</dt><dd class="' + (l.notes ? 'note' : 'none') + '">' + (window.escapeHtml(l.notes) || 'Aucune consigne saisie') + '</dd></div>' +
            '</dl>' +
            '<div class="night-actions">' +
              (href ? '<a href="' + window.escapeHtml(href) + '" target="_blank" rel="noopener noreferrer" class="btn-ghost sm"><i data-lucide="ticket"></i> Réservation</a>' : '') +
              (isFilled && (l.address || l.location)
                ? '<a href="https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(l.address || l.location) + '" target="_blank" rel="noopener noreferrer" class="btn-aurora sm">📍 Naviguer</a>'
                : '<button type="button" data-open-lodging="' + index + '" class="btn-ghost dashed sm">+ Ajouter les coordonnées</button>') +
              '<button type="button" data-open-lodging="' + index + '" class="btn-quiet">' +
                '<i data-lucide="' + (isFilled ? 'edit-3' : 'plus-circle') + '"></i> ' + (isFilled ? 'Modifier' : 'Renseigner') +
              '</button>' +
            '</div>' +
            vaultBtns +
          '</div>' +
        '</article>'
      );
    }).join('');
    if (window.refreshIcons) window.refreshIcons(container);
  }

  function openLodgingModal(index) {
    var lodgings = getLodgings();
    var l = lodgings[index];
    if (!l) return;
    var set = function (id, val) { var el = document.getElementById(id); if (el) el.value = val || ''; };
    set('editLodgingIndex', String(index));
    var ttl = document.getElementById('modalLodgingTitle');
    if (ttl) ttl.textContent = l.date + ' — ' + l.location;
    set('editLodgingName', l.name);
    set('editLodgingLocation', l.location);
    set('editLodgingCheckin', l.checkin);
    set('editLodgingAddress', l.address);
    set('editLodgingPhone', l.phone);
    set('editLodgingNotes', l.notes);
    set('editLodgingUrl', l.booking_url);
    if (window.openModalEl) window.openModalEl('lodgingModal');
  }

  function closeLodgingModal() {
    if (window.closeModalEl) window.closeModalEl('lodgingModal');
  }

  function saveLodgingData(e) {
    if (e && e.preventDefault) e.preventDefault();
    var index = parseInt(document.getElementById('editLodgingIndex')?.value || '', 10);
    if (isNaN(index) || index < 0 || index >= BLANK_LODGINGS.length) return;

    var rawUrl = (document.getElementById('editLodgingUrl')?.value || '').trim();
    if (rawUrl && !window.safeHttpUrl(rawUrl)) {
      alert('Lien de réservation invalide (utilisez https://...).');
      return;
    }

    var lodgings = getLodgings();
    var prev = lodgings[index];
    var updated = {
      night: index + 1,
      date: prev.date,
      name: (document.getElementById('editLodgingName')?.value || '').trim(),
      location: (document.getElementById('editLodgingLocation')?.value || '').trim() || BLANK_LODGINGS[index].location,
      checkin: (document.getElementById('editLodgingCheckin')?.value || '').trim() || BLANK_LODGINGS[index].checkin,
      address: (document.getElementById('editLodgingAddress')?.value || '').trim(),
      phone: (document.getElementById('editLodgingPhone')?.value || '').trim(),
      notes: (document.getElementById('editLodgingNotes')?.value || '').trim(),
      booking_url: rawUrl ? window.safeHttpUrl(rawUrl) : ''
    };
    lodgings[index] = updated;
    var mapRelevantChanged = (prev.name !== updated.name || prev.location !== updated.location);

    window.safeJsonSet(LODGINGS_KEY, lodgings);
    closeLodgingModal();
    renderLodgings();
    refreshLinkedLodgingViews(mapRelevantChanged);
    if (window.notifyLocalSync) window.notifyLocalSync('lodgings');
    if (window.queueSyncOp) {
      window.queueSyncOp('lodgings', 'upsert', updated.night, {
        night: updated.night,
        date_label: updated.date,
        name: updated.name,
        location: updated.location,
        checkin: updated.checkin,
        address: updated.address,
        phone: updated.phone,
        notes: updated.notes,
        booking_url: updated.booking_url,
        updated_at: new Date().toISOString()
      });
    }
    if (window.showToast) window.showToast({ bold: 'Nuit ' + updated.night, text: 'enregistrée ✓' });
  }

  function clearAllLodgings() {
    if (!confirm("Voulez-vous réinitialiser toutes les fiches d'hébergement à blanc ?")) return;
    var clean = normalizeLodgings([]);
    window.safeJsonSet(LODGINGS_KEY, clean);
    renderLodgings();
    refreshLinkedLodgingViews(true);
    if (window.notifyLocalSync) window.notifyLocalSync('lodgings');
    if (window.queueSyncOp) {
      clean.forEach(function (l) {
        window.queueSyncOp('lodgings', 'upsert', l.night, {
          night: l.night,
          date_label: l.date,
          name: '',
          location: l.location,
          checkin: l.checkin, // cohérent avec les valeurs par défaut locales
          address: '',
          phone: '',
          notes: '',
          booking_url: '',
          updated_at: new Date().toISOString()
        });
      });
    }
  }

  function wire() {
    document.getElementById('clearAllLodgingsBtn')?.addEventListener('click', clearAllLodgings);
    document.getElementById('lodgingForm')?.addEventListener('submit', saveLodgingData);
    document.getElementById('closeLodgingModalBtn')?.addEventListener('click', closeLodgingModal);
    document.getElementById('cancelLodgingModalBtn')?.addEventListener('click', closeLodgingModal);
    if (window.wireModal) window.wireModal('lodgingModal', closeLodgingModal);

    var container = document.getElementById('lodging-cards-container');
    if (container) {
      container.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-open-lodging]');
        if (btn) { openLodgingModal(Number(btn.dataset.openLodging)); return; }
        var vBtn = e.target.closest('[data-open-vault-doc]');
        if (vBtn && typeof window.openVaultDocFromOutside === 'function') {
          window.openVaultDocFromOutside(vBtn.dataset.openVaultDoc);
        }
      });
    }
    renderLodgings();
  }

  window.normalizeLodgings = normalizeLodgings;
  window.getLodgings = getLodgings;
  window.getLodgingByNight = getLodgingByNight;
  window.isNightStep = isNightStep;
  window.getStepDisplayName = getStepDisplayName;
  window.getStepDisplayZone = getStepDisplayZone;
  window.refreshLinkedLodgingViews = refreshLinkedLodgingViews;
  window.renderLodgings = renderLodgings;
  window.openLodgingModal = openLodgingModal;
  window.closeLodgingModal = closeLodgingModal;
  wire();
})();

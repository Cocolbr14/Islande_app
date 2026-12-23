// =========================================================================
// MODULE BUDGET (table iceland_budget : 1 ligne = 1 dépense + outbox)
// - Aucun montant personnel codé en dur (données chargées depuis Supabase)
// - Répartition 50/50 exacte entre Voyageur 1 et Voyageur 2
// =========================================================================
(function () {
  'use strict';

  var BUDGET_KEY = "iceland_budget_rows_v2";
  var BUDGET_PEOPLE = 2;

  var BUDGET_CATS = {
    transport:   { label: "Transport",   emoji: "✈️" },
    hebergement: { label: "Hébergement", emoji: "🌙" },
    activite:    { label: "Activités",   emoji: "🎟️" },
    voiture:     { label: "Voiture",     emoji: "🚗" },
    nourriture:  { label: "Nourriture",  emoji: "🍽️" },
    autre:       { label: "Autre",       emoji: "🧾" }
  };
  var VALID_CATS = new Set(Object.keys(BUDGET_CATS));

  var BUDGET_FALLBACK_ZONES = {
    1: "Zone Selfoss",
    2: "Zone Vík í Mýrdal",
    3: "Zone Skaftafell / Hof",
    4: "Zone Jökulsárlón / Glaciers",
    5: "Zone Hella / Repli Ouest",
    6: "Zone Flúðir / Cercle d'Or",
    7: "Zone Aéroport Keflavík"
  };

  var t1Name = 'Voyageur 1';
  var t2Name = 'Voyageur 2';
  var budgetFilter = 'all';
  var amountDebounceTimers = {};

  var eur = function (n) { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(n || 0); };
  var pct = function (part, total) { return total > 0 ? (part / total) * 100 : 0; };

  function sanitizeAmount(v) {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    var n = window.parseDecimal ? window.parseDecimal(v) : Number(String(v).replace(',', '.'));
    return (Number.isFinite(n) && n >= 0) ? Math.round(n * 100) / 100 : null;
  }

  function sanitizeNight(v) {
    var n = Number(v);
    return (Number.isInteger(n) && n >= 1 && n <= 7) ? n : null;
  }

  function normalizeItem(item, idx) {
    if (!item || typeof item !== 'object') return null;
    var cat = VALID_CATS.has(item.cat) ? item.cat : 'autre';
    var pc = Boolean(item.paidCorentin ?? item.paid_corentin);
    var pa = Boolean(item.paidAmandine ?? item.paid_amandine);
    return {
      id: String(item.id || window.uid('b')),
      name: String(item.name || 'Dépense').trim() || 'Dépense',
      amount: sanitizeAmount(item.amount),
      cat: cat,
      phase: item.phase === 'place' ? 'place' : 'avant',
      booked: Boolean(item.booked),
      paidCorentin: pc,
      paidAmandine: pa,
      night: sanitizeNight(item.night),
      positionOrder: Number.isFinite(Number(item.positionOrder ?? item.position_order)) ? Number(item.positionOrder ?? item.position_order) : (idx || 0),
      deleted: Boolean(item.deleted)
    };
  }

  function toDbRow(item) {
    return {
      id: item.id,
      name: item.name,
      amount: item.amount,
      cat: item.cat,
      phase: item.phase,
      booked: item.booked,
      paid_corentin: item.paidCorentin,
      paid_amandine: item.paidAmandine,
      night: item.night,
      position_order: item.positionOrder || 0,
      deleted: Boolean(item.deleted),
      updated_at: new Date().toISOString()
    };
  }

  function getBudget() {
    var raw = window.safeJsonGet(BUDGET_KEY, []);
    if (!Array.isArray(raw)) return [];
    return raw.map(normalizeItem).filter(function (i) { return i && !i.deleted; });
  }

  function saveBudgetLocal(list) {
    window.safeJsonSet(BUDGET_KEY, list);
    if (window.notifyLocalSync) window.notifyLocalSync('budget');
  }

  window.applyTripConfigToBudget = function (cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    t1Name = String(cfg.traveler1_name || 'Voyageur 1').trim() || 'Voyageur 1';
    t2Name = String(cfg.traveler2_name || 'Voyageur 2').trim() || 'Voyageur 2';

    var set = function (id, txt) { var el = document.getElementById(id); if (el) el.textContent = txt; };
    set('bdPairLabel', t1Name + ' & ' + t2Name);
    set('bdBadgeT1', t1Name.charAt(0).toUpperCase());
    set('bdBadgeT2', t2Name.charAt(0).toUpperCase());
    set('bdLabelT1', 'Payé par ' + t1Name);
    set('bdLabelT2', 'Payé par ' + t2Name);
    set('bdFilterCorentin', t1Name);
    set('bdFilterAmandine', t2Name);
    set('bdOptT1', 'Payé par ' + t1Name);
    set('bdOptT2', 'Payé par ' + t2Name);
    renderBudget();
  };

  window.applyBudgetRowsFromCloud = function (rows) {
    if (!Array.isArray(rows)) return;
    var pending = window.getPendingDomainOps ? window.getPendingDomainOps('budget') : { upserts: new Map(), deletes: new Set() };
    var localList = window.safeJsonGet(BUDGET_KEY, []);
    var localById = new Map((Array.isArray(localList) ? localList : []).map(function (i) { return [String(i.id), normalizeItem(i)]; }));

    var merged = [];
    var seen = new Set();

    rows.forEach(function (r, idx) {
      var id = String(r.id);
      if (pending.deletes.has(id)) return;
      seen.add(id);
      if (pending.upserts.has(id) && localById.has(id)) {
        var loc = localById.get(id);
        if (loc && !loc.deleted) merged.push(loc);
        return;
      }
      var norm = normalizeItem(r, idx + 1);
      if (norm && !norm.deleted) merged.push(norm);
    });

    pending.upserts.forEach(function (entry, id) {
      if (seen.has(id) || pending.deletes.has(id)) return;
      var loc = localById.get(id);
      if (loc && !loc.deleted) merged.push(loc);
    });

    merged.sort(function (a, b) {
      if (a.phase !== b.phase) return a.phase.localeCompare(b.phase);
      if ((a.positionOrder || 0) !== (b.positionOrder || 0)) return (a.positionOrder || 0) - (b.positionOrder || 0);
      return a.id.localeCompare(b.id);
    });

    var nextJson = JSON.stringify(merged);
    if (localStorage.getItem(BUDGET_KEY) === nextJson) return;
    window.safeJsonSet(BUDGET_KEY, merged);
    renderBudgetSummary(merged);
    if (!window.isEditingElement('#bdList')) renderBudgetList(merged);
  };

  function getLodgingInfo(nightNum) {
    var n = sanitizeNight(nightNum);
    if (!n) return null;
    if (typeof window.getLodgingByNight === 'function') return window.getLodgingByNight(n);
    return { night: n, name: '', location: BUDGET_FALLBACK_ZONES[n] || '' };
  }

  function resolveDisplay(item) {
    var night = sanitizeNight(item.night); // STRICTEMENT item.night (aucune regex sur le nom)
    if (!night) return { night: null, title: item.name, zone: '' };
    var lodg = getLodgingInfo(night);
    var hotelName = lodg && lodg.name ? lodg.name.trim() : '';
    var zone = (lodg && lodg.location ? lodg.location.trim() : '') || BUDGET_FALLBACK_ZONES[night] || '';
    if (hotelName) return { night: night, title: 'Nuit ' + night + ' · ' + hotelName, zone: zone };
    return { night: night, title: zone ? ('Nuit ' + night + ' · ' + zone) : item.name, zone: zone };
  }

  function totals(list) {
    var t = {
      total: 0, paid: 0, booked: 0, todo: 0, missing: 0, avant: 0, place: 0,
      paidCorentin: 0, paidAmandine: 0, countCorentin: 0, countAmandine: 0, cats: {}
    };
    list.forEach(function (i) {
      var a = (i.amount === null || i.amount === undefined) ? 0 : Number(i.amount);
      if (!Number.isFinite(a)) a = 0;
      if (i.amount === null || i.amount === undefined) t.missing++;
      t.total += a;

      if (i.paidCorentin && i.paidAmandine) {
        t.paid += a; t.paidCorentin += a / 2; t.paidAmandine += a / 2;
        t.countCorentin++; t.countAmandine++;
      } else if (i.paidCorentin) {
        t.paid += a; t.paidCorentin += a; t.countCorentin++;
      } else if (i.paidAmandine) {
        t.paid += a; t.paidAmandine += a; t.countAmandine++;
      } else if (i.booked) {
        t.booked += a;
      } else {
        t.todo += a;
      }
      t[i.phase === 'place' ? 'place' : 'avant'] += a;
      t.cats[i.cat] = (t.cats[i.cat] || 0) + a;
    });
    return t;
  }

  function renderBudgetSummary(list) {
    var t = totals(list);
    var set = function (id, txt) { var el = document.getElementById(id); if (el) el.textContent = txt; };
    var pp = function (n) { return eur(n / BUDGET_PEOPLE) + ' / pers.'; };

    set('bdTotal', eur(t.total));
    set('bdPerPerson', eur(t.total / BUDGET_PEOPLE));
    set('bdPaid', eur(t.paid));     set('bdPaidPP', pp(t.paid));
    set('bdBooked', eur(t.booked)); set('bdBookedPP', pp(t.booked));
    set('bdTodo', eur(t.todo));     set('bdTodoPP', pp(t.todo));
    set('bdPhaseAvant', eur(t.avant));
    set('bdPhasePlace', eur(t.place));
    set('bdDonutTotal', eur(t.total));

    set('bdPaidCorentin', eur(t.paidCorentin));
    set('bdPaidAmandine', eur(t.paidAmandine));
    set('bdCountCorentin', t.countCorentin <= 1 ? (t.countCorentin + ' dépense payée') : (t.countCorentin + ' dépenses payées'));
    set('bdCountAmandine', t.countAmandine <= 1 ? (t.countAmandine + ' dépense payée') : (t.countAmandine + ' dépenses payées'));

    var banner = document.getElementById('bdBalanceBanner');
    var balText = document.getElementById('bdBalanceText');
    var balSub = document.getElementById('bdBalanceSub');
    var diff = Math.abs(t.paidCorentin - t.paidAmandine) / 2;

    if (banner && balText && balSub) {
      banner.classList.remove('even', 'owe-corentin', 'owe-amandine');
      balText.textContent = '';
      if (diff < 0.01) {
        banner.classList.add('even');
        balText.textContent = 'Comptes équilibrés · 0,00 €';
        balSub.textContent = t.paid > 0
          ? ('Chacun a réglé sa moitié (' + eur(t.paid / 2) + ') sur les ' + eur(t.paid) + ' déjà payés.')
          : "Aucune dépense payée enregistrée pour l'instant.";
      } else {
        var whoOwes = t.paidCorentin > t.paidAmandine ? t2Name : t1Name;
        var toWhom = t.paidCorentin > t.paidAmandine ? t1Name : t2Name;
        banner.classList.add(t.paidCorentin > t.paidAmandine ? 'owe-corentin' : 'owe-amandine');
        balText.appendChild(document.createTextNode(whoOwes + ' doit '));
        var bAmt = document.createElement('b');
        bAmt.textContent = eur(diff);
        balText.appendChild(bAmt);
        balText.appendChild(document.createTextNode(' à ' + toWhom));
        balSub.textContent = 'Sur ' + eur(t.paid) + ' déjà payés (' + eur(t.paid / 2) + ' chacun).';
      }
    }

    var w = function (id, v) { var el = document.getElementById(id); if (el) el.style.width = v + '%'; };
    w('bdStackPaid', pct(t.paid, t.total));
    w('bdStackBooked', pct(t.booked, t.total));
    w('bdStackTodo', pct(t.todo, t.total));

    var miss = document.getElementById('bdMissing');
    if (miss) {
      miss.classList.toggle('hidden', t.missing === 0);
      miss.textContent = t.missing === 1
        ? '1 ligne sans montant : le total est incomplet.'
        : (t.missing + ' lignes sans montant : le total est incomplet.');
    }

    var catColors = { transport: '#7cc4ff', hebergement: '#a290ff', activite: '#ff7ab0', voiture: '#ffcf6b', nourriture: '#ff9a5c', autre: '#b4c4da' };
    var entries = Object.keys(BUDGET_CATS).map(function (k) { return { k: k, v: t.cats[k] || 0 }; }).filter(function (e) { return e.v > 0; }).sort(function (a, b) { return b.v - a.v; });
    var donut = document.getElementById('bdDonut');
    if (donut) {
      var acc = 0;
      var stops = entries.map(function (e) {
        var from = acc;
        acc += pct(e.v, t.total);
        return catColors[e.k] + ' ' + from + '% ' + acc + '%';
      });
      donut.style.setProperty('--bd-conic', stops.length ? ('conic-gradient(' + stops.join(',') + ')') : 'rgba(255,255,255,.08)');
    }
    var legend = document.getElementById('bdCatLegend');
    if (legend) {
      legend.innerHTML = entries.length ? entries.map(function (e) {
        var c = BUDGET_CATS[e.k];
        return '<div class="bd-leg bd-cat-' + e.k + '"><i></i><span>' + c.emoji + ' ' + c.label + '</span><b>' + eur(e.v) + '</b><em>' + Math.round(pct(e.v, t.total)) + '%</em></div>';
      }).join('') : '<p class="bd-note">Aucune dépense enregistrée.</p>';
    }
  }

  function updateGroupSubtotals(list) {
    ['avant', 'place'].forEach(function (phaseKey) {
      var el = document.querySelector('[data-bd-subtotal="' + phaseKey + '"]');
      if (!el) return;
      var sub = list.filter(function (i) { return (i.phase === 'place' ? 'place' : 'avant') === phaseKey && matchesFilter(i); })
                    .reduce(function (s, i) { return s + (Number(i.amount) || 0); }, 0);
      el.textContent = eur(sub);
    });
  }

  function matchesFilter(item) {
    var phase = item.phase === 'place' ? 'place' : 'avant';
    if (budgetFilter === 'avant') return phase === 'avant';
    if (budgetFilter === 'place') return phase === 'place';
    if (budgetFilter === 'corentin') return item.paidCorentin;
    if (budgetFilter === 'amandine') return item.paidAmandine;
    if (budgetFilter === 'unpaid') return !item.paidCorentin && !item.paidAmandine;
    return true;
  }

  function rowHtml(i) {
    var c = BUDGET_CATS[i.cat] || BUDGET_CATS.autre;
    var isPlace = i.phase === 'place';
    var isBoth = i.paidCorentin && i.paidAmandine;
    var resolved = resolveDisplay(i);
    var safeId = window.escapeHtml(i.id);
    var st = isBoth ? 'st-both' : (i.paidCorentin ? 'st-corentin' : (i.paidAmandine ? 'st-amandine' : (i.booked ? 'st-booked' : 'st-todo')));
    var amountVal = (i.amount === null || i.amount === undefined) ? '' : String(i.amount);

    var nameCtrl = resolved.night
      ? '<button type="button" class="bd-name bd-name-linked" data-bd-open-night="' + (resolved.night - 1) + '" title="Modifier l\'hébergement Nuit ' + resolved.night + '">' + window.escapeHtml(resolved.title) + '</button>'
      : '<input class="bd-name" type="text" value="' + window.escapeHtml(resolved.title) + '" data-bd-name="' + safeId + '" aria-label="Nom de la dépense" />';

    return (
      '<div class="bd-row ' + st + ' bd-cat-' + i.cat + '">' +
        '<button type="button" class="bd-ico" data-bd-cat="' + safeId + '" title="Changer la catégorie" aria-label="Catégorie : ' + c.label + '">' + c.emoji + '</button>' +
        '<div class="bd-main">' +
          nameCtrl +
          '<div class="bd-subline">' +
            '<button type="button" class="bd-tag" data-bd-phase="' + safeId + '" title="Basculer avant / sur place">' + (isPlace ? '📍 Sur place' : '🧳 Avant') + ' · ' + c.label + '</button>' +
            (resolved.zone ? '<button type="button" class="bd-zone-pill" data-bd-open-night="' + (resolved.night - 1) + '">📍 ' + window.escapeHtml(resolved.zone) + '</button>' : '') +
            (isBoth ? '<span class="bd-settled-badge">✓ 50/50</span>' : '') +
          '</div>' +
        '</div>' +
        '<label class="bd-price">' +
          '<input type="number" step="0.01" min="0" inputmode="decimal" value="' + window.escapeHtml(amountVal) + '" placeholder="—" data-bd-amount="' + safeId + '" aria-label="Montant en euros" />' +
          '<span>€</span>' +
        '</label>' +
        '<div class="bd-actions">' +
          '<div class="bd-pills">' +
            '<button type="button" class="bd-pill ' + (i.booked ? 'on booked' : '') + '" aria-pressed="' + i.booked + '" data-bd-booked="' + safeId + '">' +
              '<span class="bd-chk">' + (i.booked ? '✓' : '') + '</span> Réservé' +
            '</button>' +
            '<button type="button" class="bd-pill ' + (i.paidCorentin ? 'on corentin' : '') + '" aria-pressed="' + i.paidCorentin + '" data-bd-payer="corentin" data-bd-id="' + safeId + '">' +
              '<span class="bd-chk">' + (i.paidCorentin ? '✓' : '') + '</span> ' + window.escapeHtml(t1Name) +
            '</button>' +
            '<button type="button" class="bd-pill ' + (i.paidAmandine ? 'on amandine' : '') + '" aria-pressed="' + i.paidAmandine + '" data-bd-payer="amandine" data-bd-id="' + safeId + '">' +
              '<span class="bd-chk">' + (i.paidAmandine ? '✓' : '') + '</span> ' + window.escapeHtml(t2Name) +
            '</button>' +
          '</div>' +
          '<button type="button" class="btn-quiet danger bd-del" data-bd-del="' + safeId + '" aria-label="Supprimer"><i data-lucide="trash-2"></i></button>' +
        '</div>' +
      '</div>'
    );
  }

  function renderBudgetList(list) {
    var el = document.getElementById('bdList');
    if (!el) return;
    var groups = [
      { key: 'avant', title: '🧳 Avant le voyage' },
      { key: 'place', title: '📍 Sur place' }
    ].filter(function (g) {
      return (budgetFilter !== 'avant' && budgetFilter !== 'place') ? true : budgetFilter === g.key;
    });

    el.innerHTML = groups.map(function (g) {
      var rows = list.filter(function (i) { return (i.phase === 'place' ? 'place' : 'avant') === g.key; }).filter(matchesFilter);
      var sub = rows.reduce(function (s, i) { return s + (Number(i.amount) || 0); }, 0);
      return (
        '<div class="bd-group">' +
          '<div class="bd-group-head"><span>' + g.title + '</span><b data-bd-subtotal="' + g.key + '">' + eur(sub) + '</b></div>' +
          (rows.length ? rows.map(rowHtml).join('') : '<p class="bd-note">Aucune dépense dans ce filtre.</p>') +
        '</div>'
      );
    }).join('');
    if (window.refreshIcons) window.refreshIcons(el);
  }

  function renderBudget() {
    var list = getBudget();
    renderBudgetSummary(list);
    renderBudgetList(list);
    document.querySelectorAll('[data-bd-filter]').forEach(function (btn) {
      btn.classList.toggle('on', btn.dataset.bdFilter === budgetFilter);
    });
  }

  function updateItem(id, fn, rerenderList, debounceQueue) {
    var list = getBudget();
    var item = list.find(function (i) { return String(i.id) === String(id); });
    if (!item) return;
    fn(item);
    saveBudgetLocal(list);
    renderBudgetSummary(list);
    if (rerenderList !== false) renderBudgetList(list);
    else updateGroupSubtotals(list);

    var send = function () {
      if (window.queueSyncOp) window.queueSyncOp('budget', 'upsert', item.id, toDbRow(item));
    };
    if (debounceQueue) {
      clearTimeout(amountDebounceTimers[id]);
      amountDebounceTimers[id] = setTimeout(send, 380);
    } else {
      send();
    }
  }

  function handleAdd(e) {
    e.preventDefault();
    var nameEl = document.getElementById('bdNewName');
    var amtEl = document.getElementById('bdNewAmount');
    var catEl = document.getElementById('bdNewCat');
    var phaseEl = document.getElementById('bdNewPhase');
    var paidByEl = document.getElementById('bdNewPaidBy');
    if (!nameEl || !catEl || !phaseEl) return;

    var name = nameEl.value.trim();
    if (!name) { nameEl.focus(); return; }
    var paidBy = paidByEl ? paidByEl.value : '';
    var pc = paidBy === 'corentin' || paidBy === 'both';
    var pa = paidBy === 'amandine' || paidBy === 'both';
    var phase = phaseEl.value === 'place' ? 'place' : 'avant';
    var list = getBudget();
    var item = normalizeItem({
      id: window.uid('b'),
      name: name,
      amount: amtEl ? sanitizeAmount(amtEl.value) : null,
      cat: catEl.value,
      phase: phase,
      booked: Boolean((pc || pa) && phase !== 'place'),
      paidCorentin: pc,
      paidAmandine: pa,
      night: null,
      positionOrder: list.length + 1
    });
    list.push(item);
    saveBudgetLocal(list);
    if (window.queueSyncOp) window.queueSyncOp('budget', 'upsert', item.id, toDbRow(item));

    nameEl.value = '';
    if (amtEl) amtEl.value = '';
    if (paidByEl) paidByEl.value = '';
    renderBudgetSummary(list);
    renderBudgetList(list);
  }

  function wire() {
    var catSel = document.getElementById('bdNewCat');
    if (catSel) {
      catSel.innerHTML = Object.entries(BUDGET_CATS).map(function (pair) {
        return '<option value="' + pair[0] + '">' + pair[1].emoji + ' ' + pair[1].label + '</option>';
      }).join('');
    }

    document.querySelectorAll('[data-bd-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        budgetFilter = btn.dataset.bdFilter || 'all';
        renderBudget();
      });
    });

    document.getElementById('bdAddForm')?.addEventListener('submit', handleAdd);

    document.getElementById('bdResetBtn')?.addEventListener('click', function () {
      if (!confirm('Recharger les dépenses depuis le serveur ? Les ajouts locaux non envoyés seront effacés.')) return;
      if (typeof window.syncFromSupabase === 'function') window.syncFromSupabase(false);
    });

    var bdList = document.getElementById('bdList');
    if (bdList) {
      bdList.addEventListener('click', function (e) {
        var openNight = e.target.closest('[data-bd-open-night]');
        if (openNight && typeof window.openLodgingModal === 'function') {
          window.openLodgingModal(Number(openNight.dataset.bdOpenNight));
          return;
        }
        var catBtn = e.target.closest('[data-bd-cat]');
        if (catBtn) {
          var keys = Object.keys(BUDGET_CATS);
          updateItem(catBtn.dataset.bdCat, function (i) { i.cat = keys[(keys.indexOf(i.cat) + 1) % keys.length]; }, true, false);
          return;
        }
        var phaseBtn = e.target.closest('[data-bd-phase]');
        if (phaseBtn) {
          updateItem(phaseBtn.dataset.bdPhase, function (i) { i.phase = i.phase === 'place' ? 'avant' : 'place'; }, true, false);
          return;
        }
        var bookedBtn = e.target.closest('[data-bd-booked]');
        if (bookedBtn) {
          updateItem(bookedBtn.dataset.bdBooked, function (i) { i.booked = !i.booked; }, true, false);
          return;
        }
        var payerBtn = e.target.closest('[data-bd-payer]');
        if (payerBtn) {
          var who = payerBtn.dataset.bdPayer;
          updateItem(payerBtn.dataset.bdId, function (i) {
            if (who === 'corentin') i.paidCorentin = !i.paidCorentin;
            else if (who === 'amandine') i.paidAmandine = !i.paidAmandine;
            if ((i.paidCorentin || i.paidAmandine) && i.phase !== 'place') i.booked = true;
          }, true, false);
          return;
        }
        var delBtn = e.target.closest('[data-bd-del]');
        if (delBtn) {
          var id = delBtn.dataset.bdDel;
          var list = getBudget();
          var target = list.find(function (i) { return String(i.id) === String(id); });
          if (!target) return;
          if (!confirm('Supprimer « ' + resolveDisplay(target).title + ' » ?')) return;
          var next = list.filter(function (i) { return String(i.id) !== String(id); });
          saveBudgetLocal(next);
          if (window.queueSyncOp) window.queueSyncOp('budget', 'delete', id, null);
          renderBudgetSummary(next);
          renderBudgetList(next);
        }
      });

      bdList.addEventListener('input', function (e) {
        var amt = e.target.closest('[data-bd-amount]');
        if (amt) {
          updateItem(amt.dataset.bdAmount, function (i) { i.amount = sanitizeAmount(amt.value); }, false, true);
        }
      });

      bdList.addEventListener('change', function (e) {
        var nameInp = e.target.closest('[data-bd-name]');
        if (nameInp) {
          var v = nameInp.value.trim();
          if (v) updateItem(nameInp.dataset.bdName, function (i) { i.name = v; }, true, false);
        }
      });
    }

    var cachedCfg = window.getTripConfig ? window.getTripConfig() : null;
    if (cachedCfg) window.applyTripConfigToBudget(cachedCfg);
    renderBudget();
  }

  window.getBudget = getBudget;
  window.renderBudget = renderBudget;
  wire();
})();

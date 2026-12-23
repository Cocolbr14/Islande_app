// =========================================================================
// MODULE VALISES (outbox hors-ligne) + CHECKLIST DOCUMENTS + EXPORT SÛR
// =========================================================================
(function () {
  'use strict';

  var LUGGAGE_KEY = "iceland_luggage_v3";
  var DOCS_KEY = "iceland_docs_checklist_v1";
  var DEFAULT_DOCS = [
    "Passeports / cartes d'identité",
    "Permis de conduire",
    "Cartes bancaires",
    "Réservation voiture",
    "Réservations hôtels / vols",
    "Assurance voyage",
    "Chargeurs & adaptateur prise"
  ];
  var activeBag = 'bag1';
  var fmtKg = function (n) { return (Number.isFinite(Number(n)) ? Math.max(0, Number(n)) : 0).toFixed(1).replace('.', ','); };

  function getStoredLuggage() {
    var raw = window.safeJsonGet(LUGGAGE_KEY, null);
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      return {
        bag1: Array.isArray(raw.bag1) ? raw.bag1 : [],
        bag2: Array.isArray(raw.bag2) ? raw.bag2 : []
      };
    }
    return { bag1: [], bag2: [] };
  }

  function saveLuggageLocal(data) {
    window.safeJsonSet(LUGGAGE_KEY, data);
    if (window.notifyLocalSync) window.notifyLocalSync('luggage');
    renderLuggage();
  }

  function switchBagTab(bagKey) {
    activeBag = bagKey === 'bag2' ? 'bag2' : 'bag1';
    var b1 = document.getElementById("btnTabBag1");
    var b2 = document.getElementById("btnTabBag2");
    if (b1) { b1.classList.toggle('on', activeBag === 'bag1'); b1.setAttribute('aria-pressed', String(activeBag === 'bag1')); }
    if (b2) { b2.classList.toggle('on', activeBag === 'bag2'); b2.setAttribute('aria-pressed', String(activeBag === 'bag2')); }
    renderLuggage();
  }

  function renderLuggage() {
    var container = document.getElementById("bag-items-list");
    if (!container) return;
    var data = getStoredLuggage();
    var items = data[activeBag] || [];

    var totalWeight = items.reduce(function (sum, item) {
      var w = Number(item && item.weight);
      return sum + (Number.isFinite(w) && w >= 0 ? w : 0);
    }, 0);
    var checkedCount = items.filter(function (i) { return Boolean(i && i.checked); }).length;

    var lbl = document.getElementById("currentBagLabel");
    if (lbl) lbl.textContent = (activeBag === 'bag1') ? "Valise 1 (Principale)" : "Valise 2 (Secondaire)";

    var weightDisplay = document.getElementById("currentBagWeightDisplay");
    if (weightDisplay) weightDisplay.textContent = fmtKg(totalWeight) + ' / 23,0 kg';

    var progressBar = document.getElementById("currentBagProgressBar");
    var remainingDisplay = document.getElementById("currentBagRemaining");
    var pct = Math.min(100, Math.round((totalWeight / 23) * 100));

    if (progressBar) progressBar.style.width = pct + '%';

    if (totalWeight > 23) {
      if (progressBar) progressBar.className = "gbar over";
      if (weightDisplay) weightDisplay.className = "gauge-weight over";
      if (remainingDisplay) {
        remainingDisplay.textContent = '';
        var spanOver = document.createElement('span');
        spanOver.className = 'over-msg';
        spanOver.textContent = '⚠️ Surcharge : +' + fmtKg(totalWeight - 23) + ' kg au-delà de 23,0 kg !';
        remainingDisplay.appendChild(spanOver);
      }
    } else {
      if (progressBar) progressBar.className = totalWeight >= 21 ? "gbar warn" : "gbar";
      if (weightDisplay) weightDisplay.className = totalWeight >= 21 ? "gauge-weight warn" : "gauge-weight";
      if (remainingDisplay) {
        remainingDisplay.textContent = 'Reste disponible : ' + fmtKg(23 - totalWeight) + ' kg';
      }
    }

    var ratioEl = document.getElementById("currentBagCheckRatio");
    if (ratioEl) ratioEl.textContent = checkedCount + '/' + items.length + ' coché(s)';

    if (!items.length) {
      container.innerHTML = '<div class="empty-note">Cette valise est vide. Ajoute tes affaires ci-dessous.</div>';
      return;
    }

    container.innerHTML = items.map(function (item) {
      var safeId = window.escapeHtml(item.id);
      var w = Number(item.weight);
      return (
        '<div class="check-row ' + (item.checked ? 'done' : '') + '">' +
          '<label class="check-main">' +
            '<input type="checkbox" data-bag-toggle="' + safeId + '"' + (item.checked ? ' checked' : '') + ' />' +
            '<span class="check-name">' + window.escapeHtml(item.name) + '</span>' +
          '</label>' +
          '<div class="check-side">' +
            '<span class="kg-tag">' + fmtKg(w) + ' kg</span>' +
            '<button type="button" data-bag-del="' + safeId + '" title="Supprimer" aria-label="Supprimer" class="del">' +
              '<i data-lucide="trash-2"></i>' +
            '</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');
    if (window.refreshIcons) window.refreshIcons(container);
  }

  function addBagItem(e) {
    if (e && e.preventDefault) e.preventDefault();
    var nameInput = document.getElementById("newItemName");
    var weightInput = document.getElementById("newItemWeight");
    if (!nameInput) return;
    var name = nameInput.value.trim();
    if (!name) { nameInput.focus(); return; }

    var parsedW = weightInput ? window.parseDecimal(weightInput.value) : 0;
    var weight = (Number.isFinite(parsedW) && parsedW >= 0) ? Math.round(parsedW * 100) / 100 : 0;

    var newItem = {
      id: window.uid('item'),
      name: name,
      weight: weight,
      checked: false
    };

    var data = getStoredLuggage();
    data[activeBag].push(newItem);
    saveLuggageLocal(data);

    nameInput.value = "";
    if (weightInput) weightInput.value = "";
    nameInput.focus();

    if (window.queueSyncOp) {
      window.queueSyncOp('luggage', 'upsert', newItem.id, {
        id: newItem.id,
        bag_id: activeBag,
        name: newItem.name,
        weight: newItem.weight,
        is_checked: false,
        updated_at: new Date().toISOString()
      });
    }
  }

  function toggleBagItemCheck(itemId) {
    var data = getStoredLuggage();
    var item = (data[activeBag] || []).find(function (i) { return String(i.id) === String(itemId); });
    if (!item) return;
    item.checked = !item.checked;
    saveLuggageLocal(data);

    if (window.queueSyncOp) {
      window.queueSyncOp('luggage', 'upsert', item.id, {
        id: item.id,
        bag_id: activeBag,
        name: item.name,
        weight: Number.isFinite(Number(item.weight)) ? Math.max(0, Number(item.weight)) : 0,
        is_checked: item.checked,
        updated_at: new Date().toISOString()
      });
    }
  }

  function removeBagItem(itemId) {
    var data = getStoredLuggage();
    data[activeBag] = (data[activeBag] || []).filter(function (i) { return String(i.id) !== String(itemId); });
    saveLuggageLocal(data);
    if (window.queueSyncOp) window.queueSyncOp('luggage', 'delete', itemId, null);
  }

  function clearCurrentBag() {
    var label = activeBag === 'bag1' ? 'Valise 1' : 'Valise 2';
    if (!confirm('Voulez-vous vider tous les éléments de la ' + label + ' ?')) return;
    var data = getStoredLuggage();
    var deletedIds = (data[activeBag] || []).map(function (i) { return i.id; });
    data[activeBag] = [];
    saveLuggageLocal(data);
    if (window.queueSyncOp) {
      deletedIds.forEach(function (id) { window.queueSyncOp('luggage', 'delete', id, null); });
    }
  }

  // ---------- Checklist documents locale ----------
  function getDocsChecklist() {
    var stored = window.safeJsonGet(DOCS_KEY, null);
    if (Array.isArray(stored)) return stored;
    return DEFAULT_DOCS.map(function (name, i) { return { id: 'doc_' + i, name: name, checked: false }; });
  }

  function saveDocsChecklist(list) {
    window.safeJsonSet(DOCS_KEY, list);
    renderDocsChecklist();
  }

  function renderDocsChecklist() {
    var container = document.getElementById("docs-checklist-list");
    if (!container) return;
    var list = getDocsChecklist();
    var checkedCount = list.filter(function (d) { return Boolean(d && d.checked); }).length;
    var ratioEl = document.getElementById("docsCheckRatio");
    if (ratioEl) ratioEl.textContent = checkedCount + '/' + list.length;

    container.innerHTML = list.map(function (d) {
      var safeId = window.escapeHtml(d.id);
      return (
        '<label class="check-row ' + (d.checked ? 'done' : '') + '">' +
          '<span class="check-main">' +
            '<input type="checkbox" data-doc-toggle="' + safeId + '"' + (d.checked ? ' checked' : '') + ' />' +
            '<span class="check-name">' + window.escapeHtml(d.name) + '</span>' +
          '</span>' +
          '<button type="button" data-doc-del="' + safeId + '" title="Supprimer" aria-label="Supprimer" class="del">' +
            '<i data-lucide="x"></i>' +
          '</button>' +
        '</label>'
      );
    }).join('');
    if (window.refreshIcons) window.refreshIcons(container);
  }

  function addDocItem(e) {
    if (e && e.preventDefault) e.preventDefault();
    var input = document.getElementById("newDocName");
    if (!input) return;
    var name = input.value.trim();
    if (!name) return;
    var list = getDocsChecklist();
    list.push({ id: window.uid('doc'), name: name, checked: false });
    saveDocsChecklist(list);
    input.value = "";
  }

  function exportAllData() {
    // Exclut explicitement les documents déchiffrés du coffre-fort
    var data = {
      exportedAt: new Date().toISOString(),
      note: "Export hors coffre-fort (utilisez l'export chiffré .ivault dans la section Coffre-fort).",
      steps: typeof window.getSteps === 'function' ? window.getSteps() : [],
      lodgings: typeof window.getLodgings === 'function' ? window.getLodgings() : [],
      meals: typeof window.getMeals === 'function' ? window.getMeals() : {},
      luggage: getStoredLuggage(),
      documents: getDocsChecklist(),
      budget: typeof window.getBudget === 'function' ? window.getBudget() : []
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = 'islande-2027-sauvegarde-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function wire() {
    document.getElementById('btnTabBag1')?.addEventListener('click', function () { switchBagTab('bag1'); });
    document.getElementById('btnTabBag2')?.addEventListener('click', function () { switchBagTab('bag2'); });
    document.getElementById('addBagItemForm')?.addEventListener('submit', addBagItem);
    document.getElementById('clearBagBtn')?.addEventListener('click', clearCurrentBag);

    var bagList = document.getElementById('bag-items-list');
    if (bagList) {
      bagList.addEventListener('change', function (e) {
        var chk = e.target.closest('[data-bag-toggle]');
        if (chk) toggleBagItemCheck(chk.dataset.bagToggle);
      });
      bagList.addEventListener('click', function (e) {
        var del = e.target.closest('[data-bag-del]');
        if (del) removeBagItem(del.dataset.bagDel);
      });
    }

    document.getElementById('addDocItemForm')?.addEventListener('submit', addDocItem);
    var docList = document.getElementById('docs-checklist-list');
    if (docList) {
      docList.addEventListener('change', function (e) {
        var chk = e.target.closest('[data-doc-toggle]');
        if (!chk) return;
        var list = getDocsChecklist();
        var item = list.find(function (d) { return String(d.id) === String(chk.dataset.docToggle); });
        if (item) { item.checked = !item.checked; saveDocsChecklist(list); }
      });
      docList.addEventListener('click', function (e) {
        var del = e.target.closest('[data-doc-del]');
        if (!del) return;
        e.preventDefault();
        e.stopPropagation();
        saveDocsChecklist(getDocsChecklist().filter(function (d) { return String(d.id) !== String(del.dataset.docDel); }));
      });
    }

    document.getElementById('exportDataBtn')?.addEventListener('click', exportAllData);
    document.getElementById('printPlanBtn')?.addEventListener('click', function () { window.print(); });

    renderLuggage();
    renderDocsChecklist();
  }

  window.getStoredLuggage = getStoredLuggage;
  window.renderLuggage = renderLuggage;
  window.switchBagTab = switchBagTab;
  wire();
})();

// =========================================================================
// MODULE MENUS (safeJsonGet, optional chaining, modal accessible, outbox)
// =========================================================================
(function () {
  'use strict';

  var MEALS_KEY = "iceland_meals_data_v1";
  var DEFAULT_MEALS = {
    "2027-01-26": {
      lunch: { title: "Sandwichs sur le pouce", notes: "Courses Selfoss après arrivée" },
      dinner: { title: "Pâtes au logement", notes: "Pâtes, sauce tomate, fromage râpé" }
    },
    "2027-01-27": {
      lunch: { title: "Pique-nique Skógafoss", notes: "Wraps ou sandwichs préparés le matin" },
      dinner: { title: "Restaurant / Burgers à Vík", notes: "Smidjan Brugghus ou Black Crust Pizza" }
    },
    "2027-01-28": {
      lunch: { title: "Encas chaud thermos / Fjaðrárgljúfur", notes: "Nouilles chaudes + barres" },
      dinner: { title: "Poêlée au logement (Skaftafell)", notes: "Riz, poisson, légumes" }
    },
    "2027-01-29": {
      lunch: { title: "Soupe chaude à Jökulsárlón", notes: "Café face à la lagune" },
      dinner: { title: "Dîner chaud près des glaciers", notes: "Plat mijoté ou pâtes" }
    },
    "2027-01-30": {
      lunch: { title: "Hot-dogs islandais (Pylsur)", notes: "Station N1 après la grotte" },
      dinner: { title: "Dîner spécial à Hella", notes: "Restaurant local ou repas au logement" }
    },
    "2027-01-31": {
      lunch: { title: "Déjeuner Geysir Center", notes: "Buffet ou soupe islandaise" },
      dinner: { title: "Dîner après Secret Lagoon", notes: "Friðheimar ou cuisine logement" }
    },
    "2027-02-01": {
      lunch: { title: "Street-food à Reykjavík", notes: "Bæjarins Beztu ou port" },
      dinner: { title: "Dernier dîner près de KEF", notes: "Après restitution du véhicule" }
    }
  };

  function getMeals() {
    var raw = window.safeJsonGet(MEALS_KEY, null);
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
    return JSON.parse(JSON.stringify(DEFAULT_MEALS));
  }

  function openMealModal(dateKey) {
    var meals = getMeals();
    var m = (meals[dateKey] && typeof meals[dateKey] === 'object') ? meals[dateKey] : {};
    var cfg = (typeof window.DAYS_CONFIG !== 'undefined') ? window.DAYS_CONFIG.find(function (d) { return d.key === dateKey; }) : null;

    var dk = document.getElementById('editMealDateKey');
    var ttl = document.getElementById('modalMealTitle');
    if (dk) dk.value = dateKey;
    if (ttl) ttl.textContent = 'Menus : ' + (cfg ? cfg.fullLabel : dateKey);
    var set = function (id, val) { var el = document.getElementById(id); if (el) el.value = val || ''; };
    set('editLunchTitle', m.lunch && m.lunch.title);
    set('editLunchNotes', m.lunch && m.lunch.notes);
    set('editDinnerTitle', m.dinner && m.dinner.title);
    set('editDinnerNotes', m.dinner && m.dinner.notes);

    if (window.openModalEl) window.openModalEl('mealModal');
  }

  function closeMealModal() {
    if (window.closeModalEl) window.closeModalEl('mealModal');
  }

  function saveMealData(e) {
    if (e && e.preventDefault) e.preventDefault();
    var dateKey = document.getElementById('editMealDateKey')?.value;
    if (!dateKey) return;
    var meals = getMeals();
    var cfg = (typeof window.DAYS_CONFIG !== 'undefined') ? window.DAYS_CONFIG.find(function (d) { return d.key === dateKey; }) : null;

    var lunchTitle = (document.getElementById('editLunchTitle')?.value || '').trim();
    var lunchNotes = (document.getElementById('editLunchNotes')?.value || '').trim();
    var dinnerTitle = (document.getElementById('editDinnerTitle')?.value || '').trim();
    var dinnerNotes = (document.getElementById('editDinnerNotes')?.value || '').trim();

    meals[dateKey] = {
      lunch: { title: lunchTitle, notes: lunchNotes },
      dinner: { title: dinnerTitle, notes: dinnerNotes }
    };

    window.safeJsonSet(MEALS_KEY, meals);
    closeMealModal();
    if (typeof window.renderPlacesList === 'function') window.renderPlacesList();
    if (window.notifyLocalSync) window.notifyLocalSync('meals');
    if (window.queueSyncOp) {
      window.queueSyncOp('meals', 'upsert', dateKey, {
        date_key: dateKey,
        date_label: cfg ? cfg.fullLabel : dateKey,
        lunch_title: lunchTitle,
        lunch_notes: lunchNotes,
        dinner_title: dinnerTitle,
        dinner_notes: dinnerNotes,
        updated_at: new Date().toISOString()
      });
    }
    if (window.showToast) window.showToast('Menu enregistré ✓');
  }

  document.getElementById('mealForm')?.addEventListener('submit', saveMealData);
  document.getElementById('closeMealModalBtn')?.addEventListener('click', closeMealModal);
  document.getElementById('cancelMealModalBtn')?.addEventListener('click', closeMealModal);
  if (window.wireModal) window.wireModal('mealModal', closeMealModal);

  window.getMeals = getMeals;
  window.openMealModal = openMealModal;
  window.closeMealModal = closeMealModal;
  window.saveMealData = saveMealData;
})();

// =========================================================================
// CONFIGURATION DES ÉTAPES (générique, synchronisée via outbox Supabase)
// =========================================================================
(function () {
  'use strict';

  var STEPS_KEY = "iceland_custom_steps_v11";

  function calculateDistance(lat1, lon1, lat2, lon2) {
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLon = (lon2 - lon1) * Math.PI / 180;
    var a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c * 1.25);
  }

  var DAYS_CONFIG = [
    { key: "2027-01-26", shortLabel: "26 Jan", fullLabel: "Mardi 26 Janvier", color: "#f59e0b" },
    { key: "2027-01-27", shortLabel: "27 Jan", fullLabel: "Mercredi 27 Janvier", color: "#06b6d4" },
    { key: "2027-01-28", shortLabel: "28 Jan", fullLabel: "Jeudi 28 Janvier", color: "#3b82f6" },
    { key: "2027-01-29", shortLabel: "29 Jan", fullLabel: "Vendredi 29 Janvier", color: "#8b5cf6" },
    { key: "2027-01-30", shortLabel: "30 Jan", fullLabel: "Samedi 30 Janvier", color: "#ec4899" },
    { key: "2027-01-31", shortLabel: "31 Jan", fullLabel: "Dimanche 31 Janvier", color: "#10b981" },
    { key: "2027-02-01", shortLabel: "01 Fév", fullLabel: "Lundi 01 Février", color: "#f43f5e" }
  ];

  // Itinéraire public générique (sans numéro de vol personnel ni horaire privé)
  var INITIAL_STEPS = [
    { id:"j1-1", dateKey:"2027-01-26", dateLabel:"Mardi 26 Janvier", name:"Aéroport Keflavík (KEF)", time:"Matin", lat:63.9850, lng:-22.6056, price:"Inclus", desc:"Arrivée & prise en charge du véhicule 4x4.", img:"./images/keflavik-airport.png" },
    { id:"j1-2", dateKey:"2027-01-26", dateLabel:"Mardi 26 Janvier", name:"Pont entre 2 continents", time:"10h15 - 10h50", lat:63.8684, lng:-22.6755, price:"Gratuit", desc:"Passerelle au-dessus du rift tectonique eurasien / nord-américain.", img:"./images/pont-continents" },
    { id:"j1-3", dateKey:"2027-01-26", dateLabel:"Mardi 26 Janvier", name:"Zone de Gunnuhver", time:"11h10 - 11h50", lat:63.8193, lng:-22.6846, price:"Gratuit", desc:"Fumerolles géothermiques et bassins de boue bouillonnante.", img:"./images/gunnuhver" },
    { id:"j1-4", dateKey:"2027-01-26", dateLabel:"Mardi 26 Janvier", name:"Tunnel Raufarhólshellir", time:"13h30 - 15h00", lat:63.9404, lng:-21.3965, price:"Visite guidée", desc:"Exploration d'un tunnel de lave volcanique.", img:"./images/raufarholshellir" },
    { id:"j1-5", dateKey:"2027-01-26", dateLabel:"Mardi 26 Janvier", name:"Nuitée : Selfoss", time:"Soir - Nuit", lat:63.9377, lng:-20.9995, price:"Selon hébergement", desc:"Ravitaillement Bónus & repos Nuit 1.", img:"./images/selfoss" },

    { id:"j2-1", dateKey:"2027-01-27", dateLabel:"Mercredi 27 Janvier", name:"Seljalandsfoss", time:"10h00 - 11h15", lat:63.6156, lng:-19.9886, price:"Parking payant", desc:"Chute de 60 m (crampons conseillés en hiver).", img:"./images/seljalandsfoss" },
    { id:"j2-2", dateKey:"2027-01-27", dateLabel:"Mercredi 27 Janvier", name:"Gljúfrabúi", time:"11h15 - 12h00", lat:63.6208, lng:-19.9865, price:"Inclus parking", desc:"Cascade encaissée dans sa gorge rocheuse à 500 m.", img:"./images/gljufrabui" },
    { id:"j2-3", dateKey:"2027-01-27", dateLabel:"Mercredi 27 Janvier", name:"Skógafoss", time:"12h45 - 14h00", lat:63.5321, lng:-19.5114, price:"Gratuit", desc:"Mur d'eau de 60 m et escalier panoramique.", img:"./images/skogafoss" },
    { id:"j2-4", dateKey:"2027-01-27", dateLabel:"Mercredi 27 Janvier", name:"Dyrhólaey", time:"14h30 - 15h15", lat:63.4022, lng:-19.1303, price:"Gratuit", desc:"Arche marine et falaises basaltiques.", img:"./images/dyrholaey" },
    { id:"j2-5", dateKey:"2027-01-27", dateLabel:"Mercredi 27 Janvier", name:"Plage de Reynisfjara", time:"15h30 - 16h30", lat:63.4042, lng:-19.0494, price:"Parking payant", desc:"Colonnes de basalte (prudence face aux vagues).", img:"./images/reynisfjara" },
    { id:"j2-6", dateKey:"2027-01-27", dateLabel:"Mercredi 27 Janvier", name:"Nuitée : Vík í Mýrdal", time:"Soir - Nuit", lat:63.4186, lng:-19.0062, price:"Selon hébergement", desc:"Repos & station carburant N1 au village de Vík.", img:"./images/vik" },

    { id:"j3-1", dateKey:"2027-01-28", dateLabel:"Jeudi 28 Janvier", name:"Grotte de Yoda (Gígjagjá)", time:"10h00 - 10h45", lat:63.4143, lng:-18.8475, price:"Gratuit", desc:"Ouverture naturelle dans la roche volcanique.", img:"./images/yoda-cave" },
    { id:"j3-2", dateKey:"2027-01-28", dateLabel:"Jeudi 28 Janvier", name:"Champ de lave d'Eldhraun", time:"11h30 - 12h00", lat:63.6766, lng:-18.1408, price:"Gratuit", desc:"Étendue de lave tapissée de mousse sous le givre.", img:"./images/eldhraun" },
    { id:"j3-3", dateKey:"2027-01-28", dateLabel:"Jeudi 28 Janvier", name:"Canyon Fjaðrárgljúfur", time:"12h30 - 14h00", lat:63.7713, lng:-18.1718, price:"Parking payant", desc:"Canyon serpentant sur 2 km.", img:"./images/fjadrargljufur" },
    { id:"j3-4", dateKey:"2027-01-28", dateLabel:"Jeudi 28 Janvier", name:"Skaftafell & Svartifoss", time:"15h00 - 16h45", lat:64.0275, lng:-16.9753, price:"Parking payant", desc:"Cascade bordée d'orgues basaltiques noirs.", img:"./images/svartifoss" },
    { id:"j3-5", dateKey:"2027-01-28", dateLabel:"Jeudi 28 Janvier", name:"Nuitée : Skaftafell / Hof", time:"Soir - Nuit", lat:63.9878, lng:-16.8962, price:"Selon hébergement", desc:"Nuitée près du parc national Vatnajökull.", img:"./images/skaftafell" },

    { id:"j4-1", dateKey:"2027-01-29", dateLabel:"Vendredi 29 Janvier", name:"Diamond Beach", time:"10h00 - 11h30", lat:64.0443, lng:-16.1777, price:"Inclus parking", desc:"Blocs de glace sur la plage de sable noir.", img:"./images/diamond-beach" },
    { id:"j4-2", dateKey:"2027-01-29", dateLabel:"Vendredi 29 Janvier", name:"Lagune de Jökulsárlón", time:"11h45 - 14h30", lat:64.0483, lng:-16.1795, price:"Parking payant", desc:"Icebergs dérivant vers l'océan et phoques.", img:"./images/jokulsarlon" },
    { id:"j4-3", dateKey:"2027-01-29", dateLabel:"Vendredi 29 Janvier", name:"Fjallsárlón", time:"15h00 - 16h15", lat:64.0150, lng:-16.3680, price:"Gratuit", desc:"Lagune glaciaire paisible face à Fjallsjökull.", img:"./images/fjallsarlon" },
    { id:"j4-4", dateKey:"2027-01-29", dateLabel:"Vendredi 29 Janvier", name:"Nuitée : Jökulsárlón / Glaciers", time:"Soir - Nuit", lat:64.0483, lng:-16.1795, price:"Selon hébergement", desc:"Proche du point de rendez-vous de la grotte.", img:"./images/jokulsarlon" },

    { id:"j5-1", dateKey:"2027-01-30", dateLabel:"Samedi 30 Janvier", name:"Grotte de glace Vatnajökull", time:"09h30 - 13h30", lat:64.0483, lng:-16.1795, price:"Excursion guidée", desc:"Super Jeep 4x4 & exploration sous la glace bleue.", img:"./images/ice-cave" },
    { id:"j5-2", dateKey:"2027-01-30", dateLabel:"Samedi 30 Janvier", name:"Route 1 : Repli Ouest", time:"14h00 - 17h30", lat:63.7915, lng:-18.0514, price:"Carburant N1", desc:"Route retour vers l'Ouest en anticipant la météo.", img:"./images/eldhraun" },
    { id:"j5-3", dateKey:"2027-01-30", dateLabel:"Samedi 30 Janvier", name:"Nuitée : Hella / Hvolsvöllur", time:"Soir - Nuit", lat:63.8344, lng:-20.4011, price:"Selon hébergement", desc:"Position centrale pour le Cercle d'Or.", img:"./images/aurore" },

    { id:"j6-1", dateKey:"2027-01-31", dateLabel:"Dimanche 31 Janvier", name:"Þingvellir", time:"10h00 - 12h00", lat:64.2559, lng:-21.1298, price:"Parking payant", desc:"Faille d'Almannagjá et parlement historique.", img:"./images/thingvellir" },
    { id:"j6-2", dateKey:"2027-01-31", dateLabel:"Dimanche 31 Janvier", name:"Geysir & Strokkur", time:"12h45 - 14h00", lat:64.3138, lng:-20.3008, price:"Gratuit", desc:"Geyser jaillissant toutes les ~6 minutes.", img:"./images/geysir" },
    { id:"j6-3", dateKey:"2027-01-31", dateLabel:"Dimanche 31 Janvier", name:"Cascade Gullfoss", time:"14h15 - 15h30", lat:64.3271, lng:-20.1199, price:"Gratuit", desc:"Chute emblématique du Cercle d'Or.", img:"./images/gullfoss" },
    { id:"j6-4", dateKey:"2027-01-31", dateLabel:"Dimanche 31 Janvier", name:"Secret Lagoon (Flúðir)", time:"16h15 - 18h30", lat:64.1375, lng:-20.3094, price:"Entrée bains", desc:"Source chaude naturelle à 38-40°C.", img:"./images/secret-lagoon" },
    { id:"j6-5", dateKey:"2027-01-31", dateLabel:"Dimanche 31 Janvier", name:"Nuitée : Flúðir / Selfoss", time:"Soir - Nuit", lat:64.1375, lng:-20.3094, price:"Selon hébergement", desc:"Nuitée après les bains chauds.", img:"./images/selfoss" },

    { id:"j7-1", dateKey:"2027-02-01", dateLabel:"Lundi 01 Février", name:"Cratère volcanique Kerið", time:"10h00 - 11h15", lat:64.0413, lng:-20.8851, price:"Entrée payante", desc:"Cratère rougeoyant et lac intérieur.", img:"./images/kerid" },
    { id:"j7-2", dateKey:"2027-02-01", dateLabel:"Lundi 01 Février", name:"Hallgrímskirkja & Reykjavík", time:"12h15 - 14h45", lat:64.1417, lng:-21.9266, price:"Stationnement", desc:"Balade dans le centre-ville et déjeuner.", img:"./images/hallgrimskirkja" },
    { id:"j7-3", dateKey:"2027-02-01", dateLabel:"Lundi 01 Février", name:"Harpa Concert Hall & Port", time:"15h00 - 16h30", lat:64.1504, lng:-21.9329, price:"Accès libre", desc:"Architecture en verre sur le vieux port.", img:"./images/harpa" },
    { id:"j7-4", dateKey:"2027-02-01", dateLabel:"Lundi 01 Février", name:"Restitution du SUV 4x4", time:"Fin de journée", lat:63.9890, lng:-22.5850, price:"Plein carburant", desc:"Dernier plein et retour chez le loueur.", img:"./images/keflavik-airport.png" },
    { id:"j7-5", dateKey:"2027-02-01", dateLabel:"Lundi 01 Février", name:"Nuitée : Aéroport Keflavík", time:"Soir - Nuit", lat:63.9980, lng:-22.5600, price:"Selon hébergement", desc:"Nuit proche du terminal avant le vol retour.", img:"./images/aurore" }
  ];

  function getSteps() {
    var raw = window.safeJsonGet(STEPS_KEY, null);
    if (Array.isArray(raw)) return raw;
    return JSON.parse(JSON.stringify(INITIAL_STEPS));
  }

  function toDbRow(s, index) {
    return {
      id: String(s.id),
      date_key: s.dateKey,
      date_label: s.dateLabel,
      name: s.name,
      time_slot: s.time || "",
      lat: Number(s.lat),
      lng: Number(s.lng),
      price: s.price || "Gratuit",
      description: s.desc || "",
      img: s.img || "",
      position_order: index,
      updated_at: new Date().toISOString()
    };
  }

  function saveSteps(steps) {
    window.safeJsonSet(STEPS_KEY, steps);
    if (window.notifyLocalSync) window.notifyLocalSync('steps');
    if (window.queueSyncOp) {
      steps.forEach(function (s, idx) {
        window.queueSyncOp('steps', 'upsert', s.id, toDbRow(s, idx));
      });
    }
  }

  function resetDefaultSteps() {
    if (!confirm("Rétablir l'intégralité du programme par défaut ? Vos ajouts et déplacements seront supprimés.")) return;
    var currentIds = new Set(getSteps().map(function (s) { return String(s.id); }));
    var defaultIds = new Set(INITIAL_STEPS.map(function (s) { return String(s.id); }));
    // Tombstones explicites pour les étapes personnalisées obsolètes
    if (window.queueSyncOp) {
      currentIds.forEach(function (id) {
        if (!defaultIds.has(id)) window.queueSyncOp('steps', 'delete', id, null);
      });
    }
    var fresh = JSON.parse(JSON.stringify(INITIAL_STEPS));
    saveSteps(fresh);
    if (typeof window.renderPlacesList === 'function') window.renderPlacesList();
    if (typeof window.recalculateMap === 'function') window.recalculateMap();
  }

  window.calculateDistance = calculateDistance;
  window.DAYS_CONFIG = DAYS_CONFIG;
  window.INITIAL_STEPS = INITIAL_STEPS;
  window.getSteps = getSteps;
  window.saveSteps = saveSteps;
  window.resetDefaultSteps = resetDefaultSteps;
})();

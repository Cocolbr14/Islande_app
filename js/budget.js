// =========================================================================
// MODULE BUDGET : dépenses du voyage (avant + sur place) + Corentin / Amandine
// Chaque ligne : { id, name, amount, cat, phase, booked, paidCorentin, paidAmandine, night? }
//   - Les lignes de nuitées (b04..b10 / night 1..7) récupèrent automatiquement
//     le nom de l'hôtel et la zone concernée depuis le module Hébergements.
// =========================================================================
const BUDGET_KEY = "iceland_budget_v1";
const BUDGET_TS_KEY = "iceland_budget_updated_at";
const BUDGET_PEOPLE = 2;

const BUDGET_CATS = {
  transport:   { label: "Transport",    emoji: "✈️", color: "#7cc4ff" },
  hebergement: { label: "Hébergement",  emoji: "🌙", color: "#a290ff" },
  activite:    { label: "Activités",    emoji: "🎟️", color: "#ff7ab0" },
  voiture:     { label: "Voiture",      emoji: "🚗", color: "#ffcf6b" },
  nourriture:  { label: "Nourriture",   emoji: "🍽️", color: "#ff9a5c" },
  autre:       { label: "Autre",        emoji: "🧾", color: "#b4c4da" }
};

const BUDGET_NIGHT_ID_MAP = {
  b04: 1,
  b05: 2,
  b06: 3,
  b07: 4,
  b08: 5,
  b09: 6,
  b10: 7
};

const BUDGET_FALLBACK_ZONES = {
  1: "Zone Selfoss",
  2: "Zone Vík í Mýrdal",
  3: "Zone Skaftafell / Hof",
  4: "Zone Jökulsárlón / Glaciers",
  5: "Zone Hella / Repli Ouest",
  6: "Zone Flúðir / Cercle d'Or",
  7: "Zone Aéroport Keflavík"
};

// Tableau d'origine
const BUDGET_DEFAULTS = [
  { id: "b01", name: "Vol",                 amount: 284.48, cat: "transport",   phase: "avant", booked: true,  paidCorentin: true,  paidAmandine: false },
  { id: "b02", name: "Grotte Vatnajökull",  amount: 275,    cat: "activite",    phase: "avant", booked: true,  paidCorentin: false, paidAmandine: false },
  { id: "b03", name: "Secret Lagoon",       amount: 62,     cat: "activite",    phase: "avant", booked: true,  paidCorentin: true,  paidAmandine: false },
  { id: "b04", name: "Nuit 1 - Hella",      amount: 81,     cat: "hebergement", phase: "avant", booked: false, paidCorentin: false, paidAmandine: false, night: 1 },
  { id: "b05", name: "Nuit 2 - Vik",        amount: 123,    cat: "hebergement", phase: "avant", booked: false, paidCorentin: false, paidAmandine: false, night: 2 },
  { id: "b06", name: "Nuit 3 - Skaftafell", amount: 224,    cat: "hebergement", phase: "avant", booked: false, paidCorentin: false, paidAmandine: false, night: 3 },
  { id: "b07", name: "Nuit 4 - Jökulsárlón",amount: 145,    cat: "hebergement", phase: "avant", booked: false, paidCorentin: false, paidAmandine: false, night: 4 },
  { id: "b08", name: "Nuit 5 - Hella",      amount: 81,     cat: "hebergement", phase: "avant", booked: false, paidCorentin: false, paidAmandine: false, night: 5 },
  { id: "b09", name: "Nuit 6 - Flúðir",     amount: 146,    cat: "hebergement", phase: "avant", booked: false, paidCorentin: false, paidAmandine: false, night: 6 },
  { id: "b10", name: "Nuit 7 - Aéroport",   amount: 0,      cat: "hebergement", phase: "avant", booked: false, paidCorentin: false, paidAmandine: false, night: 7 },
  { id: "b11", name: "Location voiture",    amount: 850,    cat: "voiture",     phase: "avant", booked: false, paidCorentin: false, paidAmandine: false },
  { id: "b12", name: "Bus vers Paris",      amount: null,   cat: "transport",   phase: "avant", booked: false, paidCorentin: false, paidAmandine: false },
  { id: "b13", name: "Nourriture valise",   amount: null,   cat: "nourriture",  phase: "avant", booked: false, paidCorentin: false, paidAmandine: false },
  { id: "b14", name: "Nourriture sur place",amount: null,   cat: "nourriture",  phase: "place", booked: false, paidCorentin: false, paidAmandine: false },
  { id: "b15", name: "Essence",             amount: null,   cat: "voiture",     phase: "place", booked: false, paidCorentin: false, paidAmandine: false }
];

let budgetFilter = "all";
let budgetSaveTimer = null;
let budgetHasPendingSave = false;

function detectBudgetNight(item) {
  if (!item) return null;
  if (item.night && Number(item.night) >= 1 && Number(item.night) <= 7) return Number(item.night);
  if (item.id && BUDGET_NIGHT_ID_MAP[item.id]) return BUDGET_NIGHT_ID_MAP[item.id];
  const m = String(item.name || "").match(/^Nuit\s*([1-7])/i);
  return m ? Number(m[1]) : null;
}

// Récupère les infos d'hébergement (nom de l'hôtel + zone) même avant le chargement de nuits.js
function getBudgetLodgingInfo(nightNum) {
  const n = Number(nightNum);
  if (!n || n < 1 || n > 7) return null;
  if (typeof getLodgingByNight === "function") {
    return getLodgingByNight(n);
  }
  try {
    const raw = JSON.parse(localStorage.getItem("iceland_lodgings_data_v11") || "[]");
    const found = Array.isArray(raw) ? raw.find((x, idx) => (Number(x.night) || idx + 1) === n) : null;
    return {
      night: n,
      name: (found && found.name) || "",
      location: (found && found.location) || BUDGET_FALLBACK_ZONES[n] || ""
    };
  } catch (e) {
    return { night: n, name: "", location: BUDGET_FALLBACK_ZONES[n] || "" };
  }
}

function resolveBudgetDisplay(item) {
  const night = detectBudgetNight(item);
  if (!night) {
    return { night: null, title: item.name, zone: "", hasHotel: false };
  }
  const lodging = getBudgetLodgingInfo(night);
  const hotelName = lodging && lodging.name ? lodging.name.trim() : "";
  const zone = (lodging && lodging.location ? lodging.location.trim() : "") || BUDGET_FALLBACK_ZONES[night] || "";

  if (hotelName) {
    return {
      night,
      title: `Nuit ${night} · ${hotelName}`,
      zone,
      hasHotel: true
    };
  }
  return {
    night,
    title: zone ? `Nuit ${night} · ${zone}` : item.name,
    zone,
    hasHotel: false
  };
}

function normalizeBudgetItem(item) {
  let paidCorentin = false;
  let paidAmandine = false;

  if (typeof item.paidCorentin === "boolean" || typeof item.paidAmandine === "boolean") {
    paidCorentin = Boolean(item.paidCorentin);
    paidAmandine = Boolean(item.paidAmandine);
  } else if (item.paidBy === "both") {
    paidCorentin = true;
    paidAmandine = true;
  } else if (item.paidBy === "corentin") {
    paidCorentin = true;
  } else if (item.paidBy === "amandine") {
    paidAmandine = true;
  } else if (item.paid) {
    paidCorentin = true;
  }

  const night = detectBudgetNight(item);

  return {
    ...item,
    night,
    booked: Boolean(item.booked),
    paidCorentin,
    paidAmandine,
    paid: paidCorentin || paidAmandine
  };
}

function normalizeBudgetList(list) {
  return Array.isArray(list) ? list.map(normalizeBudgetItem) : BUDGET_DEFAULTS.map(normalizeBudgetItem);
}

function getBudget() {
  try {
    const raw = JSON.parse(localStorage.getItem(BUDGET_KEY));
    if (Array.isArray(raw)) return normalizeBudgetList(raw);
  } catch (e) {}
  return normalizeBudgetList(BUDGET_DEFAULTS);
}

function getLocalBudgetTimestamp() {
  return Number(localStorage.getItem(BUDGET_TS_KEY)) || 0;
}

// Envoi cloud groupé (anti-collision lors des clics rapides ou de la frappe)
async function flushBudgetToCloud() {
  if (typeof supabaseClient === "undefined" || !supabaseClient || !navigator.onLine) {
    budgetHasPendingSave = false;
    return;
  }
  const syncTs = getLocalBudgetTimestamp() || Date.now();
  const items = getBudget();
  const envelope = JSON.stringify({ updatedAt: syncTs, items });

  try {
    if (typeof setSyncStatus === "function") setSyncStatus(false, "Sync...");
    const { error } = await supabaseClient.from("iceland_transport").upsert([{
      id: "budget_v2",
      mode: "budget_v2",
      notes: envelope,
      updated_at: new Date(syncTs).toISOString()
    }]);

    if (error) {
      console.error("Erreur synchro budget :", error);
      if (typeof setSyncStatus === "function") setSyncStatus(false, "Erreur sync");
      return;
    }

    if (getLocalBudgetTimestamp() <= syncTs) {
      budgetHasPendingSave = false;
    }
    if (typeof setSyncStatus === "function") setSyncStatus(true, "Synchronisé");
  } catch (e) {
    console.warn("Échec envoi budget cloud :", e);
    if (typeof setSyncStatus === "function") setSyncStatus(false, "Local (Hors-ligne)");
  }
}

function saveBudget(list) {
  const normalized = normalizeBudgetList(list);
  const now = Date.now();
  try {
    localStorage.setItem(BUDGET_KEY, JSON.stringify(normalized));
    localStorage.setItem(BUDGET_TS_KEY, String(now));
  } catch (e) {}

  if (window.notifyLocalSync) window.notifyLocalSync("budget");

  budgetHasPendingSave = true;
  clearTimeout(budgetSaveTimer);
  budgetSaveTimer = setTimeout(flushBudgetToCloud, 350);
}

// Appelé par syncTransport() lors d'une mise à jour reçue depuis Supabase
window.applyBudgetFromCloud = function (rawNotes) {
  if (!rawNotes) return;
  if (budgetHasPendingSave) return;

  try {
    const parsed = JSON.parse(rawNotes);
    let cloudItems = null;
    let cloudTs = 0;

    if (Array.isArray(parsed)) {
      cloudItems = parsed;
    } else if (parsed && Array.isArray(parsed.items)) {
      cloudItems = parsed.items;
      cloudTs = Number(parsed.updatedAt) || 0;
    }
    if (!cloudItems) return;

    const localTs = getLocalBudgetTimestamp();
    if (cloudTs > 0 && localTs > 0 && cloudTs <= localTs) return;

    const normalized = normalizeBudgetList(cloudItems);
    const nextJson = JSON.stringify(normalized);
    if (localStorage.getItem(BUDGET_KEY) === nextJson) return;

    localStorage.setItem(BUDGET_KEY, nextJson);
    if (cloudTs > 0) localStorage.setItem(BUDGET_TS_KEY, String(cloudTs));

    renderBudgetSummary(normalized);
    const active = document.activeElement;
    const isEditingBudget = active && active.closest && active.closest("#bdList");
    if (!isEditingBudget) {
      renderBudgetList(normalized);
    }
  } catch (e) {
    console.warn("Erreur lecture budget cloud :", e);
  }
};

const budgetEur = (n) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(n || 0);
const budgetNum = (v) => { const n = parseFloat(String(v).replace(",", ".")); return isFinite(n) && n >= 0 ? n : null; };
const budgetPct = (part, total) => (total > 0 ? (part / total) * 100 : 0);

// ---------- Calculs ----------
function budgetTotals(list) {
  const t = {
    total: 0,
    paid: 0,
    booked: 0,
    todo: 0,
    missing: 0,
    avant: 0,
    place: 0,
    paidCorentin: 0,
    paidAmandine: 0,
    countCorentin: 0,
    countAmandine: 0,
    cats: {}
  };
  list.forEach(raw => {
    const i = normalizeBudgetItem(raw);
    const a = Number(i.amount) || 0;
    if (i.amount === null || i.amount === undefined || i.amount === "") t.missing++;
    t.total += a;

    if (i.paidCorentin && i.paidAmandine) {
      t.paid += a;
      t.paidCorentin += a / 2;
      t.paidAmandine += a / 2;
      t.countCorentin++;
      t.countAmandine++;
    } else if (i.paidCorentin) {
      t.paid += a;
      t.paidCorentin += a;
      t.countCorentin++;
    } else if (i.paidAmandine) {
      t.paid += a;
      t.paidAmandine += a;
      t.countAmandine++;
    } else if (i.booked) {
      t.booked += a;
    } else {
      t.todo += a;
    }

    t[i.phase === "place" ? "place" : "avant"] += a;
    t.cats[i.cat] = (t.cats[i.cat] || 0) + a;
  });
  return t;
}

// ---------- Affichage : synthèse + camembert + balance Corentin / Amandine ----------
function renderBudgetSummary(list) {
  const t = budgetTotals(list);
  const set = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
  const pp = (n) => budgetEur(n / BUDGET_PEOPLE) + " / pers.";

  set("bdTotal", budgetEur(t.total));
  set("bdPerPerson", budgetEur(t.total / BUDGET_PEOPLE));
  set("bdPaid", budgetEur(t.paid));       set("bdPaidPP", pp(t.paid));
  set("bdBooked", budgetEur(t.booked));   set("bdBookedPP", pp(t.booked));
  set("bdTodo", budgetEur(t.todo));       set("bdTodoPP", pp(t.todo));
  set("bdPhaseAvant", budgetEur(t.avant));
  set("bdPhasePlace", budgetEur(t.place));
  set("bdDonutTotal", budgetEur(t.total));

  set("bdPaidCorentin", budgetEur(t.paidCorentin));
  set("bdPaidAmandine", budgetEur(t.paidAmandine));
  set("bdCountCorentin", t.countCorentin <= 1 ? `${t.countCorentin} dépense payée` : `${t.countCorentin} dépenses payées`);
  set("bdCountAmandine", t.countAmandine <= 1 ? `${t.countAmandine} dépense payée` : `${t.countAmandine} dépenses payées`);

  const banner = document.getElementById("bdBalanceBanner");
  const balText = document.getElementById("bdBalanceText");
  const balSub = document.getElementById("bdBalanceSub");
  const diff = Math.abs(t.paidCorentin - t.paidAmandine) / 2;

  if (banner && balText && balSub) {
    banner.classList.remove("even", "owe-corentin", "owe-amandine");
    if (diff < 0.01) {
      banner.classList.add("even");
      balText.textContent = "Comptes équilibrés · 0,00 €";
      balSub.textContent = t.paid > 0
        ? `Chacun a réglé sa moitié (${budgetEur(t.paid / 2)}) sur les ${budgetEur(t.paid)} déjà payés.`
        : "Aucune dépense payée enregistrée pour l’instant.";
    } else if (t.paidCorentin > t.paidAmandine) {
      banner.classList.add("owe-corentin");
      balText.innerHTML = `Amandine doit <b>${budgetEur(diff)}</b> à Corentin`;
      balSub.textContent = `Sur ${budgetEur(t.paid)} déjà payés (${budgetEur(t.paid / 2)} chacun).`;
    } else {
      banner.classList.add("owe-amandine");
      balText.innerHTML = `Corentin doit <b>${budgetEur(diff)}</b> à Amandine`;
      balSub.textContent = `Sur ${budgetEur(t.paid)} déjà payés (${budgetEur(t.paid / 2)} chacun).`;
    }
  }

  const w = (id, v) => { const el = document.getElementById(id); if (el) el.style.width = v + "%"; };
  w("bdStackPaid", budgetPct(t.paid, t.total));
  w("bdStackBooked", budgetPct(t.booked, t.total));
  w("bdStackTodo", budgetPct(t.todo, t.total));

  const miss = document.getElementById("bdMissing");
  if (miss) {
    miss.classList.toggle("hidden", t.missing === 0);
    miss.textContent = t.missing === 1 ? "1 ligne sans montant : le total est incomplet."
                                       : `${t.missing} lignes sans montant : le total est incomplet.`;
  }

  const entries = Object.keys(BUDGET_CATS).map(k => ({ k, v: t.cats[k] || 0 })).filter(e => e.v > 0).sort((a, b) => b.v - a.v);
  const donut = document.getElementById("bdDonut");
  if (donut) {
    let acc = 0;
    const stops = entries.map(e => {
      const from = acc; acc += budgetPct(e.v, t.total);
      return `${BUDGET_CATS[e.k].color} ${from}% ${acc}%`;
    });
    donut.style.setProperty("--bd-conic", stops.length ? `conic-gradient(${stops.join(",")})` : "rgba(255,255,255,.08)");
  }
  const legend = document.getElementById("bdCatLegend");
  if (legend) {
    legend.innerHTML = entries.length ? entries.map(e => {
      const c = BUDGET_CATS[e.k];
      return `<div class="bd-leg"><i style="background:${c.color}"></i><span>${c.emoji} ${c.label}</span><b>${budgetEur(e.v)}</b><em>${Math.round(budgetPct(e.v, t.total))}%</em></div>`;
    }).join("") : `<p class="bd-note">Aucune dépense pour l'instant.</p>`;
  }
}

// ---------- Affichage : liste ----------
function budgetRowHtml(raw) {
  const i = normalizeBudgetItem(raw);
  const c = BUDGET_CATS[i.cat] || BUDGET_CATS.autre;
  const isPlace = i.phase === "place";
  const isBoth = i.paidCorentin && i.paidAmandine;
  const resolved = resolveBudgetDisplay(i);

  const st = isBoth
    ? "st-both"
    : (i.paidCorentin ? "st-corentin" : (i.paidAmandine ? "st-amandine" : (i.booked ? "st-booked" : "st-todo")));
  const amount = (i.amount === null || i.amount === undefined) ? "" : i.amount;

  const pills = `
    <button type="button" class="bd-pill ${i.booked ? "on booked" : ""}" aria-pressed="${i.booked}" onclick="budgetToggleBooked('${i.id}')">
      <span class="bd-chk">${i.booked ? "✓" : ""}</span> Réservé
    </button>
    <button type="button" class="bd-pill ${i.paidCorentin ? "on corentin" : ""}" aria-pressed="${i.paidCorentin}" onclick="budgetTogglePayer('${i.id}','corentin')">
      <span class="bd-chk">${i.paidCorentin ? "✓" : ""}</span> Corentin
    </button>
    <button type="button" class="bd-pill ${i.paidAmandine ? "on amandine" : ""}" aria-pressed="${i.paidAmandine}" onclick="budgetTogglePayer('${i.id}','amandine')">
      <span class="bd-chk">${i.paidAmandine ? "✓" : ""}</span> Amandine
    </button>
  `;

  const nameControl = resolved.night
    ? `<button type="button" class="bd-name bd-name-linked" onclick="if(typeof openLodgingModal==='function')openLodgingModal(${resolved.night - 1})" title="Modifier l'hébergement de la Nuit ${resolved.night}">${escapeHtml(resolved.title)}</button>`
    : `<input class="bd-name" type="text" value="${escapeHtml(resolved.title)}" onchange="budgetSetName('${i.id}', this.value)" aria-label="Nom de la dépense" />`;

  return `
    <div class="bd-row ${st}">
      <button type="button" class="bd-ico" style="--c:${c.color}" onclick="budgetCycleCat('${i.id}')" title="Changer la catégorie" aria-label="Catégorie : ${c.label}">${c.emoji}</button>
      <div class="bd-main">
        ${nameControl}
        <div class="bd-subline">
          <button type="button" class="bd-tag" onclick="budgetCyclePhase('${i.id}')" title="Basculer avant / sur place">${isPlace ? "📍 Sur place" : "🧳 Avant"} · ${c.label}</button>
          ${resolved.zone ? `<button type="button" class="bd-zone-pill" onclick="if(typeof openLodgingModal==='function')openLodgingModal(${resolved.night - 1})" title="Zone de l'hébergement">📍 ${escapeHtml(resolved.zone)}</button>` : ""}
          ${isBoth ? `<span class="bd-settled-badge">✓ Chacun sa part (50/50)</span>` : ""}
        </div>
      </div>
      <label class="bd-price">
        <input type="number" step="0.01" min="0" inputmode="decimal" value="${amount}" placeholder="—" oninput="budgetSetAmount('${i.id}', this.value)" aria-label="Montant en euros" />
        <span>€</span>
      </label>
      <div class="bd-actions">
        <div class="bd-pills">${pills}</div>
        <button type="button" class="btn-quiet danger bd-del" onclick="budgetRemove('${i.id}')" aria-label="Supprimer"><i data-lucide="trash-2"></i></button>
      </div>
    </div>`;
}

function matchesBudgetFilter(item) {
  const phase = item.phase === "place" ? "place" : "avant";
  if (budgetFilter === "avant") return phase === "avant";
  if (budgetFilter === "place") return phase === "place";
  if (budgetFilter === "corentin") return item.paidCorentin;
  if (budgetFilter === "amandine") return item.paidAmandine;
  if (budgetFilter === "unpaid") return !item.paidCorentin && !item.paidAmandine;
  return true;
}

function renderBudgetList(list) {
  const el = document.getElementById("bdList");
  if (!el) return;
  const groups = [
    { key: "avant", title: "🧳 Avant le voyage" },
    { key: "place", title: "📍 Sur place" }
  ].filter(g => budgetFilter !== "avant" && budgetFilter !== "place" ? true : budgetFilter === g.key);

  el.innerHTML = groups.map(g => {
    const rows = list
      .filter(i => (i.phase === "place" ? "place" : "avant") === g.key)
      .filter(matchesBudgetFilter);
    const sub = rows.reduce((s, i) => s + (Number(i.amount) || 0), 0);
    return `
      <div class="bd-group">
        <div class="bd-group-head"><span>${g.title}</span><b>${budgetEur(sub)}</b></div>
        ${rows.length ? rows.map(budgetRowHtml).join("") : `<p class="bd-note">Aucune dépense dans ce filtre.</p>`}
      </div>`;
  }).join("");

  if (window.lucide) lucide.createIcons();
}

function renderBudget() {
  const list = getBudget();
  renderBudgetSummary(list);
  renderBudgetList(list);
  const filterMap = {
    All: "all",
    Avant: "avant",
    Place: "place",
    Corentin: "corentin",
    Amandine: "amandine",
    Unpaid: "unpaid"
  };
  Object.entries(filterMap).forEach(([suffix, val]) =>
    document.getElementById("bdFilter" + suffix)?.classList.toggle("on", val === budgetFilter));
}

// ---------- Actions ----------
function budgetUpdate(id, fn, rerenderList = true) {
  const list = getBudget();
  const item = list.find(i => i.id === id);
  if (!item) return;
  fn(item);
  item.paid = Boolean(item.paidCorentin || item.paidAmandine);
  saveBudget(list);
  renderBudgetSummary(list);
  if (rerenderList) renderBudgetList(list);
}

function budgetToggleBooked(id) {
  budgetUpdate(id, (i) => {
    i.booked = !i.booked;
  });
}

function budgetTogglePayer(id, person) {
  budgetUpdate(id, (i) => {
    if (person === "corentin") {
      i.paidCorentin = !i.paidCorentin;
    } else if (person === "amandine") {
      i.paidAmandine = !i.paidAmandine;
    }
    if ((i.paidCorentin || i.paidAmandine) && i.phase !== "place") {
      i.booked = true;
    }
  });
}

function budgetSetAmount(id, value) {
  budgetUpdate(id, (i) => { i.amount = value === "" ? null : budgetNum(value); }, false);
}
function budgetSetName(id, value) {
  budgetUpdate(id, (i) => { if (value.trim()) i.name = value.trim(); });
}
function budgetCycleCat(id) {
  const keys = Object.keys(BUDGET_CATS);
  budgetUpdate(id, (i) => { i.cat = keys[(keys.indexOf(i.cat) + 1) % keys.length]; });
}
function budgetCyclePhase(id) {
  budgetUpdate(id, (i) => {
    i.phase = i.phase === "place" ? "avant" : "place";
  });
}
function budgetRemove(id) {
  const item = getBudget().find(i => i.id === id);
  if (!item) return;
  const label = resolveBudgetDisplay(item).title;
  if (!confirm(`Supprimer « ${label} » ?`)) return;
  const list = getBudget().filter(i => i.id !== id);
  saveBudget(list);
  renderBudgetSummary(list);
  renderBudgetList(list);
}
function budgetAdd() {
  const nameEl = document.getElementById("bdNewName");
  const name = nameEl.value.trim();
  if (!name) { nameEl.focus(); return; }
  const paidByVal = document.getElementById("bdNewPaidBy")?.value || "";
  const paidCorentin = paidByVal === "corentin" || paidByVal === "both";
  const paidAmandine = paidByVal === "amandine" || paidByVal === "both";
  const phase = document.getElementById("bdNewPhase").value;
  const list = getBudget();
  list.push({
    id: "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    name,
    amount: budgetNum(document.getElementById("bdNewAmount").value),
    cat: document.getElementById("bdNewCat").value,
    phase,
    booked: Boolean((paidCorentin || paidAmandine) && phase !== "place"),
    paidCorentin,
    paidAmandine,
    paid: paidCorentin || paidAmandine
  });
  saveBudget(list);
  nameEl.value = "";
  document.getElementById("bdNewAmount").value = "";
  if (document.getElementById("bdNewPaidBy")) document.getElementById("bdNewPaidBy").value = "";
  renderBudgetSummary(list);
  renderBudgetList(list);
}
function budgetSetFilter(f) { budgetFilter = f; renderBudget(); }
function budgetReset() {
  if (!confirm("Remettre le tableau d'origine ? Tes modifications seront perdues.")) return;
  const defaults = normalizeBudgetList(BUDGET_DEFAULTS);
  saveBudget(defaults);
  renderBudget();
}

// Menu des catégories du formulaire d'ajout
const bdCatSelect = document.getElementById("bdNewCat");
if (bdCatSelect) bdCatSelect.innerHTML = Object.entries(BUDGET_CATS).map(([k, c]) => `<option value="${k}">${c.emoji} ${c.label}</option>`).join("");

renderBudget();

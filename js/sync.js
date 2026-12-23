// =========================================================================
// SUPABASE + FILE D'ATTENTE HORS-LIGNE (OUTBOX) + TOMBSTONES + REALTIME
// =========================================================================
(function () {
  'use strict';

  var SUPABASE_URL = "https://cyosixmthqbrmqggcspw.supabase.co";
  var SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN5b3NpeG10aHFicm1xZ2djc3B3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTcyNTQ4NDgsImV4cCI6MjA3MjgzMDg0OH0.U61AQhGqgBSvYU8WmxupQ8SnaXN2eiQBiwR6foQI7lI";

  var OUTBOX_KEY = "islande_outbox_v1";
  var CONFIG_CACHE_KEY = "islande_trip_config_v1";

  var supabaseClient = null;
  var realtimeChannel = null;
  var isRealtimeHealthy = false;
  var isSyncing = false;
  var pendingSyncAgain = false;
  var pollTimer = null;
  var lastPollMs = 0;
  var debounceSyncTimer = null;
  var flushTimer = null;

  function ensureSupabaseClient() {
    if (supabaseClient) return supabaseClient;
    if (SUPABASE_URL && SUPABASE_ANON_KEY && window.supabase && typeof window.supabase.createClient === 'function') {
      supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
          storageKey: 'islande_2027_auth'
        }
      });
      window.supabaseClient = supabaseClient;
    }
    return supabaseClient;
  }
  ensureSupabaseClient();
  window.ensureSupabaseClient = ensureSupabaseClient;
  window.supabaseClient = supabaseClient;

  // ---------- Gestionnaire de badge statut ----------
  function setSyncStatus(state, text) {
    var badge = document.getElementById("syncBadge");
    if (!badge) return;
    // Compatibilité booléen historique
    var mode = state === true ? 'ok' : (state === false ? 'offline' : String(state || 'offline'));
    badge.className = "";
    if (mode === 'ok') badge.classList.add('ok');
    else if (mode === 'warn' || mode === 'syncing' || mode === 'pending') badge.classList.add('warn');
    else if (mode === 'err') badge.classList.add('err');
    badge.textContent = text || (mode === 'ok' ? 'Synchronisé' : 'Hors-ligne');
  }
  window.setSyncStatus = setSyncStatus;

  // ---------- Config voyage privée (iceland_trip_config) ----------
  window.getTripConfig = function () {
    return window.safeJsonGet(CONFIG_CACHE_KEY, null);
  };

  function applyTripConfig(row) {
    if (!row || typeof row !== 'object') return;
    var nextJson = JSON.stringify(row);
    var changed = localStorage.getItem(CONFIG_CACHE_KEY) !== nextJson;
    if (changed) {
      try { localStorage.setItem(CONFIG_CACHE_KEY, nextJson); } catch (e) {}
    }
    var datesChip = document.getElementById('heroDatesChip');
    if (datesChip && row.trip_dates_label) datesChip.textContent = row.trip_dates_label;
    var epi = document.getElementById('epilogueDates');
    if (epi && row.trip_dates_label) epi.textContent = 'Islande · ' + row.trip_dates_label;
    if (typeof window.applyTripConfigToCountdown === 'function') window.applyTripConfigToCountdown(row);
    if (typeof window.applyTripConfigToFlights === 'function') window.applyTripConfigToFlights(row);
    if (typeof window.applyTripConfigToBudget === 'function') window.applyTripConfigToBudget(row);
    if (typeof window.applyVaultVerifierFromConfig === 'function') window.applyVaultVerifierFromConfig(row.vault_verifier || null);
  }
  window.applyTripConfig = applyTripConfig;

  // ---------- Outbox persistante (domain:key -> { domain, op, key, data, updatedAt }) ----------
  function getOutbox() {
    var obj = window.safeJsonGet(OUTBOX_KEY, {});
    return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
  }

  function saveOutbox(box) {
    window.safeJsonSet(OUTBOX_KEY, box);
    if (window.notifyLocalSync) window.notifyLocalSync('outbox');
    updateBadgeFromOutbox();
  }

  function outboxCount() {
    return Object.keys(getOutbox()).length;
  }

  function updateBadgeFromOutbox() {
    var n = outboxCount();
    if (!navigator.onLine) {
      setSyncStatus('offline', n > 0 ? 'Hors-ligne (' + n + ')' : 'Hors-ligne');
    } else if (n > 0) {
      setSyncStatus('pending', 'En attente (' + n + ')');
    }
  }

  window.queueSyncOp = function (domain, op, key, data) {
    var box = getOutbox();
    var id = domain + ':' + String(key);
    box[id] = {
      domain: domain,
      op: op,
      key: String(key),
      data: data || null,
      updatedAt: new Date().toISOString()
    };
    saveOutbox(box);
    scheduleFlush();
  };

  window.hasPendingOp = function (domain, key) {
    var box = getOutbox();
    return !!box[domain + ':' + String(key)];
  };

  window.getPendingDomainOps = function (domain) {
    var box = getOutbox();
    var upserts = new Map();
    var deletes = new Set();
    Object.values(box).forEach(function (entry) {
      if (!entry || entry.domain !== domain) return;
      if (entry.op === 'delete') deletes.add(String(entry.key));
      else if (entry.op === 'upsert') upserts.set(String(entry.key), entry);
    });
    return { upserts: upserts, deletes: deletes };
  };

  function scheduleFlush() {
    clearTimeout(flushTimer);
    flushTimer = setTimeout(function () {
      if (navigator.onLine && typeof window.isAppAuthorizedOnline === 'function' && window.isAppAuthorizedOnline()) {
        syncFromSupabase(true);
      } else {
        updateBadgeFromOutbox();
      }
    }, 350);
  }

  var DOMAIN_TABLE = {
    steps: 'iceland_steps',
    lodgings: 'iceland_lodgings',
    meals: 'iceland_meals',
    luggage: 'iceland_packing_items',
    transport: 'iceland_transport',
    budget: 'iceland_budget'
  };

  var DOMAIN_PK = {
    steps: 'id',
    lodgings: 'night',
    meals: 'date_key',
    luggage: 'id',
    transport: 'id',
    budget: 'id'
  };

  async function flushOutbox() {
    var client = ensureSupabaseClient();
    if (!client || !navigator.onLine) return { ok: false, failed: outboxCount(), offline: true };

    var box = getOutbox();
    var entries = Object.entries(box);
    if (!entries.length) return { ok: true, failed: 0 };

    // Grouper par domaine + opération
    var groups = {};
    entries.forEach(function (pair) {
      var entryKey = pair[0];
      var e = pair[1];
      if (!e || !DOMAIN_TABLE[e.domain]) return;
      var gKey = e.domain + '|' + e.op;
      if (!groups[gKey]) groups[gKey] = { domain: e.domain, op: e.op, items: [] };
      groups[gKey].items.push({ entryKey: entryKey, entry: e });
    });

    var failed = 0;
    var groupList = Object.values(groups);
    for (var i = 0; i < groupList.length; i++) {
      var g = groupList[i];
      var table = DOMAIN_TABLE[g.domain];
      var pk = DOMAIN_PK[g.domain];

      if (g.op === 'upsert') {
        var payload = g.items.map(function (it) { return it.entry.data; }).filter(Boolean);
        var sentTs = new Map(g.items.map(function (it) { return [it.entryKey, it.entry.updatedAt]; }));
        try {
          var upRes = await client.from(table).upsert(payload);
          if (upRes.error) {
            console.error('[sync] Erreur upsert ' + table + ' :', upRes.error);
            failed += g.items.length;
          } else {
            var curBox = getOutbox();
            sentTs.forEach(function (ts, entryKey) {
              if (curBox[entryKey] && curBox[entryKey].updatedAt === ts) delete curBox[entryKey];
            });
            window.safeJsonSet(OUTBOX_KEY, curBox);
          }
        } catch (err) {
          console.warn('[sync] Réseau upsert ' + table + ' :', err);
          failed += g.items.length;
        }
      } else if (g.op === 'delete') {
        for (var j = 0; j < g.items.length; j++) {
          var item = g.items[j];
          try {
            var delVal = g.domain === 'lodgings' ? Number(item.entry.key) : item.entry.key;
            var delRes = await client.from(table).delete().eq(pk, delVal);
            if (delRes.error) {
              console.error('[sync] Erreur delete ' + table + ' :', delRes.error);
              failed++;
            } else {
              var boxAfter = getOutbox();
              if (boxAfter[item.entryKey] && boxAfter[item.entryKey].updatedAt === item.entry.updatedAt) {
                delete boxAfter[item.entryKey];
                window.safeJsonSet(OUTBOX_KEY, boxAfter);
              }
            }
          } catch (err) {
            console.warn('[sync] Réseau delete ' + table + ' :', err);
            failed++;
          }
        }
      }
    }

    return { ok: failed === 0, failed: failed };
  }
  window.flushOutbox = flushOutbox;

  // ---------- BroadcastChannel inter-onglets (tous domaines + garde focus) ----------
  var localSyncChannel = ('BroadcastChannel' in window) ? new BroadcastChannel('islande_2027_sync') : null;
  window.notifyLocalSync = function (domain) {
    if (localSyncChannel) {
      try { localSyncChannel.postMessage({ domain: domain }); } catch (e) {}
    }
  };
  if (localSyncChannel) {
    localSyncChannel.onmessage = function (e) {
      var d = e.data && e.data.domain;
      if (d === 'outbox') updateBadgeFromOutbox();
      else if (d === 'lodgings') {
        if (typeof window.renderLodgings === 'function') window.renderLodgings();
        if (typeof window.refreshLinkedLodgingViews === 'function') window.refreshLinkedLodgingViews();
      } else if (d === 'budget') {
        if (typeof window.renderBudget === 'function' && !window.isEditingElement('#bdList')) window.renderBudget();
      } else if (d === 'steps' || d === 'meals') {
        if (!window.__isDraggingStep && typeof window.renderPlacesList === 'function') window.renderPlacesList();
        if (d === 'steps' && typeof window.recalculateMap === 'function') window.recalculateMap();
      } else if (d === 'luggage') {
        if (typeof window.renderLuggage === 'function') window.renderLuggage();
      } else if (d === 'transport') {
        if (typeof window.renderTransport === 'function' && !window.isEditingElement('.transport')) window.renderTransport();
      } else if (d === 'trip_config') {
        var cfg = window.getTripConfig();
        if (cfg) applyTripConfig(cfg);
      } else if (d === 'vault') {
        if (typeof window.refreshVaultFromSync === 'function') window.refreshVaultFromSync();
      }
    };
  }

  // ---------- Fusion serveur + outbox locale (anti-écrasement / anti-résurrection) ----------
  function mergeSteps(serverRows) {
    var pending = window.getPendingDomainOps('steps');
    var localList = window.safeJsonGet("iceland_custom_steps_v11", []);
    var localById = new Map((Array.isArray(localList) ? localList : []).map(function (s) { return [String(s.id), s]; }));
    var merged = [];
    var seen = new Set();

    serverRows.forEach(function (r) {
      var id = String(r.id);
      if (pending.deletes.has(id)) return;
      seen.add(id);
      if (pending.upserts.has(id)) {
        var local = localById.get(id);
        if (local) { merged.push(local); return; }
      }
      merged.push({
        id: r.id,
        dateKey: r.date_key,
        dateLabel: r.date_label,
        name: r.name,
        time: r.time_slot || "",
        lat: Number(r.lat),
        lng: Number(r.lng),
        price: r.price || "Gratuit",
        desc: r.description || "",
        img: r.img || "",
        positionOrder: Number(r.position_order) || 0
      });
    });

    pending.upserts.forEach(function (entry, id) {
      if (seen.has(id) || pending.deletes.has(id)) return;
      var local = localById.get(id);
      if (local) merged.push(local);
    });

    merged.sort(function (a, b) {
      if (a.dateKey !== b.dateKey) return String(a.dateKey).localeCompare(String(b.dateKey));
      return (Number(a.positionOrder) || 0) - (Number(b.positionOrder) || 0);
    });
    return merged;
  }

  function applyStepsFromCloud(rows) {
    var merged = mergeSteps(rows);
    var nextJson = JSON.stringify(merged);
    if (localStorage.getItem("iceland_custom_steps_v11") === nextJson) return;
    window.safeJsonSet("iceland_custom_steps_v11", merged);
    if (!window.__isDraggingStep && typeof window.renderPlacesList === 'function') window.renderPlacesList();
    if (typeof window.recalculateMap === 'function') window.recalculateMap();
  }

  function applyLodgingsFromCloud(rows) {
    var pending = window.getPendingDomainOps('lodgings');
    var localList = window.safeJsonGet("iceland_lodgings_data_v11", []);
    var localByNight = new Map((Array.isArray(localList) ? localList : []).map(function (l) { return [Number(l.night), l]; }));
    var formatted = rows.map(function (l) {
      var n = Number(l.night);
      if (pending.upserts.has(String(n)) && localByNight.has(n)) return localByNight.get(n);
      return {
        night: n,
        date: l.date_label,
        name: l.name || '',
        location: l.location || '',
        checkin: l.checkin || '',
        address: l.address || '',
        phone: l.phone || '',
        notes: l.notes || '',
        booking_url: l.booking_url || ''
      };
    });
    var normalized = (typeof window.normalizeLodgings === 'function') ? window.normalizeLodgings(formatted) : formatted;
    var nextJson = JSON.stringify(normalized);
    if (localStorage.getItem("iceland_lodgings_data_v11") === nextJson) return;
    window.safeJsonSet("iceland_lodgings_data_v11", normalized);
    if (typeof window.renderLodgings === 'function') window.renderLodgings();
    if (typeof window.refreshLinkedLodgingViews === 'function') window.refreshLinkedLodgingViews(false);
  }

  function applyMealsFromCloud(rows) {
    var pending = window.getPendingDomainOps('meals');
    var localMeals = window.safeJsonGet("iceland_meals_data_v1", {});
    var sortedRows = rows.slice().sort(function (a, b) {
      return String(a.date_key).localeCompare(String(b.date_key));
    });
    var mealsMap = {};
    sortedRows.forEach(function (m) {
      if (pending.upserts.has(String(m.date_key)) && localMeals[m.date_key]) {
        mealsMap[m.date_key] = localMeals[m.date_key];
      } else {
        mealsMap[m.date_key] = {
          lunch: { title: m.lunch_title || '', notes: m.lunch_notes || '' },
          dinner: { title: m.dinner_title || '', notes: m.dinner_notes || '' }
        };
      }
    });
    pending.upserts.forEach(function (entry, key) {
      if (!mealsMap[key] && localMeals[key]) mealsMap[key] = localMeals[key];
    });

    var nextJson = JSON.stringify(mealsMap);
    if (localStorage.getItem("iceland_meals_data_v1") === nextJson) return;
    window.safeJsonSet("iceland_meals_data_v1", mealsMap);
    if (!window.__isDraggingStep && typeof window.renderPlacesList === 'function') window.renderPlacesList();
  }

  function applyLuggageFromCloud(rows) {
    var pending = window.getPendingDomainOps('luggage');
    var localData = window.safeJsonGet("iceland_luggage_v3", { bag1: [], bag2: [] });
    var localById = new Map();
    ['bag1', 'bag2'].forEach(function (b) {
      (Array.isArray(localData[b]) ? localData[b] : []).forEach(function (it) { localById.set(String(it.id), { bag: b, item: it }); });
    });

    var grouped = { bag1: [], bag2: [] };
    var seen = new Set();
    rows.forEach(function (row) {
      var id = String(row.id);
      if (pending.deletes.has(id)) return;
      seen.add(id);
      if (pending.upserts.has(id) && localById.has(id)) {
        var loc = localById.get(id);
        grouped[loc.bag].push(loc.item);
        return;
      }
      var bId = row.bag_id === 'bag2' ? 'bag2' : 'bag1';
      grouped[bId].push({
        id: row.id,
        name: row.name,
        weight: Number.isFinite(Number(row.weight)) ? Math.max(0, Number(row.weight)) : 0,
        checked: !!row.is_checked
      });
    });
    pending.upserts.forEach(function (entry, id) {
      if (seen.has(id) || pending.deletes.has(id)) return;
      var loc = localById.get(id);
      if (loc) grouped[loc.bag].push(loc.item);
    });

    var nextJson = JSON.stringify(grouped);
    if (localStorage.getItem("iceland_luggage_v3") === nextJson) return;
    window.safeJsonSet("iceland_luggage_v3", grouped);
    if (typeof window.renderLuggage === 'function') window.renderLuggage();
  }

  function applyBudgetRowsFromCloud(rows) {
    if (typeof window.applyBudgetRowsFromCloud === 'function') {
      window.applyBudgetRowsFromCloud(rows);
    }
  }

  function applyTransportRowsFromCloud(rows) {
    if (typeof window.applyTransportRowsFromCloud === 'function') {
      window.applyTransportRowsFromCloud(rows);
    }
  }

  // ---------- Migration douce budget_v2 -> iceland_budget ----------
  async function maybeMigrateLegacyBudget(client, budgetRows, transportRows) {
    if (Array.isArray(budgetRows) && budgetRows.length > 0) return budgetRows;
    var legacy = (transportRows || []).find(function (r) { return r.id === 'budget_v2' && r.notes; });
    if (!legacy) return budgetRows || [];
    try {
      var parsed = JSON.parse(legacy.notes);
      var list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.items) ? parsed.items : null);
      if (!list || !list.length) return [];
      var migrated = list.map(function (it, idx) {
        var amt = it.amount === null || it.amount === undefined || it.amount === '' ? null : Number(it.amount);
        return {
          id: String(it.id || window.uid('b')),
          name: String(it.name || 'Dépense').trim(),
          amount: Number.isFinite(amt) && amt >= 0 ? amt : null,
          cat: ['transport','hebergement','activite','voiture','nourriture','autre'].includes(it.cat) ? it.cat : 'autre',
          phase: it.phase === 'place' ? 'place' : 'avant',
          booked: Boolean(it.booked),
          paid_corentin: Boolean(it.paidCorentin || it.paid_corentin || it.paidBy === 'both' || it.paidBy === 'corentin'),
          paid_amandine: Boolean(it.paidAmandine || it.paid_amandine || it.paidBy === 'both' || it.paidBy === 'amandine'),
          night: (Number.isInteger(Number(it.night)) && Number(it.night) >= 1 && Number(it.night) <= 7) ? Number(it.night) : null,
          position_order: idx + 1,
          deleted: false,
          updated_at: new Date().toISOString()
        };
      });
      var res = await client.from('iceland_budget').upsert(migrated);
      if (!res.error) {
        console.info('[sync] Migration budget_v2 -> iceland_budget réussie (' + migrated.length + ' lignes).');
        return migrated;
      }
    } catch (e) {
      console.warn('[sync] Migration budget_v2 ignorée :', e);
    }
    return budgetRows || [];
  }

  // ---------- Pull complet avec verrou isSyncing & contrôle d'erreurs ----------
  async function syncFromSupabase(silent) {
    var client = ensureSupabaseClient();
    if (!client) {
      setSyncStatus('offline', 'Client absent');
      return;
    }
    if (!navigator.onLine) {
      updateBadgeFromOutbox();
      return;
    }
    if (typeof window.isAppAuthorizedOnline === 'function' && !window.isAppAuthorizedOnline()) {
      return;
    }
    if (isSyncing) {
      pendingSyncAgain = true;
      return;
    }
    isSyncing = true;
    var hadError = false;

    try {
      if (!silent) setSyncStatus('syncing', 'Sync…');

      // 1) Push de la file d'attente locale AVANT tout pull
      var flushRes = await flushOutbox();
      if (!flushRes.ok) hadError = true;

      // 2) Pull ordonné de chaque table
      var results = await Promise.all([
        client.from('iceland_trip_config').select('*').eq('id', 'main').maybeSingle(),
        client.from('iceland_steps').select('*').order('date_key', { ascending: true }).order('position_order', { ascending: true }).order('id', { ascending: true }),
        client.from('iceland_lodgings').select('*').order('night', { ascending: true }),
        client.from('iceland_meals').select('*').order('date_key', { ascending: true }),
        client.from('iceland_packing_items').select('*').order('created_at', { ascending: true }).order('id', { ascending: true }),
        client.from('iceland_transport').select('*').order('id', { ascending: true }),
        client.from('iceland_budget').select('*').order('phase', { ascending: true }).order('position_order', { ascending: true }).order('id', { ascending: true })
      ]);

      var cfgR = results[0], stepsR = results[1], lodgR = results[2], mealsR = results[3], packR = results[4], trR = results[5], bdR = results[6];

      if (cfgR.error) { hadError = true; console.error('[sync] config:', cfgR.error); }
      else if (cfgR.data) applyTripConfig(cfgR.data);

      if (stepsR.error) { hadError = true; console.error('[sync] steps:', stepsR.error); }
      else if (Array.isArray(stepsR.data)) applyStepsFromCloud(stepsR.data);

      if (lodgR.error) { hadError = true; console.error('[sync] lodgings:', lodgR.error); }
      else if (Array.isArray(lodgR.data)) applyLodgingsFromCloud(lodgR.data);

      if (mealsR.error) { hadError = true; console.error('[sync] meals:', mealsR.error); }
      else if (Array.isArray(mealsR.data)) applyMealsFromCloud(mealsR.data);

      if (packR.error) { hadError = true; console.error('[sync] packing:', packR.error); }
      else if (Array.isArray(packR.data)) applyLuggageFromCloud(packR.data);

      if (trR.error) { hadError = true; console.error('[sync] transport:', trR.error); }
      else if (Array.isArray(trR.data)) applyTransportRowsFromCloud(trR.data);

      if (bdR.error) { hadError = true; console.error('[sync] budget:', bdR.error); }
      else if (Array.isArray(bdR.data)) {
        var finalBudget = await maybeMigrateLegacyBudget(client, bdR.data, trR.data || []);
        applyBudgetRowsFromCloud(finalBudget);
      }

      if (typeof window.refreshVaultFromSync === 'function') window.refreshVaultFromSync();

      var remaining = outboxCount();
      if (hadError) {
        setSyncStatus('err', remaining > 0 ? 'Erreur (' + remaining + ')' : 'Erreur sync');
      } else if (remaining > 0) {
        setSyncStatus('pending', 'En attente (' + remaining + ')');
      } else {
        setSyncStatus('ok', 'Synchronisé');
      }
      lastPollMs = Date.now();
    } catch (err) {
      console.warn('[sync] Échec global :', err);
      var rem = outboxCount();
      setSyncStatus(navigator.onLine ? 'err' : 'offline', navigator.onLine ? 'Erreur sync' : (rem > 0 ? 'Hors-ligne (' + rem + ')' : 'Hors-ligne'));
    } finally {
      isSyncing = false;
      if (pendingSyncAgain) {
        pendingSyncAgain = false;
        setTimeout(function () { syncFromSupabase(true); }, 250);
      }
    }
  }
  window.syncFromSupabase = syncFromSupabase;

  function scheduleDebouncedSync() {
    clearTimeout(debounceSyncTimer);
    debounceSyncTimer = setTimeout(function () {
      if (navigator.onLine) syncFromSupabase(true);
    }, 600);
  }

  // ---------- Realtime anti-doublon avec statut & polling adaptatif ----------
  function initSupabaseRealtime() {
    var client = ensureSupabaseClient();
    if (!client || realtimeChannel) return;

    realtimeChannel = client
      .channel('islande-realtime-v2')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'iceland_trip_config' }, function () { scheduleDebouncedSync(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'iceland_steps' }, function () { scheduleDebouncedSync(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'iceland_lodgings' }, function () { scheduleDebouncedSync(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'iceland_meals' }, function () { scheduleDebouncedSync(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'iceland_packing_items' }, function () { scheduleDebouncedSync(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'iceland_transport' }, function () { scheduleDebouncedSync(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'iceland_budget' }, function () { scheduleDebouncedSync(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'iceland_vault_docs' }, function () {
        if (typeof window.refreshVaultFromSync === 'function') window.refreshVaultFromSync();
      })
      .subscribe(function (status) {
        isRealtimeHealthy = (status === 'SUBSCRIBED');
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          isRealtimeHealthy = false;
        }
      });

    if (!pollTimer) {
      pollTimer = setInterval(function () {
        if (document.hidden || !navigator.onLine) return;
        if (typeof window.isAppAuthorizedOnline === 'function' && !window.isAppAuthorizedOnline()) return;
        var interval = isRealtimeHealthy ? 120000 : 25000;
        if (outboxCount() > 0 || Date.now() - lastPollMs >= interval) {
          syncFromSupabase(true);
        }
      }, 15000);
    }
  }
  window.initSupabaseRealtime = initSupabaseRealtime;

  window.stopSupabaseRealtime = function () {
    var client = ensureSupabaseClient();
    if (realtimeChannel && client) {
      try { client.removeChannel(realtimeChannel); } catch (e) {}
    }
    realtimeChannel = null;
    isRealtimeHealthy = false;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  window.addEventListener('online', function () {
    if (typeof window.refreshAuthOnOnline === 'function') window.refreshAuthOnOnline();
    scheduleDebouncedSync();
  });
  window.addEventListener('offline', updateBadgeFromOutbox);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && navigator.onLine) scheduleDebouncedSync();
  });
  window.addEventListener('focus', function () {
    if (navigator.onLine && Date.now() - lastPollMs > 8000) scheduleDebouncedSync();
  });
})();

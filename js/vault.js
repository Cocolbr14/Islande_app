// =========================================================================
// COFFRE-FORT CHIFFRÉ DE BOUT EN BOUT (Web Crypto AES-256-GCM + IndexedDB)
// - Phrase secrète gardée uniquement en mémoire (jamais localStorage / serveur)
// - Blobs chiffrés uniquement en Supabase Storage privé + IndexedDB hors-ligne
// - Aucun cache HTTP Service Worker
// =========================================================================
(function () {
  'use strict';

  var BUCKET = 'iceland_vault';
  var TABLE = 'iceland_vault_docs';
  var PBKDF2_ITERATIONS = 250000;
  var MAX_BYTES = 10 * 1024 * 1024; // 10 Mo
  var IDB_NAME = 'islande_vault_idb_v1';
  var IDB_STORE = 'encrypted_blobs';
  var META_CACHE_KEY = 'islande_vault_meta_v1';
  var ALLOWED_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
  var CAT_LABELS = {
    identite: { label: 'Identité', emoji: '🪪' },
    hebergement: { label: 'Hébergement', emoji: '🌙' },
    vol: { label: 'Vol', emoji: '✈️' },
    voiture: { label: 'Voiture', emoji: '🚗' },
    assurance: { label: 'Assurance', emoji: '🛡️' },
    autre: { label: 'Autre', emoji: '📄' }
  };

  var vaultPassphrase = null; // STRICTEMENT en mémoire
  var verifierCache = null;   // { salt, iv, ct } depuis iceland_trip_config
  var activeCategory = 'all';
  var activeBlobUrls = new Set();
  var activeShareFile = null;
  var activeShareTitle = '';
  var useShareOnOpenLink = false;
  var localCachedIds = new Set();
  var docsMeta = [];
  var $ = function (id) { return document.getElementById(id); };

  // ---------- IndexedDB (blobs chiffrés uniquement) ----------
  function openIdb() {
    return new Promise(function (resolve, reject) {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB indisponible')); return; }
      var req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('Erreur IndexedDB')); };
    });
  }

  async function idbPutBlob(id, bytes, sizeBytes) {
    var db = await openIdb();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({ id: String(id), ct: bytes, size: sizeBytes || bytes.byteLength, savedAt: Date.now() });
      tx.oncomplete = function () { db.close(); resolve(); };
      tx.onerror = function () { db.close(); reject(tx.error); };
    });
  }

  async function idbGetBlob(id) {
    var db = await openIdb();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(IDB_STORE, 'readonly');
      var req = tx.objectStore(IDB_STORE).get(String(id));
      req.onsuccess = function () { db.close(); resolve(req.result ? req.result.ct : null); };
      req.onerror = function () { db.close(); reject(req.error); };
    });
  }

  async function idbDeleteBlob(id) {
    var db = await openIdb();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(String(id));
      tx.oncomplete = function () { db.close(); resolve(); };
      tx.onerror = function () { db.close(); reject(tx.error); };
    });
  }

  async function idbListStats() {
    try {
      var db = await openIdb();
      return await new Promise(function (resolve, reject) {
        var tx = db.transaction(IDB_STORE, 'readonly');
        var req = tx.objectStore(IDB_STORE).getAll();
        req.onsuccess = function () {
          db.close();
          var rows = req.result || [];
          var ids = new Set();
          var total = 0;
          rows.forEach(function (r) { ids.add(String(r.id)); total += Number(r.size || (r.ct ? r.ct.byteLength : 0)) || 0; });
          resolve({ ids: ids, totalBytes: total });
        };
        req.onerror = function () { db.close(); reject(req.error); };
      });
    } catch (e) {
      return { ids: new Set(), totalBytes: 0 };
    }
  }

  async function idbClearAll() {
    var db = await openIdb();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = function () { db.close(); resolve(); };
      tx.onerror = function () { db.close(); reject(tx.error); };
    });
  }

  // ---------- Web Crypto AES-256-GCM + PBKDF2-SHA256 (250 000 itérations) ----------
  async function deriveAesKey(passphrase, saltBytes) {
    var enc = new TextEncoder();
    var mat = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: saltBytes, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
      mat,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptBytes(passphrase, plainBuffer) {
    var salt = new Uint8Array(16);
    var iv = new Uint8Array(12); // 96 bits
    crypto.getRandomValues(salt);
    crypto.getRandomValues(iv);
    var key = await deriveAesKey(passphrase, salt);
    var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, plainBuffer);
    return { salt: window.bytesToBase64(salt), iv: window.bytesToBase64(iv), ct: ct };
  }

  async function decryptBytes(passphrase, saltB64, ivB64, ctBuffer) {
    var salt = window.base64ToBytes(saltB64);
    var iv = window.base64ToBytes(ivB64);
    var key = await deriveAesKey(passphrase, salt);
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, ctBuffer);
  }

  // Vérification magic bytes + MIME
  async function validateUploadFile(file) {
    if (!file) throw new Error('Aucun fichier sélectionné.');
    if (file.size <= 0) throw new Error('Fichier vide.');
    if (file.size > MAX_BYTES) throw new Error('Fichier trop lourd (maximum 10 Mo).');

    var mime = file.type || '';
    if (!mime) {
      var low = (file.name || '').toLowerCase();
      if (low.endsWith('.pdf')) mime = 'application/pdf';
      else if (low.endsWith('.jpg') || low.endsWith('.jpeg')) mime = 'image/jpeg';
      else if (low.endsWith('.png')) mime = 'image/png';
      else if (low.endsWith('.webp')) mime = 'image/webp';
    }
    if (!ALLOWED_MIMES.has(mime)) {
      throw new Error('Format non pris en charge (PDF, JPG, PNG ou WEBP uniquement).');
    }

    var head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    var isPdf = head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46; // %PDF
    var isJpg = head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF;
    var isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4E && head[3] === 0x47;
    var isWebp = head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
                 head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50;

    if ((mime === 'application/pdf' && !isPdf) ||
        (mime === 'image/jpeg' && !isJpg) ||
        (mime === 'image/png' && !isPng) ||
        (mime === 'image/webp' && !isWebp)) {
      throw new Error('Le contenu du fichier ne correspond pas au format annoncé.');
    }
    return mime;
  }

  function formatBytes(b) {
    var n = Number(b) || 0;
    if (n < 1024) return n + ' o';
    if (n < 1048576) return (n / 1024).toFixed(0) + ' Ko';
    return (n / 1048576).toFixed(1).replace('.', ',') + ' Mo';
  }

  function revokeAllBlobUrls() {
    activeBlobUrls.forEach(function (u) {
      try { URL.revokeObjectURL(u); } catch (e) {}
    });
    activeBlobUrls.clear();
  }

  function showErr(elId, msg) {
    var el = $(elId);
    if (!el) return;
    if (!msg) { el.classList.add('hidden'); el.textContent = ''; return; }
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function loadMetaCache() {
    var cached = window.safeJsonGet(META_CACHE_KEY, []);
    docsMeta = Array.isArray(cached) ? cached : [];
  }
  loadMetaCache();

  function getVerifier() {
    if (verifierCache && verifierCache.ct && verifierCache.iv && verifierCache.salt) return verifierCache;
    var cfg = window.getTripConfig ? window.getTripConfig() : null;
    if (cfg && cfg.vault_verifier && cfg.vault_verifier.ct) return cfg.vault_verifier;
    return null;
  }

  window.applyVaultVerifierFromConfig = function (v) {
    verifierCache = (v && v.ct && v.iv && v.salt) ? v : null;
    updateLockedUIState();
  };

  function updateLockedUIState() {
    var unlocked = Boolean(vaultPassphrase);
    var pill = $('vaultStatePill');
    if (pill) {
      pill.textContent = unlocked ? 'Déverrouillé' : 'Verrouillé';
      pill.classList.toggle('open', unlocked);
    }
    $('vaultLockedView')?.classList.toggle('hidden', unlocked);
    $('vaultUnlockedView')?.classList.toggle('hidden', !unlocked);

    var needsInit = !getVerifier() && docsMeta.length === 0;
    $('vaultConfirmWrap')?.classList.toggle('hidden', !needsInit);
    var subBtn = $('vaultUnlockSubmit');
    if (subBtn) subBtn.textContent = needsInit ? 'Initialiser le coffre' : 'Déverrouiller';
    var desc = $('vaultUnlockDesc');
    if (desc) {
      desc.textContent = needsInit
        ? "Première ouverture : choisissez une phrase secrète partagée entre vous deux. Elle ne quittera jamais vos appareils en clair."
        : "Saisissez la phrase secrète partagée du coffre. Elle reste uniquement en mémoire (jamais enregistrée en clair).";
    }
  }

  async function fetchDocsMeta() {
    var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
    if (client && navigator.onLine && typeof window.isAppAuthorizedOnline === 'function' && window.isAppAuthorizedOnline()) {
      try {
        var res = await client
          .from(TABLE)
          .select('*')
          .is('deleted_at', null)
          .order('created_at', { ascending: false });
        if (res.error) {
          showErr('vaultListErr', 'Erreur chargement métadonnées : ' + res.error.message);
        } else if (Array.isArray(res.data)) {
          docsMeta = res.data;
          window.safeJsonSet(META_CACHE_KEY, docsMeta);
          showErr('vaultListErr', '');
          if (typeof window.renderLodgings === 'function') window.renderLodgings();
        }
      } catch (e) {
        showErr('vaultListErr', 'Hors-ligne : affichage des documents enregistrés localement.');
      }
    }
    var stats = await idbListStats();
    localCachedIds = stats.ids;
    var usageEl = $('vaultOfflineUsage');
    if (usageEl) usageEl.textContent = 'Cache chiffré local : ' + formatBytes(stats.totalBytes);
    renderDocsList();
  }

  window.getVaultDocsForNight = function (nightNum) {
    var n = Number(nightNum);
    if (!n) return [];
    return docsMeta.filter(function (d) { return !d.deleted_at && Number(d.linked_night) === n; });
  };

  window.openVaultDocFromOutside = async function (docId) {
    if (typeof window.openChapter === 'function') window.openChapter('vault-section');
    setTimeout(function () {
      document.getElementById('vault-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 300);
    if (!vaultPassphrase) {
      if (window.showToast) window.showToast('Saisissez la phrase secrète du coffre pour lire le PDF');
      setTimeout(function () { $('vaultPassphraseInput')?.focus(); }, 450);
      return;
    }
    await openDocPreview(docId);
  };

  function renderDocsList() {
    var listEl = $('vaultDocsList');
    if (!listEl) return;
    var q = ($('vaultSearchInput')?.value || '').trim().toLowerCase();

    var filtered = docsMeta.filter(function (d) {
      if (activeCategory !== 'all' && d.category !== activeCategory) return false;
      if (q && !String(d.title || '').toLowerCase().includes(q) && !String(d.original_name || '').toLowerCase().includes(q)) return false;
      return true;
    });

    if (!filtered.length) {
      listEl.innerHTML = '<p class="empty-note">Aucun document chiffré dans cette vue.</p>';
      return;
    }

    listEl.innerHTML = filtered.map(function (d) {
      var cat = CAT_LABELS[d.category] || CAT_LABELS.autre;
      var cached = localCachedIds.has(String(d.id));
      var safeId = window.escapeHtml(d.id);
      var nightBadge = d.linked_night ? '<span class="vault-pill night-link">Nuit ' + Number(d.linked_night) + '</span>' : '';
      var offBadge = cached
        ? '<span class="vault-pill offline-ok">✓ Hors-ligne</span>'
        : '<span class="vault-pill">Cloud</span>';

      return (
        '<article class="vault-card" data-doc-id="' + safeId + '">' +
          '<div class="vault-card-top">' +
            '<span class="vault-ico" aria-hidden="true">' + cat.emoji + '</span>' +
            '<div class="vault-main">' +
              '<strong>' + window.escapeHtml(d.title) + '</strong>' +
              '<div class="vault-meta">' +
                '<span class="vault-pill">' + window.escapeHtml(cat.label) + '</span>' +
                offBadge +
                nightBadge +
                '<span>' + window.escapeHtml(formatBytes(d.size_bytes)) + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="vault-actions">' +
            '<button type="button" class="btn-aurora sm" data-vault-act="open" data-doc-id="' + safeId + '">Ouvrir</button>' +
            '<button type="button" class="btn-ghost sm" data-vault-act="offline" data-doc-id="' + safeId + '">' + (cached ? 'Retirer hors-ligne' : 'Sauver hors-ligne') + '</button>' +
            '<button type="button" class="btn-quiet danger" data-vault-act="delete" data-doc-id="' + safeId + '" aria-label="Supprimer"><i data-lucide="trash-2"></i></button>' +
          '</div>' +
        '</article>'
      );
    }).join('');
    if (window.refreshIcons) window.refreshIcons(listEl);
  }

  async function fetchCiphertextForDoc(doc) {
    // 1) Cache chiffré local IndexedDB d'abord (instantané + hors-ligne)
    try {
      var cached = await idbGetBlob(doc.id);
      if (cached) return cached;
    } catch (e) {}

    // 2) Sinon téléchargement depuis Supabase Storage privé
    var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
    if (!client || !navigator.onLine) {
      throw new Error("Document absent du cache hors-ligne et aucun réseau disponible.");
    }
    var res = await client.storage.from(BUCKET).download(doc.storage_path);
    if (res.error || !res.data) {
      throw new Error('Téléchargement impossible : ' + (res.error ? res.error.message : 'inconnu'));
    }
    return await res.data.arrayBuffer();
  }

  function isMobilePdfFallback() {
    var ua = navigator.userAgent || '';
    var isTouchMobile = /android|iphone|ipad|ipod/i.test(ua);
    // Chrome Android renvoie pdfViewerEnabled === false et affiche une page grise cassée sur les iframes blob: PDF
    return navigator.pdfViewerEnabled === false || isTouchMobile;
  }

  function buildSafeFilename(doc, mime) {
    var base = String(doc.original_name || doc.title || 'document')
      .replace(/[^\w.\- ()éèêàùîôç]/gi, '_')
      .trim() || 'document';
    if (mime === 'application/pdf' && !/\.pdf$/i.test(base)) base += '.pdf';
    else if (mime === 'image/jpeg' && !/\.jpe?g$/i.test(base)) base += '.jpg';
    else if (mime === 'image/png' && !/\.png$/i.test(base)) base += '.png';
    else if (mime === 'image/webp' && !/\.webp$/i.test(base)) base += '.webp';
    return base;
  }

  function canShareFile(file) {
    try {
      return Boolean(file && typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] }));
    } catch (e) {
      return false;
    }
  }

  async function shareActiveFile() {
    if (!activeShareFile) return;
    try {
      await navigator.share({
        files: [activeShareFile],
        title: activeShareTitle || activeShareFile.name
      });
    } catch (err) {
      if (err && err.name !== 'AbortError') {
        showErr('vaultListErr', "Ouverture via l'application externe impossible. Essayez « Télécharger ».");
      }
    }
  }

  function renderPdfIframe(body, url, title) {
    body.textContent = '';
    var ifr = document.createElement('iframe');
    ifr.src = url;
    ifr.title = title || 'PDF';
    body.appendChild(ifr);
  }

  function renderMobilePdfCard(body, doc, url, safeName, fileObj) {
    body.textContent = '';
    var card = document.createElement('div');
    card.className = 'vault-pdf-fallback';

    var ico = document.createElement('div');
    ico.className = 'vault-pdf-ico';
    ico.setAttribute('aria-hidden', 'true');
    ico.textContent = '📄';

    var h4 = document.createElement('h4');
    h4.textContent = doc.title || safeName;

    var p = document.createElement('p');
    p.textContent = "Ce navigateur mobile n'affiche pas les PDF déchiffrés directement dans la fenêtre. Ouvrez-le dans votre lecteur PDF ou enregistrez-le sur le téléphone.";

    var actions = document.createElement('div');
    actions.className = 'vault-pdf-actions';

    var shareable = canShareFile(fileObj);
    if (shareable) {
      var shareBtn = document.createElement('button');
      shareBtn.type = 'button';
      shareBtn.className = 'btn-aurora';
      shareBtn.textContent = 'Ouvrir dans mon lecteur PDF';
      shareBtn.addEventListener('click', shareActiveFile);
      actions.appendChild(shareBtn);
    }

    var dlBtn = document.createElement('a');
    dlBtn.className = shareable ? 'btn-ghost' : 'btn-aurora';
    dlBtn.href = url;
    dlBtn.download = safeName;
    dlBtn.textContent = 'Télécharger le PDF (' + formatBytes(doc.size_bytes) + ')';
    actions.appendChild(dlBtn);

    var tryBtn = document.createElement('button');
    tryBtn.type = 'button';
    tryBtn.className = 'btn-quiet';
    tryBtn.textContent = "Tenter l'aperçu intégré quand même";
    tryBtn.addEventListener('click', function () {
      renderPdfIframe(body, url, doc.title || 'PDF');
    });
    actions.appendChild(tryBtn);

    card.appendChild(ico);
    card.appendChild(h4);
    card.appendChild(p);
    card.appendChild(actions);
    body.appendChild(card);
  }

  async function openDocPreview(docId) {
    if (!vaultPassphrase) {
      showErr('vaultListErr', 'Coffre verrouillé.');
      return;
    }
    var doc = docsMeta.find(function (d) { return String(d.id) === String(docId); });
    if (!doc) return;

    showErr('vaultListErr', '');
    try {
      var ct = await fetchCiphertextForDoc(doc);
      var plain = await decryptBytes(vaultPassphrase, doc.salt, doc.iv, ct);
      var mime = ALLOWED_MIMES.has(doc.mime_type) ? doc.mime_type : 'application/octet-stream';
      var safeName = buildSafeFilename(doc, mime);
      var blob = new Blob([plain], { type: mime });
      var url = URL.createObjectURL(blob);
      activeBlobUrls.add(url);

      try {
        activeShareFile = (typeof File === 'function') ? new File([plain], safeName, { type: mime }) : null;
      } catch (e) {
        activeShareFile = null;
      }
      activeShareTitle = doc.title || safeName;

      var body = $('vaultPreviewBody');
      if (body) {
        body.textContent = '';
        if (mime === 'application/pdf') {
          if (isMobilePdfFallback()) {
            renderMobilePdfCard(body, doc, url, safeName, activeShareFile);
          } else {
            renderPdfIframe(body, url, doc.title || 'PDF');
          }
        } else {
          var img = document.createElement('img');
          img.src = url;
          img.alt = doc.title || 'Image';
          body.appendChild(img);
        }
      }
      var titleEl = $('vaultPreviewTitle');
      if (titleEl) titleEl.textContent = doc.title || 'Document';
      var metaEl = $('vaultPreviewMeta');
      if (metaEl) metaEl.textContent = safeName + ' · ' + formatBytes(doc.size_bytes);

      var shareable = (mime === 'application/pdf' && canShareFile(activeShareFile));
      useShareOnOpenLink = shareable;

      var openLink = $('vaultOpenTabLink');
      if (openLink) {
        openLink.href = url;
        openLink.textContent = shareable ? 'Ouvrir / Partager' : 'Ouvrir';
      }
      var dlLink = $('vaultDownloadLink');
      if (dlLink) {
        dlLink.href = url;
        dlLink.download = safeName;
      }

      if (window.openModalEl) window.openModalEl('vaultPreviewModal');
    } catch (err) {
      if (err && err.name === 'OperationError') {
        showErr('vaultListErr', 'Phrase secrète incorrecte pour ce document.');
      } else {
        showErr('vaultListErr', err && err.message ? err.message : 'Erreur de déchiffrement.');
      }
    }
  }

  function closeDocPreview() {
    var body = $('vaultPreviewBody');
    if (body) {
      var ifr = body.querySelector('iframe');
      if (ifr) ifr.src = 'about:blank';
      var img = body.querySelector('img');
      if (img) img.removeAttribute('src');
      body.textContent = '';
    }
    var openLink = $('vaultOpenTabLink');
    if (openLink) openLink.removeAttribute('href');
    var dlLink = $('vaultDownloadLink');
    if (dlLink) dlLink.removeAttribute('href');
    activeShareFile = null;
    activeShareTitle = '';
    useShareOnOpenLink = false;
    revokeAllBlobUrls();
    if (window.closeModalEl) window.closeModalEl('vaultPreviewModal');
  }

  async function toggleOfflineCopy(docId) {
    var doc = docsMeta.find(function (d) { return String(d.id) === String(docId); });
    if (!doc) return;
    try {
      if (localCachedIds.has(String(doc.id))) {
        await idbDeleteBlob(doc.id);
        if (window.showToast) window.showToast('Copie locale supprimée (conservé sur le cloud)');
      } else {
        var ct = await fetchCiphertextForDoc(doc);
        await idbPutBlob(doc.id, ct, ct.byteLength);
        if (window.showToast) window.showToast('Copie chiffrée disponible hors-ligne ✓');
      }
      await fetchDocsMeta();
    } catch (e) {
      showErr('vaultListErr', e && e.message ? e.message : 'Impossible de mettre en cache hors-ligne.');
    }
  }

  async function deleteDoc(docId) {
    var doc = docsMeta.find(function (d) { return String(d.id) === String(docId); });
    if (!doc) return;
    if (!confirm('Supprimer définitivement « ' + doc.title + ' » du coffre-fort ?')) return;
    var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
    if (!client || !navigator.onLine) {
      showErr('vaultListErr', 'Connexion réseau requise pour supprimer un fichier du coffre.');
      return;
    }
    try {
      await client.storage.from(BUCKET).remove([doc.storage_path]);
      var delRes = await client.from(TABLE).delete().eq('id', doc.id);
      if (delRes.error) throw delRes.error;
      try { await idbDeleteBlob(doc.id); } catch (e) {}
      if (window.notifyLocalSync) window.notifyLocalSync('vault');
      await fetchDocsMeta();
      if (window.showToast) window.showToast('Document supprimé');
    } catch (e) {
      showErr('vaultListErr', 'Erreur suppression : ' + (e && e.message ? e.message : 'inconnue'));
    }
  }

  async function handleUnlockSubmit(e) {
    e.preventDefault();
    showErr('vaultUnlockErr', '');
    var pass = $('vaultPassphraseInput')?.value || '';
    if (pass.length < 8) {
      showErr('vaultUnlockErr', 'Utilisez une phrase secrète d’au moins 8 caractères.');
      return;
    }

    var verifier = getVerifier();
    var needsInit = !verifier && docsMeta.length === 0;
    if (needsInit) {
      var confirmVal = $('vaultPassphraseConfirm')?.value || '';
      if (pass !== confirmVal) {
        showErr('vaultUnlockErr', 'Les deux phrases secrètes ne correspondent pas.');
        return;
      }
      var canary = new TextEncoder().encode(JSON.stringify({ ok: 'islande-vault-v1', ts: Date.now() }));
      var enc = await encryptBytes(pass, canary.buffer);
      var verifierObj = { salt: enc.salt, iv: enc.iv, ct: window.bytesToBase64(new Uint8Array(enc.ct)) };
      verifierCache = verifierObj;
      var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
      if (client && navigator.onLine) {
        await client.from('iceland_trip_config').upsert([{ id: 'main', vault_verifier: verifierObj, updated_at: new Date().toISOString() }]);
      }
    } else if (verifier) {
      try {
        var dec = await decryptBytes(pass, verifier.salt, verifier.iv, window.base64ToBytes(verifier.ct).buffer);
        var txt = new TextDecoder().decode(dec);
        if (!txt.includes('islande-vault-v1')) throw new Error('Bad verifier');
      } catch (err) {
        showErr('vaultUnlockErr', 'Phrase secrète incorrecte.');
        return;
      }
    }

    vaultPassphrase = pass;
    if ($('vaultPassphraseInput')) $('vaultPassphraseInput').value = '';
    if ($('vaultPassphraseConfirm')) $('vaultPassphraseConfirm').value = '';
    updateLockedUIState();
    await fetchDocsMeta();
    if (window.showToast) window.showToast('Coffre-fort déverrouillé en mémoire');
  }

  async function handleUploadSubmit(e) {
    e.preventDefault();
    showErr('vaultUploadErr', '');
    if (!vaultPassphrase) { showErr('vaultUploadErr', 'Déverrouillez le coffre.'); return; }
    var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
    if (!client || !navigator.onLine) {
      showErr('vaultUploadErr', 'Connexion requise pour téléverser vers le coffre privé.');
      return;
    }

    var title = ($('vaultDocTitle')?.value || '').trim();
    var category = $('vaultDocCat')?.value || 'autre';
    var nightVal = $('vaultDocNight')?.value || '';
    var linkedNight = nightVal ? Number(nightVal) : null;
    var keepOffline = Boolean($('vaultKeepOffline')?.checked);
    var file = $('vaultFileInput')?.files ? $('vaultFileInput').files[0] : null;
    if (!title) { showErr('vaultUploadErr', 'Indiquez un titre court.'); return; }

    var btn = $('vaultUploadSubmit');
    if (btn) { btn.disabled = true; btn.textContent = 'Chiffrement…'; }

    try {
      var mime = await validateUploadFile(file);
      var plainBuf = await file.arrayBuffer();
      var enc = await encryptBytes(vaultPassphrase, plainBuf);
      var docId = window.uid('').replace(/^_/, '');
      // Ensure valid UUID v4 fallback format for Postgres uuid column
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(docId)) {
        throw new Error('Génération UUID indisponible sur ce navigateur.');
      }
      var storagePath = 'trip/' + docId + '.bin';

      if (btn) btn.textContent = 'Envoi chiffré…';
      var upRes = await client.storage.from(BUCKET).upload(storagePath, new Blob([enc.ct], { type: 'application/octet-stream' }), {
        contentType: 'application/octet-stream',
        upsert: false
      });
      if (upRes.error) throw new Error('Storage : ' + upRes.error.message);

      var user = window.getCurrentAuthUser ? window.getCurrentAuthUser() : null;
      var metaRow = {
        id: docId,
        title: title,
        category: Object.prototype.hasOwnProperty.call(CAT_LABELS, category) ? category : 'autre',
        linked_night: (linkedNight >= 1 && linkedNight <= 7) ? linkedNight : null,
        original_name: file.name || 'document',
        mime_type: mime,
        size_bytes: file.size,
        storage_path: storagePath,
        iv: enc.iv,
        salt: enc.salt,
        enc_version: 1,
        uploaded_by: user ? user.id : null
      };
      var insRes = await client.from(TABLE).insert([metaRow]);
      if (insRes.error) {
        await client.storage.from(BUCKET).remove([storagePath]);
        throw new Error('Base de données : ' + insRes.error.message);
      }

      if (keepOffline) {
        try { await idbPutBlob(docId, enc.ct, enc.ct.byteLength); } catch (err) {}
      }

      $('vaultUploadForm')?.reset();
      $('vaultUploadForm')?.classList.add('hidden');
      if (window.notifyLocalSync) window.notifyLocalSync('vault');
      await fetchDocsMeta();
      if (window.showToast) window.showToast('Document chiffré & enregistré ✓');
    } catch (err) {
      showErr('vaultUploadErr', err && err.message ? err.message : 'Erreur lors du chiffrement/envoi.');
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = 'Chiffrer & envoyer'; }
    }
  }

  async function exportEncryptedVault() {
    if (!docsMeta.length) { if (window.showToast) window.showToast('Coffre vide'); return; }
    var bundle = { format: 'islande-vault-encrypted-v1', exportedAt: new Date().toISOString(), iterations: PBKDF2_ITERATIONS, docs: [] };
    for (var i = 0; i < docsMeta.length; i++) {
      var d = docsMeta[i];
      try {
        var ct = await fetchCiphertextForDoc(d);
        bundle.docs.push({
          id: d.id, title: d.title, category: d.category, linked_night: d.linked_night,
          original_name: d.original_name, mime_type: d.mime_type, size_bytes: d.size_bytes,
          iv: d.iv, salt: d.salt, enc_version: d.enc_version,
          ct: window.bytesToBase64(new Uint8Array(ct))
        });
      } catch (e) {}
    }
    var blob = new Blob([JSON.stringify(bundle)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'islande-coffre-chiffre-' + new Date().toISOString().slice(0, 10) + '.ivault';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function lockVault() {
    vaultPassphrase = null;
    closeDocPreview();
    revokeAllBlobUrls();
    $('vaultUploadForm')?.classList.add('hidden');
    if ($('vaultDocsList')) $('vaultDocsList').textContent = '';
    updateLockedUIState();
  }

  function wireVault() {
    $('vaultUnlockForm')?.addEventListener('submit', handleUnlockSubmit);
    $('vaultLockBtn')?.addEventListener('click', lockVault);
    $('vaultToggleUploadBtn')?.addEventListener('click', function () {
      $('vaultUploadForm')?.classList.toggle('hidden');
    });
    $('vaultCancelUploadBtn')?.addEventListener('click', function () {
      $('vaultUploadForm')?.classList.add('hidden');
    });
    $('vaultUploadForm')?.addEventListener('submit', handleUploadSubmit);
    $('vaultDocCat')?.addEventListener('change', function (e) {
      $('vaultNightFieldWrap')?.classList.toggle('hidden', e.target.value !== 'hebergement');
    });
    $('vaultSearchInput')?.addEventListener('input', renderDocsList);
    $('vaultPurgeCacheBtn')?.addEventListener('click', async function () {
      if (!confirm('Purger les copies chiffrées stockées localement sur cet appareil ? (Vos fichiers restent en sécurité sur le cloud.)')) return;
      try {
        await idbClearAll();
        await fetchDocsMeta();
        if (window.showToast) window.showToast('Cache local purgé');
      } catch (e) {}
    });
    $('vaultExportEncBtn')?.addEventListener('click', exportEncryptedVault);

    document.querySelectorAll('[data-vault-cat]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeCategory = btn.dataset.vaultCat || 'all';
        document.querySelectorAll('[data-vault-cat]').forEach(function (b) {
          b.classList.toggle('on', b.dataset.vaultCat === activeCategory);
        });
        renderDocsList();
      });
    });

    $('vaultDocsList')?.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-vault-act]');
      if (!btn) return;
      var act = btn.dataset.vaultAct;
      var id = btn.dataset.docId;
      if (act === 'open') openDocPreview(id);
      else if (act === 'offline') toggleOfflineCopy(id);
      else if (act === 'delete') deleteDoc(id);
    });

    // Sort la modale de <main> (z-index: 4) pour qu'elle passe au-dessus de #topbar et #mobileBottomNav
    var previewModal = $('vaultPreviewModal');
    if (previewModal && previewModal.parentElement !== document.body) {
      document.body.appendChild(previewModal);
    }
    $('vaultOpenTabLink')?.addEventListener('click', function (ev) {
      if (useShareOnOpenLink && activeShareFile) {
        ev.preventDefault();
        shareActiveFile();
      }
    });
    $('closeVaultPreviewBtn')?.addEventListener('click', closeDocPreview);
    if (window.wireModal) window.wireModal('vaultPreviewModal', closeDocPreview);

    updateLockedUIState();
    // Précharge les métadonnées pour afficher les liens PDF sur les cartes d'hébergement
    fetchDocsMeta();
  }

  window.refreshVaultFromSync = function () {
    fetchDocsMeta();
  };
  window.Vault = {
    lock: lockVault,
    isUnlocked: function () { return Boolean(vaultPassphrase); },
    refresh: fetchDocsMeta
  };

  wireVault();
})();

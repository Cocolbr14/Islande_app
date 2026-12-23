// =========================================================================
// AUTH & VERROU SIMPLE : CODE PIN UNIQUE PARTAGÉ (ZÉRO E-MAIL / ZÉRO COMPTE)
// - Compatible Proton Pass (vrai <form> avec input name="password" autocomplete="current-password")
// - Côté serveur : session anonyme Supabase + RPC SECURITY DEFINER unlock_trip_with_pin(p_pin)
//   qui vérifie le hash bcrypt et ajoute auth.uid() dans public.trip_members (RLS strict intact).
// - Côté hors-ligne : hash local PBKDF2-SHA256 (aucun PIN en clair dans le code ni localStorage).
// - Biométrie WebAuthn optionnelle après le premier déverrouillage.
// =========================================================================
(function () {
  'use strict';

  var PIN_KEY = 'islande_pin_meta_v2';
  var FAIL_KEY = 'islande_pin_fails_v2';
  var BIO_KEY = 'islande_bio_meta_v2';
  var PREFS_KEY = 'islande_lock_prefs_v1';
  var MEMBER_OK_KEY = 'islande_member_ok';
  var PIN_ITERATIONS = 210000;
  var MAX_LOCAL_FAILS = 8;

  var currentUser = null;
  var isAuthorizedMember = false;
  var cooldownTimer = null;
  var idleTimer = null;
  var bioSupported = false;
  var appHydratedOnce = false;
  var isSubmitting = false;

  var root = document.documentElement;
  var $ = function (id) { return document.getElementById(id); };

  function getPrefs() {
    var d = { autoLockMin: 5, lockOnHide: false };
    var p = window.safeJsonGet(PREFS_KEY, d);
    return {
      autoLockMin: Number.isFinite(Number(p && p.autoLockMin)) ? Number(p.autoLockMin) : 5,
      lockOnHide: Boolean(p && p.lockOnHide)
    };
  }
  function savePrefs(p) { window.safeJsonSet(PREFS_KEY, p); }

  function getPinMeta() {
    var m = window.safeJsonGet(PIN_KEY, null);
    return (m && m.salt && m.hash) ? m : null;
  }

  function getFailState() {
    var f = window.safeJsonGet(FAIL_KEY, { count: 0, lockedUntil: 0 });
    return {
      count: Number(f && f.count) || 0,
      lockedUntil: Number(f && f.lockedUntil) || 0
    };
  }
  function setFailState(s) { window.safeJsonSet(FAIL_KEY, s); }

  function getBioMeta() {
    var b = window.safeJsonGet(BIO_KEY, null);
    return (b && b.enabled && b.credentialId) ? b : null;
  }

  async function hashPin(pin, saltBytes, iterations) {
    var enc = new TextEncoder();
    var keyMat = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
    var bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: saltBytes, iterations: iterations || PIN_ITERATIONS, hash: 'SHA-256' },
      keyMat,
      256
    );
    return window.bytesToBase64(new Uint8Array(bits));
  }

  async function saveLocalPinHash(pin) {
    var salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    var hash = await hashPin(pin, salt, PIN_ITERATIONS);
    window.safeJsonSet(PIN_KEY, {
      salt: window.bytesToBase64(salt),
      hash: hash,
      iterations: PIN_ITERATIONS,
      savedAt: new Date().toISOString()
    });
  }

  async function matchesLocalPin(pin) {
    var meta = getPinMeta();
    if (!meta) return false;
    var salt = window.base64ToBytes(meta.salt);
    var computed = await hashPin(pin, salt, meta.iterations || PIN_ITERATIONS);
    return computed === meta.hash;
  }

  function setLockMsg(text, kind) {
    var el = $('lockMessage');
    if (!el) return;
    if (!text) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.textContent = text;
    el.className = 'lock-msg' + (kind ? ' ' + kind : '');
    el.classList.remove('hidden');
  }

  function shakePinField() {
    var wrap = document.querySelector('.pin-field-wrap');
    if (!wrap) return;
    wrap.classList.remove('shake');
    void wrap.offsetWidth;
    wrap.classList.add('shake');
  }

  function setScreenState(state, subtitle) {
    root.setAttribute('data-auth-state', state);
    var lockScreen = $('lockScreen');
    var appMain = $('appMain');
    var isUnlocked = (state === 'unlocked');

    if (lockScreen) lockScreen.classList.toggle('hidden', isUnlocked);
    if (appMain) {
      if (isUnlocked) appMain.removeAttribute('inert');
      else appMain.setAttribute('inert', '');
    }

    var subEl = $('lockSubtitle');
    if (subEl && subtitle !== undefined) subEl.textContent = subtitle;

    if (!isUnlocked) {
      var canBio = Boolean(getBioMeta() && bioSupported && getPinMeta());
      $('pinBioBtn')?.classList.toggle('hidden', !canBio);
      buildKeypad(canBio);
    }

    if (typeof window.syncSnowState === 'function') window.syncSnowState();
    if (window.refreshIcons) window.refreshIcons(lockScreen);
  }

  function buildKeypad(showBio) {
    var pad = $('pinKeypad');
    if (!pad) return;
    pad.textContent = '';
    var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', showBio ? 'bio' : 'empty', '0', 'back'];
    keys.forEach(function (k) {
      if (k === 'empty') {
        pad.appendChild(document.createElement('span'));
        return;
      }
      var btn = document.createElement('button');
      btn.type = 'button';
      if (k === 'bio') {
        btn.className = 'pin-key bio';
        btn.setAttribute('aria-label', 'Déverrouiller par biométrie');
        btn.innerHTML = '<i data-lucide="fingerprint"></i>';
        btn.addEventListener('click', unlockWithBiometrics);
      } else if (k === 'back') {
        btn.className = 'pin-key muted';
        btn.setAttribute('aria-label', 'Effacer un chiffre');
        btn.textContent = '⌫';
        btn.addEventListener('click', function () {
          var inp = $('pinCodeInput');
          if (inp && inp.value.length > 0) inp.value = inp.value.slice(0, -1);
        });
      } else {
        btn.className = 'pin-key';
        btn.textContent = k;
        btn.addEventListener('click', function () {
          var inp = $('pinCodeInput');
          if (inp && inp.value.length < 12) inp.value += k;
        });
      }
      pad.appendChild(btn);
    });
    if (window.refreshIcons) window.refreshIcons(pad);
  }

  function checkCooldown() {
    var st = getFailState();
    var left = Math.ceil((st.lockedUntil - Date.now()) / 1000);
    if (left > 0) {
      setLockMsg('Trop de tentatives. Patientez ' + left + ' s.', '');
      clearTimeout(cooldownTimer);
      cooldownTimer = setTimeout(checkCooldown, 1000);
      return true;
    }
    return false;
  }

  function recordLocalFailure(customMsg, serverLockSec) {
    var fails = getFailState();
    fails.count += 1;
    shakePinField();
    if (serverLockSec && serverLockSec > 0) {
      fails.lockedUntil = Date.now() + serverLockSec * 1000;
      setFailState(fails);
      checkCooldown();
      return;
    }
    if (fails.count >= MAX_LOCAL_FAILS) {
      fails.count = 0;
      fails.lockedUntil = Date.now() + 60 * 1000;
      setFailState(fails);
      checkCooldown();
      return;
    }
    if (fails.count >= 3) {
      var waitSec = Math.min(120, 15 * Math.pow(2, fails.count - 3));
      fails.lockedUntil = Date.now() + waitSec * 1000;
      setFailState(fails);
      checkCooldown();
    } else {
      setFailState(fails);
      setLockMsg(customMsg || ('Code PIN incorrect (' + fails.count + '/' + MAX_LOCAL_FAILS + ').'), '');
    }
  }

  // ---------- WebAuthn Biométrie plateforme (optionnelle) ----------
  async function detectBiometrics() {
    try {
      if (typeof window.PublicKeyCredential !== 'function') return false;
      if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return false;
      return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch (e) {
      return false;
    }
  }

  async function enrollBiometrics() {
    if (!bioSupported) return false;
    try {
      var challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      var uidStr = (currentUser && currentUser.id) ? String(currentUser.id) : 'islande2027-device';
      var userIdBytes = new TextEncoder().encode(uidStr).slice(0, 64);
      var cred = await navigator.credentials.create({
        publicKey: {
          challenge: challenge,
          rp: { name: 'Islande 2027', id: location.hostname },
          user: {
            id: userIdBytes,
            name: 'Islande2027',
            displayName: 'Islande 2027'
          },
          pubKeyCredParams: [
            { alg: -7, type: 'public-key' },
            { alg: -257, type: 'public-key' }
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
            residentKey: 'preferred'
          },
          timeout: 60000,
          attestation: 'none'
        }
      });
      if (!cred) return false;
      window.safeJsonSet(BIO_KEY, {
        enabled: true,
        credentialId: window.bytesToBase64Url(new Uint8Array(cred.rawId)),
        rpId: location.hostname,
        createdAt: new Date().toISOString()
      });
      if (window.showToast) window.showToast({ bold: 'Biométrie activée', text: 'sur cet appareil' });
      return true;
    } catch (err) {
      console.warn('[auth] Enrôlement WebAuthn annulé/impossible :', err);
      if (window.showToast) window.showToast('Biométrie non activée (code PIN disponible)');
      return false;
    }
  }

  async function unlockWithBiometrics() {
    var bio = getBioMeta();
    if (!bio || !bioSupported || !getPinMeta()) return false;
    if (checkCooldown()) return false;
    try {
      var challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      var assertion = await navigator.credentials.get({
        publicKey: {
          challenge: challenge,
          allowCredentials: [{
            id: window.base64UrlToBytes(bio.credentialId),
            type: 'public-key'
          }],
          userVerification: 'required',
          timeout: 60000
        }
      });
      if (assertion) {
        setFailState({ count: 0, lockedUntil: 0 });
        unlockApp();
        return true;
      }
    } catch (err) {
      setLockMsg('Biométrie annulée ou indisponible. Saisissez votre code PIN.', 'info');
    }
    return false;
  }

  // ---------- Vérification serveur : session anonyme Supabase + RPC PIN ----------
  async function ensureAnonSession(client) {
    var sesRes = await client.auth.getSession();
    var session = sesRes && sesRes.data ? sesRes.data.session : null;
    if (session && session.user) return { user: session.user, error: null };

    var anonRes = await client.auth.signInAnonymously();
    if (anonRes.error || !anonRes.data || !anonRes.data.user) {
      return { user: null, error: anonRes.error || new Error('anonymous_signin_failed') };
    }
    return { user: anonRes.data.user, error: null };
  }

  async function unlockOnlineWithPin(pin) {
    var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
    if (!client) return { ok: false, error: 'no_client' };

    var ses = await ensureAnonSession(client);
    if (!ses.user) {
      var msg = (ses.error && ses.error.message) ? ses.error.message : '';
      if (/anonymous/i.test(msg) && /disabled/i.test(msg)) {
        return { ok: false, error: 'anon_disabled' };
      }
      return { ok: false, error: 'session_failed', detail: msg };
    }

    var rpcRes = await client.rpc('unlock_trip_with_pin', { p_pin: pin });
    if (rpcRes.error) {
      var rpcMsg = rpcRes.error.message || '';
      if (/unlock_trip_with_pin|does not exist|schema cache/i.test(rpcMsg)) {
        return { ok: false, error: 'rpc_missing', detail: rpcMsg };
      }
      return { ok: false, error: 'rpc_error', detail: rpcMsg };
    }

    var data = rpcRes.data || {};
    if (data.ok === true) {
      currentUser = ses.user;
      isAuthorizedMember = true;
      try { localStorage.setItem(MEMBER_OK_KEY, ses.user.id); } catch (e) {}
      await saveLocalPinHash(pin);
      return { ok: true };
    }
    return {
      ok: false,
      error: data.error || 'invalid_pin',
      lockedSeconds: Number(data.locked_seconds) || 0,
      fails: Number(data.fails) || 0
    };
  }

  async function verifyMembershipOnline(user) {
    var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
    if (!client || !user) return false;
    if (!navigator.onLine) return localStorage.getItem(MEMBER_OK_KEY) === user.id;
    try {
      var res = await client.from('trip_members').select('user_id').eq('user_id', user.id).maybeSingle();
      if (res.error) return localStorage.getItem(MEMBER_OK_KEY) === user.id;
      if (res.data && res.data.user_id) {
        try { localStorage.setItem(MEMBER_OK_KEY, user.id); } catch (e) {}
        return true;
      }
      localStorage.removeItem(MEMBER_OK_KEY);
      return false;
    } catch (e) {
      return localStorage.getItem(MEMBER_OK_KEY) === user.id;
    }
  }

  async function handlePinSubmit(e) {
    e.preventDefault();
    if (isSubmitting || checkCooldown()) return;
    var inp = $('pinCodeInput');
    var pin = (inp && inp.value ? inp.value : '').trim();
    if (pin.length < 4) {
      setLockMsg('Entrez votre code PIN (au moins 4 chiffres).', '');
      shakePinField();
      return;
    }

    isSubmitting = true;
    var btn = $('pinSubmitBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Vérification…'; }
    setLockMsg('');

    try {
      var hasLocal = Boolean(getPinMeta());
      var localMatch = hasLocal ? await matchesLocalPin(pin) : false;

      // Cas 1 : déjà enregistré localement et PIN correct
      if (localMatch) {
        // Hors-ligne : déverrouillage immédiat
        if (!navigator.onLine) {
          isAuthorizedMember = true;
          setFailState({ count: 0, lockedUntil: 0 });
          unlockApp(true);
          return;
        }
        // En ligne : vérifier que la session est bien dans trip_members (sinon revalider via RPC)
        var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
        if (client) {
          var sesRes = await client.auth.getSession();
          var sesUser = sesRes && sesRes.data && sesRes.data.session ? sesRes.data.session.user : null;
          if (sesUser && await verifyMembershipOnline(sesUser)) {
            currentUser = sesUser;
            isAuthorizedMember = true;
            setFailState({ count: 0, lockedUntil: 0 });
            unlockApp(true);
            return;
          }
        }
        // Session absente/expirée : ré-autoriser silencieusement avec ce même PIN
        var reAuth = await unlockOnlineWithPin(pin);
        if (reAuth.ok) {
          setFailState({ count: 0, lockedUntil: 0 });
          unlockApp(true);
          return;
        }
        // Si réseau/RPC KO mais PIN local OK : laisser consulter hors-ligne avec message discret
        if (reAuth.error !== 'invalid_pin' && reAuth.error !== 'locked') {
          if (reAuth.error === 'anon_disabled') {
            setLockMsg("Activez « Allow anonymous sign-ins » dans Supabase → Authentication → Sign In / Providers.", '');
          } else if (reAuth.error === 'rpc_missing') {
            setLockMsg("Exécutez d'abord la nouvelle version de supabase/schema_and_rls.sql dans Supabase.", '');
          }
          isAuthorizedMember = Boolean(currentUser);
          unlockApp(true);
          return;
        }
        recordLocalFailure('Le code PIN a été modifié côté serveur. Saisissez le nouveau code.', reAuth.lockedSeconds);
        return;
      }

      // Cas 2 : premier accès sur cet appareil (ou PIN changé côté serveur)
      if (!navigator.onLine) {
        recordLocalFailure(hasLocal ? 'Code PIN incorrect.' : 'Première connexion : réseau requis pour vérifier le code PIN.');
        return;
      }

      var res = await unlockOnlineWithPin(pin);
      if (res.ok) {
        setFailState({ count: 0, lockedUntil: 0 });
        unlockApp(true);
        return;
      }

      if (res.error === 'anon_disabled') {
        setLockMsg("Supabase : activez « Allow anonymous sign-ins » dans Authentication → Sign In / Providers.", '');
      } else if (res.error === 'rpc_missing') {
        setLockMsg("Exécutez le script supabase/schema_and_rls.sql dans l'éditeur SQL de Supabase.", '');
      } else if (res.error === 'pin_not_configured') {
        setLockMsg("Aucun code PIN configuré dans la table trip_pin_config sur Supabase.", '');
      } else if (res.error === 'locked' || res.lockedSeconds > 0) {
        recordLocalFailure('Trop de tentatives. Patientez.', res.lockedSeconds || 60);
      } else if (res.error === 'invalid_pin') {
        recordLocalFailure();
      } else {
        setLockMsg('Connexion Supabase impossible (' + (res.detail || res.error) + ').', '');
      }
    } catch (err) {
      setLockMsg('Erreur réseau lors de la vérification du code PIN.', '');
    } finally {
      isSubmitting = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Déverrouiller'; }
    }
  }

  // ---------- Verrouillage / déverrouillage & nettoyage ----------
  function cleanupSensitiveUI() {
    if (typeof window.closeLightbox === 'function') window.closeLightbox();
    if (typeof window.closeLodgingModal === 'function') window.closeLodgingModal();
    if (typeof window.closeMealModal === 'function') window.closeMealModal();
    if (typeof window.closeModalEl === 'function') window.closeModalEl('securityModal');
    if (window.Vault && typeof window.Vault.lock === 'function') window.Vault.lock();
  }

  function lockApp() {
    clearTimeout(idleTimer);
    cleanupSensitiveUI();
    setLockMsg('');
    var inp = $('pinCodeInput');
    if (inp) { inp.value = ''; inp.type = 'password'; }
    var eye = $('pinToggleVisBtn');
    if (eye) { eye.setAttribute('aria-pressed', 'false'); eye.setAttribute('aria-label', 'Afficher le code PIN'); }
    setScreenState('locked', 'Entrez le code PIN partagé');
  }
  window.lockApp = lockApp;

  function unlockApp(fromFormSubmit) {
    setScreenState('unlocked');
    // Laisse un bref instant au gestionnaire de mots de passe (Proton Pass) avant d'effacer le champ
    if (fromFormSubmit) {
      setTimeout(function () {
        var inp = $('pinCodeInput');
        if (inp) { inp.value = ''; inp.type = 'password'; }
      }, 250);
    }
    resetIdleTimer();
    if (!appHydratedOnce) {
      appHydratedOnce = true;
      if (typeof window.recalculateMap === 'function') window.recalculateMap();
      if (typeof window.fetchWeather === 'function') window.fetchWeather();
      if (typeof window.renderTodayWidget === 'function') window.renderTodayWidget();
      if (typeof window.syncFromSupabase === 'function') window.syncFromSupabase();
      if (typeof window.initSupabaseRealtime === 'function') window.initSupabaseRealtime();
      if (typeof window.scrollToHashTarget === 'function') setTimeout(window.scrollToHashTarget, 120);
    } else if (navigator.onLine && typeof window.syncFromSupabase === 'function') {
      window.syncFromSupabase(true);
    }
  }

  function resetIdleTimer() {
    clearTimeout(idleTimer);
    if (root.getAttribute('data-auth-state') !== 'unlocked') return;
    var mins = getPrefs().autoLockMin;
    if (mins > 0) {
      idleTimer = setTimeout(function () {
        if (getPinMeta()) lockApp();
      }, mins * 60 * 1000);
    }
  }

  ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(function (ev) {
    window.addEventListener(ev, resetIdleTimer, { passive: true });
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && getPrefs().lockOnHide && getPinMeta() && root.getAttribute('data-auth-state') === 'unlocked') {
      lockApp();
    }
  });

  async function forgetDevice(message) {
    cleanupSensitiveUI();
    if (typeof window.stopSupabaseRealtime === 'function') window.stopSupabaseRealtime();
    var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
    if (client) {
      try { await client.auth.signOut(); } catch (e) {}
    }
    currentUser = null;
    isAuthorizedMember = false;
    appHydratedOnce = false;
    localStorage.removeItem(PIN_KEY);
    localStorage.removeItem(BIO_KEY);
    localStorage.removeItem(MEMBER_OK_KEY);
    setFailState({ count: 0, lockedUntil: 0 });
    setLockMsg(message || '', message ? 'info' : '');
    setScreenState('locked', 'Entrez le code PIN partagé');
  }

  window.isAppAuthorizedOnline = function () {
    return Boolean(currentUser && isAuthorizedMember);
  };
  window.getCurrentAuthUser = function () { return currentUser; };
  window.refreshAuthOnOnline = async function () {
    if (!currentUser) return;
    var ok = await verifyMembershipOnline(currentUser);
    isAuthorizedMember = ok;
    if (!ok) {
      lockApp();
      setLockMsg('Session expirée : resaisissez votre code PIN pour resynchroniser.', 'info');
    }
  };

  function refreshSecurityModal() {
    var pinState = $('secPinState');
    if (pinState) pinState.textContent = getPinMeta() ? 'Code PIN mémorisé (hors-ligne OK)' : 'En attente de connexion';
    var bio = getBioMeta();
    var bioState = $('secBioState');
    var bioBtn = $('secToggleBioBtn');
    if (bioState && bioBtn) {
      if (!bioSupported) {
        bioState.textContent = 'Non disponible sur ce navigateur';
        bioBtn.classList.add('hidden');
      } else {
        bioState.textContent = bio ? 'Activée sur cet appareil' : 'Disponible (empreinte / Face ID)';
        bioBtn.textContent = bio ? 'Désactiver' : 'Activer';
        bioBtn.classList.remove('hidden');
      }
    }
    var prefs = getPrefs();
    var sel = $('secAutoLockSelect');
    if (sel) sel.value = String(prefs.autoLockMin);
    var chk = $('secLockOnHide');
    if (chk) chk.checked = prefs.lockOnHide;
  }

  function wireEvents() {
    $('pinLoginForm')?.addEventListener('submit', handlePinSubmit);

    $('pinToggleVisBtn')?.addEventListener('click', function () {
      var inp = $('pinCodeInput');
      var btn = $('pinToggleVisBtn');
      if (!inp || !btn) return;
      var show = (inp.type === 'password');
      inp.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(show));
      btn.setAttribute('aria-label', show ? 'Masquer le code PIN' : 'Afficher le code PIN');
      btn.innerHTML = show ? '<i data-lucide="eye-off"></i>' : '<i data-lucide="eye"></i>';
      if (window.refreshIcons) window.refreshIcons(btn);
    });

    $('pinBioBtn')?.addEventListener('click', unlockWithBiometrics);

    $('openSecurityBtn')?.addEventListener('click', function () {
      refreshSecurityModal();
      if (window.openModalEl) window.openModalEl('securityModal');
    });
    var closeSec = function () { if (window.closeModalEl) window.closeModalEl('securityModal'); };
    $('closeSecurityModalBtn')?.addEventListener('click', closeSec);
    $('secDoneBtn')?.addEventListener('click', closeSec);
    if (window.wireModal) window.wireModal('securityModal', closeSec);

    $('secLockNowBtn')?.addEventListener('click', function () { closeSec(); lockApp(); });
    $('secToggleBioBtn')?.addEventListener('click', async function () {
      if (getBioMeta()) {
        localStorage.removeItem(BIO_KEY);
        if (window.showToast) window.showToast('Biométrie désactivée');
      } else {
        if (!getPinMeta()) {
          if (window.showToast) window.showToast("Déverrouillez d'abord une fois avec le code PIN");
          return;
        }
        await enrollBiometrics();
      }
      refreshSecurityModal();
    });
    $('secAutoLockSelect')?.addEventListener('change', function (e) {
      var p = getPrefs();
      p.autoLockMin = Number(e.target.value) || 0;
      savePrefs(p);
      resetIdleTimer();
    });
    $('secLockOnHide')?.addEventListener('change', function (e) {
      var p = getPrefs();
      p.lockOnHide = Boolean(e.target.checked);
      savePrefs(p);
    });
    $('secForgetDeviceBtn')?.addEventListener('click', function () {
      if (!confirm('Oublier le code PIN et la biométrie sur cet appareil ?')) return;
      closeSec();
      forgetDevice('Appareil réinitialisé. Entrez le code PIN pour vous reconnecter.');
    });
  }

  window.initAuth = async function () {
    wireEvents();
    bioSupported = await detectBiometrics();

    var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
    if (client) {
      try {
        var sesRes = await client.auth.getSession();
        var session = sesRes && sesRes.data ? sesRes.data.session : null;
        if (session && session.user) {
          currentUser = session.user;
          isAuthorizedMember = await verifyMembershipOnline(currentUser);
        }
        client.auth.onAuthStateChange(function (event, nextSession) {
          if (event === 'SIGNED_OUT' || !nextSession) {
            currentUser = null;
            isAuthorizedMember = false;
            cleanupSensitiveUI();
            setScreenState('locked', 'Entrez le code PIN partagé');
          } else if (nextSession.user) {
            currentUser = nextSession.user;
          }
        });
      } catch (e) {}
    } else {
      var cached = window.safeJsonGet('islande_2027_auth', null);
      if (cached && cached.user) {
        currentUser = cached.user;
        isAuthorizedMember = (localStorage.getItem(MEMBER_OK_KEY) === cached.user.id);
      }
    }

    setScreenState('locked', getPinMeta() ? 'Entrez le code PIN partagé' : 'Entrez le code PIN pour ouvrir le carnet');
    checkCooldown();
  };
})();

// =========================================================================
// AUTH & VERROU RAPIDE
// Couche A : Supabase Auth + vérification trip_members (sécurité serveur)
// Couche B : Code PIN local PBKDF2-SHA256 + Biométrie WebAuthn (confort local)
// =========================================================================
(function () {
  'use strict';

  var PIN_KEY = 'islande_pin_meta_v1';
  var FAIL_KEY = 'islande_pin_fails_v1';
  var BIO_KEY = 'islande_bio_meta_v1';
  var PREFS_KEY = 'islande_lock_prefs_v1';
  var PIN_ITERATIONS = 210000;
  var MAX_PIN_FAILS = 8;

  var currentUser = null;
  var isAuthorizedMember = false;
  var activePinLength = 4;
  var setupStage = 'first'; // 'first' | 'confirm'
  var setupFirstPin = '';
  var pinBuffer = '';
  var cooldownTimer = null;
  var idleTimer = null;
  var bioSupported = false;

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
    if (m && m.salt && m.hash && m.digits) return m;
    return null;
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

    ['authLoginForm', 'authUnauthorizedPanel', 'pinSetupPanel', 'pinUnlockPanel'].forEach(function (id) {
      var p = $(id);
      if (p) p.classList.add('hidden');
    });

    var subEl = $('lockSubtitle');
    if (subEl && subtitle !== undefined) subEl.textContent = subtitle;

    var userEl = $('lockUserEmail');
    if (userEl) {
      if (currentUser && currentUser.email && !isUnlocked && state !== 'login') {
        userEl.textContent = currentUser.email;
        userEl.classList.remove('hidden');
      } else {
        userEl.classList.add('hidden');
      }
    }

    if (state === 'login') $('authLoginForm')?.classList.remove('hidden');
    if (state === 'unauthorized') $('authUnauthorizedPanel')?.classList.remove('hidden');
    if (state === 'pin-setup') $('pinSetupPanel')?.classList.remove('hidden');
    if (state === 'locked') $('pinUnlockPanel')?.classList.remove('hidden');

    if (typeof window.syncSnowState === 'function') window.syncSnowState();
    if (window.refreshIcons) window.refreshIcons(lockScreen);
  }

  function renderDots(containerId, len, filled) {
    var el = $(containerId);
    if (!el) return;
    el.textContent = '';
    for (var i = 0; i < len; i++) {
      var d = document.createElement('span');
      d.className = 'pin-dot' + (i < filled ? ' filled' : '');
      el.appendChild(d);
    }
  }

  function buildPad(containerId, onDigit, onBack, onBio, showBio) {
    var pad = $(containerId);
    if (!pad) return;
    pad.textContent = '';
    var keys = ['1','2','3','4','5','6','7','8','9', showBio ? 'bio' : 'empty', '0', 'back'];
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
        btn.addEventListener('click', onBio);
      } else if (k === 'back') {
        btn.className = 'pin-key muted';
        btn.setAttribute('aria-label', 'Effacer');
        btn.textContent = '⌫';
        btn.addEventListener('click', onBack);
      } else {
        btn.className = 'pin-key';
        btn.textContent = k;
        btn.addEventListener('click', function () { onDigit(k); });
      }
      pad.appendChild(btn);
    });
    if (window.refreshIcons) window.refreshIcons(pad);
  }

  function shakeDots(id) {
    var el = $(id);
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
  }

  // ---------- Anti-brute-force ----------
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

  // ---------- WebAuthn Biométrie plateforme ----------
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
    if (!bioSupported || !currentUser) return false;
    try {
      var challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      var userIdBytes = new TextEncoder().encode(String(currentUser.id || currentUser.email || 'traveler')).slice(0, 64);
      var cred = await navigator.credentials.create({
        publicKey: {
          challenge: challenge,
          rp: { name: 'Islande 2027', id: location.hostname },
          user: {
            id: userIdBytes,
            name: currentUser.email || 'voyageur',
            displayName: currentUser.email || 'Voyageur'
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
    if (!bio || !bioSupported) return false;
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
      setLockMsg('Biométrie annulée ou indisponible. Utilisez votre code PIN.', 'info');
    }
    return false;
  }

  // ---------- Saisie PIN setup / unlock ----------
  function startPinSetup(fromSettings) {
    setupStage = 'first';
    setupFirstPin = '';
    pinBuffer = '';
    setLockMsg('');
    var skipBtn = $('pinSetupSkipBtn');
    if (skipBtn) skipBtn.textContent = fromSettings ? 'Annuler' : 'Configurer plus tard';
    document.querySelectorAll('[data-pin-len]').forEach(function (b) {
      b.classList.toggle('on', Number(b.dataset.pinLen) === activePinLength);
    });
    renderDots('pinSetupDots', activePinLength, 0);
    buildPad(
      'pinSetupPad',
      handleSetupDigit,
      function () {
        if (pinBuffer.length > 0) {
          pinBuffer = pinBuffer.slice(0, -1);
          renderDots('pinSetupDots', activePinLength, pinBuffer.length);
        }
      },
      function () {},
      false
    );
    setScreenState('pin-setup', 'Créez un code PIN local (' + activePinLength + ' chiffres)');
  }

  async function handleSetupDigit(d) {
    if (pinBuffer.length >= activePinLength) return;
    pinBuffer += d;
    renderDots('pinSetupDots', activePinLength, pinBuffer.length);
    if (pinBuffer.length < activePinLength) return;

    if (setupStage === 'first') {
      setupFirstPin = pinBuffer;
      pinBuffer = '';
      setupStage = 'confirm';
      setLockMsg('Confirmez votre code PIN en le ressaisissant.', 'info');
      renderDots('pinSetupDots', activePinLength, 0);
      var sub = $('lockSubtitle');
      if (sub) sub.textContent = 'Confirmez votre code PIN';
      return;
    }

    if (pinBuffer !== setupFirstPin) {
      shakeDots('pinSetupDots');
      setLockMsg('Les deux codes ne correspondent pas. Recommencez.', '');
      setupStage = 'first';
      setupFirstPin = '';
      pinBuffer = '';
      renderDots('pinSetupDots', activePinLength, 0);
      var sub2 = $('lockSubtitle');
      if (sub2) sub2.textContent = 'Créez un code PIN local (' + activePinLength + ' chiffres)';
      return;
    }

    var salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    var hash = await hashPin(pinBuffer, salt, PIN_ITERATIONS);
    window.safeJsonSet(PIN_KEY, {
      salt: window.bytesToBase64(salt),
      hash: hash,
      iterations: PIN_ITERATIONS,
      digits: activePinLength,
      createdAt: new Date().toISOString()
    });
    setFailState({ count: 0, lockedUntil: 0 });
    pinBuffer = '';
    setupFirstPin = '';
    setLockMsg('');
    if (window.showToast) window.showToast({ bold: 'Code PIN enregistré', text: 'sur cet appareil' });
    unlockApp();
  }

  function showPinUnlock() {
    var meta = getPinMeta();
    if (!meta) { unlockApp(); return; }
    pinBuffer = '';
    setLockMsg('');
    var bio = getBioMeta();
    var canBio = Boolean(bio && bioSupported);
    var bioBtn = $('pinBioBtn');
    if (bioBtn) bioBtn.classList.toggle('hidden', !canBio);
    renderDots('pinUnlockDots', meta.digits, 0);
    buildPad(
      'pinUnlockPad',
      handleUnlockDigit,
      function () {
        if (pinBuffer.length > 0) {
          pinBuffer = pinBuffer.slice(0, -1);
          renderDots('pinUnlockDots', meta.digits, pinBuffer.length);
        }
      },
      unlockWithBiometrics,
      canBio
    );
    setScreenState('locked', 'Entrez votre code PIN pour ouvrir le carnet');
    checkCooldown();
  }

  async function handleUnlockDigit(d) {
    var meta = getPinMeta();
    if (!meta || checkCooldown()) return;
    if (pinBuffer.length >= meta.digits) return;
    pinBuffer += d;
    renderDots('pinUnlockDots', meta.digits, pinBuffer.length);
    if (pinBuffer.length < meta.digits) return;

    var entered = pinBuffer;
    pinBuffer = '';
    var salt = window.base64ToBytes(meta.salt);
    var computed = await hashPin(entered, salt, meta.iterations || PIN_ITERATIONS);

    if (computed === meta.hash) {
      setFailState({ count: 0, lockedUntil: 0 });
      setLockMsg('');
      unlockApp();
      return;
    }

    var fails = getFailState();
    fails.count += 1;
    shakeDots('pinUnlockDots');
    renderDots('pinUnlockDots', meta.digits, 0);

    if (fails.count >= MAX_PIN_FAILS) {
      // Réinitialisation complète vers Supabase Auth
      localStorage.removeItem(PIN_KEY);
      localStorage.removeItem(BIO_KEY);
      setFailState({ count: 0, lockedUntil: 0 });
      await signOutFull('Trop de tentatives PIN. Reconnectez-vous avec votre e-mail et mot de passe.');
      return;
    }

    if (fails.count >= 3) {
      var waitSec = Math.min(120, 15 * Math.pow(2, fails.count - 3));
      fails.lockedUntil = Date.now() + waitSec * 1000;
      setFailState(fails);
      checkCooldown();
    } else {
      setFailState(fails);
      setLockMsg('Code PIN incorrect (' + fails.count + '/' + MAX_PIN_FAILS + ').', '');
    }
  }

  // ---------- Verrouillage / déverrouillage & nettoyage mémoire ----------
  function cleanupSensitiveUI() {
    if (typeof window.closeLightbox === 'function') window.closeLightbox();
    if (typeof window.closeLodgingModal === 'function') window.closeLodgingModal();
    if (typeof window.closeMealModal === 'function') window.closeMealModal();
    if (typeof window.closeModalEl === 'function') window.closeModalEl('securityModal');
    if (window.Vault && typeof window.Vault.lock === 'function') {
      window.Vault.lock();
    }
  }

  function lockApp() {
    clearTimeout(idleTimer);
    cleanupSensitiveUI();
    if (getPinMeta()) {
      showPinUnlock();
    } else if (currentUser) {
      startPinSetup(false);
    } else {
      setScreenState('login', 'Connectez-vous pour accéder au carnet');
    }
  }
  window.lockApp = lockApp;

  var appHydratedOnce = false;
  function unlockApp() {
    setScreenState('unlocked');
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

  // ---------- Couche A : Supabase Auth + trip_members ----------
  async function verifyMembershipOnline(user) {
    var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
    if (!client || !user) return false;
    if (!navigator.onLine) {
      // Hors-ligne avec session persistée : conserver l'accès local déjà autorisé
      return localStorage.getItem('islande_member_ok') === user.id;
    }
    try {
      var res = await client.from('trip_members').select('user_id').eq('user_id', user.id).maybeSingle();
      if (res.error) {
        console.warn('[auth] Vérification trip_members impossible :', res.error);
        return localStorage.getItem('islande_member_ok') === user.id;
      }
      if (res.data && res.data.user_id) {
        try { localStorage.setItem('islande_member_ok', user.id); } catch (e) {}
        return true;
      }
      localStorage.removeItem('islande_member_ok');
      return false;
    } catch (e) {
      return localStorage.getItem('islande_member_ok') === user.id;
    }
  }

  async function signOutFull(message) {
    cleanupSensitiveUI();
    if (typeof window.stopSupabaseRealtime === 'function') window.stopSupabaseRealtime();
    var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
    if (client) {
      try { await client.auth.signOut(); } catch (e) {}
    }
    currentUser = null;
    isAuthorizedMember = false;
    appHydratedOnce = false;
    localStorage.removeItem('islande_member_ok');
    setLockMsg(message || '', message ? 'info' : '');
    setScreenState('login', 'Connectez-vous pour accéder au carnet');
  }

  window.isAppAuthorizedOnline = function () {
    return Boolean(currentUser && isAuthorizedMember);
  };

  window.getCurrentAuthUser = function () { return currentUser; };

  window.refreshAuthOnOnline = async function () {
    if (!currentUser) return;
    isAuthorizedMember = await verifyMembershipOnline(currentUser);
    if (!isAuthorizedMember) {
      await signOutFull('Compte retiré des membres autorisés.');
    }
  };

  // ---------- Modale Réglages Sécurité ----------
  function refreshSecurityModal() {
    var acc = $('secAccountLabel');
    if (acc) acc.textContent = currentUser ? (currentUser.email || 'Authentifié') : 'Non connecté';
    var pin = getPinMeta();
    var pinState = $('secPinState');
    if (pinState) pinState.textContent = pin ? ('Actif (' + pin.digits + ' chiffres)') : 'Non configuré';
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
    var loginForm = $('authLoginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
        if (!client) { setLockMsg("Client Supabase indisponible (hors-ligne).", ''); return; }
        var email = ($('authEmail')?.value || '').trim();
        var password = $('authPassword')?.value || '';
        if (!email || !password) { setLockMsg('Saisissez votre e-mail et votre mot de passe.', ''); return; }

        var btn = $('authLoginBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Connexion…'; }
        setLockMsg('');
        try {
          var res = await client.auth.signInWithPassword({ email: email, password: password });
          if (res.error || !res.data || !res.data.user) {
            setLockMsg('Identifiants invalides ou réseau indisponible.', '');
            return;
          }
          currentUser = res.data.user;
          isAuthorizedMember = await verifyMembershipOnline(currentUser);
          if (!isAuthorizedMember) {
            setScreenState('unauthorized', 'Accès refusé');
            return;
          }
          $('authPassword').value = '';
          if (getPinMeta()) showPinUnlock();
          else startPinSetup(false);
        } catch (err) {
          setLockMsg('Erreur réseau lors de la connexion.', '');
        } finally {
          if (btn) { btn.disabled = false; btn.textContent = 'Se connecter'; }
        }
      });
    }

    $('authUnauthSignOut')?.addEventListener('click', function () { signOutFull(); });
    $('pinLogoutBtn')?.addEventListener('click', function () { signOutFull(); });
    $('pinSetupSignOutBtn')?.addEventListener('click', function () { signOutFull(); });
    $('pinForgotBtn')?.addEventListener('click', function () {
      localStorage.removeItem(PIN_KEY);
      localStorage.removeItem(BIO_KEY);
      setFailState({ count: 0, lockedUntil: 0 });
      signOutFull('PIN réinitialisé. Reconnectez-vous pour en choisir un nouveau.');
    });
    $('pinSetupSkipBtn')?.addEventListener('click', function () {
      setLockMsg('');
      unlockApp();
    });
    $('pinBioBtn')?.addEventListener('click', unlockWithBiometrics);

    document.querySelectorAll('[data-pin-len]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        activePinLength = Number(btn.dataset.pinLen) === 6 ? 6 : 4;
        setupStage = 'first';
        setupFirstPin = '';
        pinBuffer = '';
        document.querySelectorAll('[data-pin-len]').forEach(function (b) {
          b.classList.toggle('on', Number(b.dataset.pinLen) === activePinLength);
        });
        renderDots('pinSetupDots', activePinLength, 0);
        var sub = $('lockSubtitle');
        if (sub) sub.textContent = 'Créez un code PIN local (' + activePinLength + ' chiffres)';
      });
    });

    // Bouton cadenas topbar
    $('openSecurityBtn')?.addEventListener('click', function () {
      refreshSecurityModal();
      if (window.openModalEl) window.openModalEl('securityModal');
    });
    var closeSec = function () { if (window.closeModalEl) window.closeModalEl('securityModal'); };
    $('closeSecurityModalBtn')?.addEventListener('click', closeSec);
    $('secDoneBtn')?.addEventListener('click', closeSec);
    if (window.wireModal) window.wireModal('securityModal', closeSec);

    $('secLockNowBtn')?.addEventListener('click', function () {
      closeSec();
      lockApp();
    });
    $('secConfigurePinBtn')?.addEventListener('click', function () {
      closeSec();
      startPinSetup(true);
    });
    $('secToggleBioBtn')?.addEventListener('click', async function () {
      if (getBioMeta()) {
        localStorage.removeItem(BIO_KEY);
        if (window.showToast) window.showToast('Biométrie désactivée');
      } else {
        if (!getPinMeta()) {
          if (window.showToast) window.showToast('Définissez d’abord un code PIN de secours');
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
    $('secSignOutBtn')?.addEventListener('click', function () {
      closeSec();
      signOutFull();
    });
  }

  window.initAuth = async function () {
    wireEvents();
    bioSupported = await detectBiometrics();

    var client = window.ensureSupabaseClient ? window.ensureSupabaseClient() : window.supabaseClient;
    if (!client) {
      // Hors-ligne au tout premier lancement sans cache Supabase
      var cached = window.safeJsonGet('islande_2027_auth', null);
      if (cached && getPinMeta()) {
        currentUser = cached.user || null;
        isAuthorizedMember = true;
        showPinUnlock();
        return;
      }
      setScreenState('login', 'Mode hors-ligne : reconnectez-vous dès que le réseau revient.');
      return;
    }

    try {
      var sesRes = await client.auth.getSession();
      var session = sesRes && sesRes.data ? sesRes.data.session : null;
      if (!session || !session.user) {
        setScreenState('login', 'Connectez-vous pour accéder au carnet');
        return;
      }
      currentUser = session.user;
      isAuthorizedMember = await verifyMembershipOnline(currentUser);
      if (!isAuthorizedMember) {
        setScreenState('unauthorized', 'Compte non autorisé');
        return;
      }
      // Si un PIN local est configuré : demander le PIN (et proposer biométrie)
      if (getPinMeta()) {
        showPinUnlock();
      } else {
        startPinSetup(false);
      }

      client.auth.onAuthStateChange(function (event, nextSession) {
        if (event === 'SIGNED_OUT' || !nextSession) {
          currentUser = null;
          isAuthorizedMember = false;
          cleanupSensitiveUI();
          setScreenState('login', 'Session expirée — reconnectez-vous');
        } else if (nextSession.user) {
          currentUser = nextSession.user;
        }
      });
    } catch (e) {
      setScreenState('login', 'Impossible de vérifier la session.');
    }
  };
})();

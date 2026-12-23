// =========================================================================
// SERVICE WORKER, MISES À JOUR PROPRES & INSTALLATION PWA (Android + iOS)
// =========================================================================
(function () {
  'use strict';

  var deferredPrompt = null;
  var waitingWorker = null;
  var refreshing = false;

  function showUpdateBanner(worker) {
    waitingWorker = worker;
    var bar = document.getElementById('pwaUpdateBar');
    if (bar) bar.classList.remove('hidden');
  }

  function wireUpdateButton() {
    var btn = document.getElementById('pwaReloadBtn');
    if (btn && !btn.dataset.wired) {
      btn.dataset.wired = '1';
      btn.addEventListener('click', function () {
        if (waitingWorker) {
          waitingWorker.postMessage({ type: 'SKIP_WAITING' });
        } else {
          window.location.reload();
        }
      });
    }
    var installBtn = document.getElementById('pwaInstallBtn');
    if (installBtn && !installBtn.dataset.wired) {
      installBtn.dataset.wired = '1';
      installBtn.addEventListener('click', installPWA);
      if (deferredPrompt) installBtn.classList.remove('hidden');
    }
    initIosHint();
  }

  function initIosHint() {
    var hint = document.getElementById('iosInstallHint');
    var dismiss = document.getElementById('iosInstallDismiss');
    if (!hint) return;
    var dismissed = false;
    try { dismissed = localStorage.getItem('islande_ios_hint_dismissed') === '1'; } catch (e) {}
    var isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
    var isStandalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (isIos && !isStandalone && !dismissed) {
      hint.classList.remove('hidden');
    }
    if (dismiss && !dismiss.dataset.wired) {
      dismiss.dataset.wired = '1';
      dismiss.addEventListener('click', function () {
        hint.classList.add('hidden');
        try { localStorage.setItem('islande_ios_hint_dismissed', '1'); } catch (e) {}
      });
    }
  }

  async function installPWA() {
    if (!deferredPrompt) return;
    try {
      deferredPrompt.prompt();
      var res = await deferredPrompt.userChoice;
      if (res && res.outcome === 'accepted') {
        var btn = document.getElementById('pwaInstallBtn');
        if (btn) btn.classList.add('hidden');
      }
    } catch (err) {
      console.warn('Invitation PWA annulée ou indisponible :', err);
    } finally {
      deferredPrompt = null;
    }
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').then(function (reg) {
        if (reg.waiting && navigator.serviceWorker.controller) {
          showUpdateBanner(reg.waiting);
        }
        reg.addEventListener('updatefound', function () {
          var newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', function () {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              showUpdateBanner(newWorker);
            }
          });
        });
      }).catch(function (err) {
        console.warn('Service Worker non enregistré :', err);
      });
    });

    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });
  }

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    var btn = document.getElementById('pwaInstallBtn');
    if (btn) btn.classList.remove('hidden');
  });

  window.addEventListener('appinstalled', function () {
    deferredPrompt = null;
    var btn = document.getElementById('pwaInstallBtn');
    if (btn) btn.classList.add('hidden');
  });

  window.wirePwaUI = wireUpdateButton;
  window.installPWA = installPWA;
})();

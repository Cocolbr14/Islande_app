// =========================================================================
// BOOTSTRAP : chargement résilient des fragments, libs (vendor local > CDN)
// et modules dans le bon ordre (aujourdhui avant jours, zéro script inline)
// =========================================================================
(function () {
  'use strict';

  var MODULES = [
    'socle',
    'sync',
    'auth',
    'lightbox',
    'vols',
    'compte-a-rebours',
    'change',
    'sac',
    'vault',
    'budget',
    'menus',
    'etapes',
    'nuits',
    'aujourdhui',
    'jours',
    'carte',
    'meteo'
  ];

  var EXTERNAL_LIBS = [
    { name: 'leaflet-css', type: 'css', local: './vendor/leaflet/leaflet.css', cdn: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', optional: true },
    { name: 'lucide',      type: 'js',  local: './vendor/lucide.min.js',       cdn: 'https://unpkg.com/lucide@latest', test: function () { return !!window.lucide; }, optional: true },
    { name: 'leaflet',     type: 'js',  local: './vendor/leaflet/leaflet.js',  cdn: 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', test: function () { return !!window.L; }, optional: true },
    { name: 'sortable',    type: 'js',  local: './vendor/Sortable.min.js',     cdn: 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.0/Sortable.min.js', test: function () { return typeof window.Sortable === 'function'; }, optional: true },
    { name: 'supabase',    type: 'js',  local: './vendor/supabase.min.js',     cdn: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', test: function () { return !!window.supabase; }, optional: true }
  ];

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.onload = function () { resolve(true); };
      s.onerror = function () { s.remove(); reject(new Error('Script indisponible : ' + src)); };
      document.body.appendChild(s);
    });
  }

  function loadCss(href) {
    return new Promise(function (resolve, reject) {
      var l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = href;
      l.onload = function () { resolve(true); };
      l.onerror = function () { l.remove(); reject(new Error('CSS indisponible : ' + href)); };
      document.head.appendChild(l);
    });
  }

  async function tryLocalThenCdn(lib) {
    var loader = lib.type === 'css' ? loadCss : loadScript;
    try {
      await loader(lib.local);
      if (!lib.test || lib.test()) return true;
    } catch (e) {}
    try {
      await loader(lib.cdn);
      return !lib.test || lib.test();
    } catch (e) {
      console.warn('[boot] Lib optionnelle non chargée (mode hors-ligne) :', lib.name);
      return false;
    }
  }

  async function loadPartials() {
    var slots = Array.prototype.slice.call(document.querySelectorAll('[data-include]'));
    var results = await Promise.allSettled(
      slots.map(async function (el) {
        var url = el.getAttribute('data-include');
        var res = await fetch(url);
        if (!res.ok) throw new Error('Fragment introuvable : ' + url);
        return { el: el, html: await res.text() };
      })
    );
    var failed = [];
    results.forEach(function (r, idx) {
      if (r.status === 'fulfilled') {
        r.value.el.outerHTML = r.value.html;
      } else {
        failed.push(slots[idx].getAttribute('data-include'));
      }
    });
    if (failed.length) {
      console.warn('[boot] Fragments non chargés :', failed);
    }
  }

  async function start() {
    try {
      await loadPartials();
      if (typeof window.wirePwaUI === 'function') window.wirePwaUI();

      // Charge les libs externes en parallèle (sans bloquer l'app si hors-ligne)
      await Promise.all(EXTERNAL_LIBS.map(tryLocalThenCdn));

      await loadScript('./fx.js');
      if (window.lucide && typeof window.lucide.createIcons === 'function') {
        try { window.lucide.createIcons(); } catch (e) {}
      }

      // Charge les modules applicatifs séquentiellement (résilient si un module échoue)
      for (var i = 0; i < MODULES.length; i++) {
        try {
          await loadScript('./js/' + MODULES[i] + '.js');
        } catch (err) {
          console.error('[boot] Échec module ' + MODULES[i] + ' :', err);
        }
      }

      if (typeof window.refreshIcons === 'function') window.refreshIcons();

      // Initialise la couche Auth + PIN/Biométrie (déclenche la synchro après déverrouillage)
      if (typeof window.initAuth === 'function') {
        await window.initAuth();
      } else {
        document.documentElement.setAttribute('data-auth-state', 'unlocked');
        document.getElementById('appMain')?.removeAttribute('inert');
      }

      if (typeof window.renderTodayWidget === 'function') window.renderTodayWidget();
      if (typeof window.scrollToHashTarget === 'function') window.scrollToHashTarget();
    } catch (err) {
      console.error('[boot] Erreur fatale :', err);
      var box = document.createElement('div');
      box.className = 'boot-error';
      box.textContent = "Erreur de chargement de l'application : " + (err && err.message ? err.message : String(err));
      document.body.prepend(box);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();

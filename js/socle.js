// =========================================================================
// SOCLE : utilitaires sécurité, stockage sûr, images, modales, navigation
// =========================================================================
(function () {
  'use strict';

  window.escapeHtml = function (str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  window.safeHttpUrl = function (raw) {
    var v = String(raw || '').trim();
    if (!v) return '';
    if (/^(javascript|data|vbscript|file):/i.test(v)) return '';
    if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
    try {
      var u = new URL(v);
      return (u.protocol === 'https:' || u.protocol === 'http:') ? u.href : '';
    } catch (e) {
      return '';
    }
  };

  window.safePhoneHref = function (raw) {
    var cleaned = String(raw || '').replace(/[^0-9+]/g, '');
    return cleaned ? 'tel:' + cleaned : '';
  };

  window.getImgSrc = function (basePath) {
    var p = String(basePath || '').trim();
    if (!p) return '';
    if (/^(javascript|data|vbscript):/i.test(p)) {
      // Seuls les data:image/(png|jpeg|webp) stricts sont tolérés
      return /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(p) ? p : '';
    }
    if (/^https:\/\//i.test(p)) return p;
    if (!/^\.?\/[a-z0-9._\-/]+(\?[a-z0-9._\-=&]+)?$/i.test(p)) return '';
    // Rétrocompatibilité : anciennes entrées Supabase "./nom" -> "./images/nom"
    if (/^\.\/[a-z0-9._-]+(\.(jpe?g|png|webp|avif|gif))?(\?[a-z0-9._\-=&]+)?$/i.test(p)) {
      p = './images/' + p.slice(2);
    }
    var pathPart = p.split('?')[0];
    if (/\.(jpe?g|png|webp|avif|gif)$/i.test(pathPart)) return p;
    var query = p.includes('?') ? '?' + p.split('?').slice(1).join('?') : '';
    return pathPart + '.jpg' + query;
  };

  // Fallback image en 1 seule tentative (stoppe définitivement toute boucle 404)
  window.handleImgError = function (el) {
    if (!el || el.tagName !== 'IMG') return;
    if (el.dataset.imgTried === '1') {
      el.onerror = null;
      el.classList.add('hidden');
      return;
    }
    var src = el.getAttribute('src') || '';
    var m = src.match(/^([^?]+)\.(jpe?g|png)(\?.*)?$/i);
    if (!m) {
      el.dataset.imgTried = '1';
      el.onerror = null;
      el.classList.add('hidden');
      return;
    }
    el.dataset.imgTried = '1';
    var nextExt = m[2].toLowerCase() === 'png' ? '.jpg' : '.png';
    el.src = m[1] + nextExt + (m[3] || '');
  };

  // Délégation globale des erreurs d'images (évite tout attribut onerror="" inline)
  document.addEventListener('error', function (e) {
    var target = e.target;
    if (target && target.tagName === 'IMG' && target.dataset && target.dataset.imgFallback === '1') {
      window.handleImgError(target);
    }
  }, true);

  window.uid = function (prefix) {
    var p = prefix ? String(prefix) + '_' : '';
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return p + window.crypto.randomUUID();
    }
    var arr = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(arr);
    } else {
      for (var i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    return p + Array.from(arr, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  };

  window.parseDecimal = function (raw) {
    if (raw === null || raw === undefined) return NaN;
    var s = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
    if (s === '') return NaN;
    var n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  };

  window.safeJsonGet = function (key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw === null || raw === '') return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  };

  window.safeJsonSet = function (key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.warn('Échec écriture localStorage (' + key + ') :', e);
      return false;
    }
  };

  window.refreshIcons = function (scope) {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      try {
        window.lucide.createIcons(scope ? { root: scope } : undefined);
      } catch (e) {}
    }
  };

  window.isEditingElement = function (containerSelector) {
    var el = document.activeElement;
    if (!el || !el.tagName) return false;
    var isInput = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
    if (!isInput) return false;
    if (!containerSelector) return true;
    return !!(el.closest && el.closest(containerSelector));
  };

  // Aide modales accessible (backdrop mousedown+click, Escape, focus trap basique)
  var lastFocused = new WeakMap();
  window.wireModal = function (backdropId, closeFn, opts) {
    var back = document.getElementById(backdropId);
    if (!back || back.dataset.modalWired === '1') return;
    back.dataset.modalWired = '1';
    var downOnBackdrop = false;

    back.addEventListener('mousedown', function (e) {
      downOnBackdrop = (e.target === back);
    });
    back.addEventListener('click', function (e) {
      if (downOnBackdrop && e.target === back) closeFn();
      downOnBackdrop = false;
    });
    document.addEventListener('keydown', function (e) {
      if (back.classList.contains('hidden')) return;
      if (e.key === 'Escape' && (!opts || opts.allowEscape !== false)) {
        e.preventDefault();
        closeFn();
        return;
      }
      if (e.key === 'Tab') {
        var focusables = Array.prototype.slice.call(
          back.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
        ).filter(function (n) { return n.offsetParent !== null; });
        if (!focusables.length) return;
        var first = focusables[0], last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  };

  window.openModalEl = function (backdropId) {
    var back = document.getElementById(backdropId);
    if (!back) return;
    lastFocused.set(back, document.activeElement);
    back.classList.remove('hidden');
    if (typeof window.syncSnowState === 'function') window.syncSnowState();
    var first = back.querySelector('input:not([type="hidden"]), select, textarea, button');
    if (first) setTimeout(function () { try { first.focus(); } catch (e) {} }, 20);
  };

  window.closeModalEl = function (backdropId) {
    var back = document.getElementById(backdropId);
    if (!back) return;
    back.classList.add('hidden');
    if (typeof window.syncSnowState === 'function') window.syncSnowState();
    var prev = lastFocused.get(back);
    if (prev && typeof prev.focus === 'function') {
      try { prev.focus(); } catch (e) {}
    }
  };

  // Base64 helpers (Web Crypto & WebAuthn)
  window.bytesToBase64 = function (bytes) {
    var bin = '';
    var u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (var i = 0; i < u8.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  };

  window.base64ToBytes = function (b64) {
    var bin = atob(String(b64 || ''));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };

  window.bytesToBase64Url = function (bytes) {
    return window.bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };

  window.base64UrlToBytes = function (b64u) {
    var s = String(b64u || '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    return window.base64ToBytes(s);
  };

  // Navigation mobile : active aussi la dernière section courte en bas de page
  (function initMobileNavHighlight() {
    var links = Array.prototype.slice.call(document.querySelectorAll('#mobileBottomNav a'));
    if (!links.length) return;
    var sections = links.map(function (l) { return document.getElementById(l.dataset.tab); }).filter(Boolean);
    if (!sections.length) return;

    function setActive(id) {
      links.forEach(function (l) {
        l.classList.toggle('active-tab', l.dataset.tab === id);
      });
    }

    if ('IntersectionObserver' in window) {
      var observer = new IntersectionObserver(function (entries) {
        var visible = entries.filter(function (e) { return e.isIntersecting; });
        if (visible.length) {
          visible.sort(function (a, b) { return b.intersectionRatio - a.intersectionRatio; });
          setActive(visible[0].target.id);
        }
      }, { rootMargin: '-28% 0px -38% 0px', threshold: [0.05, 0.25, 0.5] });
      sections.forEach(function (s) { observer.observe(s); });
    }

    // Fallback bas de page pour activer Budget même s'il est court
    var t;
    window.addEventListener('scroll', function () {
      clearTimeout(t);
      t = setTimeout(function () {
        var nearBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 40;
        if (nearBottom) {
          setActive(sections[sections.length - 1].id);
        }
      }, 100);
    }, { passive: true });
  })();
})();

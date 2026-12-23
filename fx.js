/* =========================================================================
   FX : couche visuelle allégée (aurore douce, parallaxe, tiroirs, météo SVG)
   ========================================================================= */
(function () {
  'use strict';
  var root = document.documentElement;
  root.classList.add('js');
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $ = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };

  /* ---------- Habillage éditorial générique des jours ---------- */
  window.DAY_ART = {
    '2027-01-26': { img: './images/pont-continents', t: 'Atterrissage', e: 'sur une autre planète', p: 'Le rift entre deux continents, des fumerolles et un tunnel de lave.' },
    '2027-01-27': { img: './images/skogafoss', t: 'Cascades', e: 'et sable noir', p: "Des murs d'eau, une arche marine et des colonnes de basalte." },
    '2027-01-28': { img: './images/fjadrargljufur', t: 'Canyons', e: 'et mousse de lave', p: 'Un océan de lave pétrifiée, un canyon et le pied des glaciers.' },
    '2027-01-29': { img: './images/jokulsarlon', t: 'Les icebergs', e: 'de Jökulsárlón', p: 'Blocs de glace dérivants, phoques et plage des diamants.' },
    '2027-01-30': { img: './images/ice-cave', t: 'Sous la glace', e: 'au cœur du glacier', p: "Exploration glaciaire puis route de repli vers l'ouest." },
    '2027-01-31': { img: './images/geysir', t: 'Geysers', e: 'et eaux chaudes', p: "Le Cercle d'Or, une faille tectonique et bains chauds le soir." },
    '2027-02-01': { img: './images/harpa', t: 'Dernier cratère', e: 'premier souvenir', p: "Kerið, Reykjavík, son port et le retour près de l'aéroport." }
  };

  /* ---------- Toast sécurisé (textContent uniquement, zéro XSS) ---------- */
  var toastTimer;
  window.showToast = function (msg) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = '';
    if (msg && typeof msg === 'object') {
      if (msg.bold) {
        var b = document.createElement('b');
        b.textContent = String(msg.bold);
        t.appendChild(b);
        if (msg.text) t.appendChild(document.createTextNode(' ' + String(msg.text)));
      } else {
        t.textContent = String(msg.text || '');
      }
    } else {
      t.textContent = String(msg ?? '');
    }
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2800);
  };

  /* ---------- En-tête condensé + parallaxe héros (une boucle rAF) ---------- */
  var topbar = $('#topbar');
  var hero = $('#hero');
  var heroParts = hero ? $$('[data-depth]', hero) : [];
  var ticking = false;
  var snowController = null;

  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      var y = window.scrollY || 0;
      if (topbar) topbar.classList.toggle('scrolled', y > 40);
      document.body.classList.toggle('scrolled', y > 80);
      if (hero && !reduce && y < window.innerHeight * 1.15) {
        for (var i = 0; i < heroParts.length; i++) {
          var d = parseFloat(heroParts[i].dataset.depth) || 0;
          heroParts[i].style.transform = 'translate3d(0,' + (y * d).toFixed(1) + 'px,0)';
        }
      }
      if (snowController) snowController.syncState();
      ticking = false;
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- Apparitions au scroll (threshold 0.01 : jamais bloqué invisible) ---------- */
  var revealIO = 'IntersectionObserver' in window ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) {
        e.target.classList.add('in');
        revealIO.unobserve(e.target);
      }
    });
  }, { rootMargin: '0px 0px -4% 0px', threshold: 0.01 }) : null;

  function scanReveals(scope) {
    var list = $$('.reveal:not([data-r])', scope);
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      el.setAttribute('data-r', '1');
      if (revealIO) revealIO.observe(el); else el.classList.add('in');
    }
  }
  window.scanReveals = function () { scanReveals(document); };

  // MutationObserver filtré : ignore les ticks du compte à rebours (#countdown-section)
  var scanTimer;
  var mo = new MutationObserver(function (mutations) {
    var needsScan = false;
    for (var i = 0; i < mutations.length; i++) {
      var m = mutations[i];
      if (!m.addedNodes || m.addedNodes.length === 0) continue;
      if (m.target && m.target.closest && m.target.closest('#countdown-section, #snow, #toast')) continue;
      for (var j = 0; j < m.addedNodes.length; j++) {
        var n = m.addedNodes[j];
        if (n.nodeType === 1 && (n.classList.contains('reveal') || (n.querySelector && n.querySelector('.reveal')))) {
          needsScan = true;
          break;
        }
      }
      if (needsScan) break;
    }
    if (!needsScan) return;
    clearTimeout(scanTimer);
    scanTimer = setTimeout(function () { scanReveals(document); }, 60);
  });
  mo.observe(document.body, { childList: true, subtree: true });
  scanReveals(document);

  /* ---------- Ambiance selon le chapitre visible ---------- */
  if ('IntersectionObserver' in window) {
    var moodIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) document.body.dataset.mood = e.target.dataset.mood;
      });
    }, { rootMargin: '-40% 0px -50% 0px' });
    $$('[data-mood]').forEach(function (el) { moodIO.observe(el); });
  }

  /* ---------- Neige légère (DPR=1 sur mobile, pause hors héros / modales / verrou) ---------- */
  snowController = (function snow() {
    var c = $('#snow');
    if (!c || reduce) return null;
    var ctx = c.getContext('2d');
    if (!ctx) return null;
    var W = 0, H = 0, lastW = 0, flakes = [], rafId = 0, running = false;
    var N = window.innerWidth < 768 ? 30 : 62;

    function size(force) {
      var vw = window.innerWidth;
      var vh = window.innerHeight;
      // Ignore les variations verticales seules sur mobile (barre d'adresse)
      if (!force && lastW && Math.abs(vw - lastW) < 4) return;
      lastW = vw;
      var dpr = vw < 768 ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      W = c.width = Math.round(vw * dpr);
      H = c.height = Math.round(vh * dpr);
      c.style.width = vw + 'px';
      c.style.height = vh + 'px';
    }
    size(true);

    var resizeTimer;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { size(false); }, 180);
    });

    for (var i = 0; i < N; i++) {
      flakes.push({
        x: Math.random(), y: Math.random(),
        r: Math.random() * 1.5 + 0.6,
        v: Math.random() * 0.00028 + 0.0001,
        s: Math.random() * Math.PI * 2,
        a: Math.random() * 0.42 + 0.2
      });
    }

    var t = 0;
    function shouldRun() {
      if (document.hidden) return false;
      var authState = root.getAttribute('data-auth-state');
      if (authState && authState !== 'unlocked') return false;
      if (document.querySelector('.modal-back:not(.hidden), #imageLightbox:not(.hidden)')) return false;
      if ((window.scrollY || 0) > window.innerHeight * 1.05) return false;
      return true;
    }

    function frame() {
      if (!shouldRun()) {
        running = false;
        rafId = 0;
        c.classList.add('paused');
        return;
      }
      t += 0.008;
      ctx.clearRect(0, 0, W, H);
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        f.y += f.v * 16;
        f.x += Math.sin(t + f.s) * 0.0003;
        if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
        ctx.beginPath();
        ctx.fillStyle = 'rgba(235,247,255,' + f.a + ')';
        ctx.arc(f.x * W, f.y * H, f.r * (W / Math.max(1, window.innerWidth)), 0, 6.283);
        ctx.fill();
      }
      rafId = requestAnimationFrame(frame);
    }

    function syncState() {
      var want = shouldRun();
      c.classList.toggle('paused', !want);
      if (want && !running) {
        running = true;
        rafId = requestAnimationFrame(frame);
      } else if (!want && running) {
        running = false;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    document.addEventListener('visibilitychange', syncState);
    syncState();
    return { syncState: syncState };
  })();
  window.syncSnowState = function () { if (snowController) snowController.syncState(); };

  /* ---------- Étoile filante ---------- */
  (function shooting() {
    var s = $('#shootingStar');
    if (!s || reduce) return;
    function go() {
      if (!document.hidden && root.getAttribute('data-auth-state') === 'unlocked' && (window.scrollY || 0) < window.innerHeight) {
        s.style.top = (6 + Math.random() * 28) + '%';
        s.style.left = (28 + Math.random() * 60) + '%';
        s.classList.remove('go');
        void s.offsetWidth;
        s.classList.add('go');
      }
      setTimeout(go, 14000 + Math.random() * 10000);
    }
    setTimeout(go, 4000);
  })();

  /* ---------- Tap sur le ciel ---------- */
  var phrases = [
    { bold: 'Kp 7', text: "· le ciel s'embrase" },
    { bold: 'Gleðilegt ferðalag !', text: '· bon voyage' },
    { bold: 'Þetta reddast', text: "· ça finira par s'arranger" },
    { bold: 'Norðurljós', text: '· les lumières du nord' },
    { bold: 'Skál !', text: '· à nous deux' }
  ];
  var pi = 0;
  var sky = $('#hero');
  if (sky) {
    sky.addEventListener('click', function (e) {
      if (e.target.closest('a,button,select,input')) return;
      document.body.classList.add('aurora-burst');
      clearTimeout(window.__burstT);
      window.__burstT = setTimeout(function () { document.body.classList.remove('aurora-burst'); }, 2600);
      if (navigator.vibrate) try { navigator.vibrate(10); } catch (err) {}
      window.showToast(phrases[pi++ % phrases.length]);
    });
  }

  /* ---------- Tiroirs repliables ---------- */
  var chapters = $$('.chapter');
  var drawerState = {};
  try { drawerState = JSON.parse(localStorage.getItem('islande-drawers') || '{}') || {}; } catch (e) { drawerState = {}; }
  function saveDrawers() { try { localStorage.setItem('islande-drawers', JSON.stringify(drawerState)); } catch (e) {} }
  var CHEV = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  var ANIM = reduce ? 0 : 460;

  function hasContent(nodes) {
    return nodes.some(function (n) { return n.nodeType === 1 || (n.nodeType === 3 && n.textContent.trim()); });
  }

  function buildDrawer(sec) {
    var head = $('.chap-head', sec);
    if (!head || !sec.id) return;
    var wrap = head.parentElement;
    var drawer = document.createElement('div');
    drawer.className = 'drawer';
    drawer.id = sec.id + '-drawer';
    var inner = document.createElement('div');
    inner.className = 'drawer-in';
    drawer.appendChild(inner);

    var rest = [], n = head.nextSibling;
    while (n) { rest.push(n); n = n.nextSibling; }
    if (hasContent(rest)) {
      var w2 = document.createElement('div');
      w2.className = wrap.className;
      rest.forEach(function (x) { w2.appendChild(x); });
      inner.appendChild(w2);
    }
    var after = [];
    n = wrap.nextSibling;
    while (n) { after.push(n); n = n.nextSibling; }
    after.forEach(function (x) { inner.appendChild(x); });
    sec.appendChild(drawer);

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'drawer-toggle';
    btn.setAttribute('aria-controls', drawer.id);
    btn.innerHTML = '<span class="dt-label"></span>' + CHEV;
    head.appendChild(btn);
    head.classList.add('drawer-head');
    head.addEventListener('click', function (e) {
      if (e.target.closest('a,input,select,textarea')) return;
      var sel = window.getSelection ? String(window.getSelection()) : '';
      if (sel && sel.trim().length > 0 && !e.target.closest('.drawer-toggle')) return;
      setOpen(sec, !sec.classList.contains('open'));
    });
    sec._btn = btn; sec._drawer = drawer; sec._head = head;
    syncAria(sec);
  }

  function syncAria(sec) {
    var open = sec.classList.contains('open');
    if (!sec._btn) return;
    sec._btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    var lbl = sec._btn.querySelector('.dt-label');
    if (lbl) lbl.textContent = open ? 'Replier' : 'Déplier';
    if ('inert' in sec._drawer) sec._drawer.inert = !open;
  }

  function refreshMapAfterOpen(sec) {
    if (sec && sec.id === 'map-section') {
      window.dispatchEvent(new Event('resize'));
      if (typeof window.invalidateLeafletMap === 'function') window.invalidateLeafletMap();
    }
  }

  function setOpen(sec, open, instant) {
    if (!sec._drawer || open === sec.classList.contains('open')) return 0;
    clearTimeout(sec._t);
    if (open) {
      sec.classList.add('open');
      if (instant || !ANIM) {
        sec.classList.add('settled');
        requestAnimationFrame(function () { refreshMapAfterOpen(sec); });
      } else {
        sec._t = setTimeout(function () {
          sec.classList.add('settled');
          refreshMapAfterOpen(sec);
        }, ANIM);
      }
    } else {
      var top = sec._head.getBoundingClientRect().top;
      if (top < 0) window.scrollTo({ top: window.scrollY + top - 70, behavior: 'auto' });
      sec.classList.remove('settled');
      void sec.offsetHeight;
      sec.classList.remove('open');
    }
    drawerState[sec.id] = open ? 1 : 0;
    saveDrawers();
    syncAria(sec);
    syncAll();
    return instant ? 0 : ANIM;
  }

  window.openChapter = function (id, instant) {
    var el = id ? document.getElementById(id) : null;
    var sec = el && el.closest('.chapter');
    if (!sec) return 0;
    if (sec.classList.contains('open')) {
      refreshMapAfterOpen(sec);
      return 0;
    }
    return setOpen(sec, true, instant);
  };

  chapters.forEach(buildDrawer);
  chapters.forEach(function (sec) {
    if (drawerState[sec.id]) {
      sec.classList.add('open', 'settled');
      syncAria(sec);
    }
  });

  var allBtn = null;
  function syncAll() {
    if (!allBtn) return;
    var all = chapters.every(function (s) { return s.classList.contains('open'); });
    allBtn.textContent = all ? 'Tout replier' : 'Tout déplier';
    allBtn._all = all;
  }
  if (chapters[0]) {
    var bar = document.createElement('div');
    bar.className = 'wrap drawer-all';
    allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'drawer-toggle';
    bar.appendChild(allBtn);
    chapters[0].parentNode.insertBefore(bar, chapters[0]);
    allBtn.addEventListener('click', function () {
      var target = !allBtn._all;
      chapters.forEach(function (s) { setOpen(s, target); });
    });
    syncAll();
  }

  // Lien direct sûr (#day-… : exécuté aussi après le rendu de jours.js via boot.js)
  window.scrollToHashTarget = function () {
    if (!location.hash || location.hash.length <= 1) return;
    var raw = location.hash.slice(1);
    var id = '';
    try { id = decodeURIComponent(raw); } catch (e) { return; }
    var el = id ? document.getElementById(id) : null;
    if (!el) return;
    var wait = window.openChapter(id);
    setTimeout(function () {
      el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    }, wait + 30);
  };

  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[href^="#"]');
    if (!a) return;
    var href = a.getAttribute('href');
    if (!href || href.length <= 1) return;
    var id = href.slice(1);
    var el = document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    var wait = window.openChapter(id);
    setTimeout(function () {
      el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    }, wait + 20);
  });

  /* ---------- Illustrations météo animées ---------- */
  var CLOUD = 'M22 58c-9 0-14-6-14-13 0-6 4-11 10-12 1-10 9-16 18-16 8 0 14 4 17 10 1-.3 3-.5 4-.5 8 0 13 6 13 13s-5 14-13 14z';
  var cloud = function (cls, fill) {
    return '<path class="' + cls + '" d="' + CLOUD + '" fill="url(#' + (fill || 'gCloud') + ')"/>';
  };
  var sunCore = function (x, y, s) {
    var rays = '';
    for (var i = 0; i < 8; i++) {
      rays += '<line x1="40" y1="6" x2="40" y2="14" transform="rotate(' + i * 45 + ' 40 40)"/>';
    }
    return '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')">' +
      '<g class="w-rays" stroke="#ffd27a" stroke-width="3" stroke-linecap="round">' + rays + '</g>' +
      '<circle class="w-sun" cx="40" cy="40" r="15" fill="url(#gSun)"/></g>';
  };
  var ART = {
    sun: sunCore(0, 0, 1),
    partly: sunCore(-8, -8, .78) + '<g class="w-drift">' + cloud('', 'gCloud') + '</g>',
    cloud: '<g class="w-drift2" opacity=".55" transform="translate(-4 -8) scale(.8)">' + cloud('', 'gCloudDark') + '</g>' +
      '<g class="w-drift">' + cloud('', 'gCloud') + '</g>',
    fog: '<g class="w-drift2" opacity=".9">' + cloud('', 'gCloudDark') + '</g>' +
      '<g stroke="#cfe4f2" stroke-width="3.2" stroke-linecap="round" opacity=".85">' +
      '<line class="w-fog a" x1="14" y1="62" x2="56" y2="62"/><line class="w-fog b" x1="24" y1="70" x2="68" y2="70"/></g>',
    rain: '<g class="w-drift2">' + cloud('', 'gCloudDark') + '</g>' +
      '<g stroke="#7cc7ff" stroke-width="3" stroke-linecap="round">' +
      '<line class="w-drop d1" x1="26" y1="62" x2="23" y2="70"/><line class="w-drop d2" x1="40" y1="62" x2="37" y2="70"/>' +
      '<line class="w-drop d3" x1="54" y1="62" x2="51" y2="70"/></g>',
    snow: '<g class="w-drift2">' + cloud('', 'gCloud') + '</g>' +
      '<g fill="#fff"><circle class="w-flake f1" cx="26" cy="64" r="2.6"/><circle class="w-flake f2" cx="40" cy="64" r="2.2"/>' +
      '<circle class="w-flake f3" cx="54" cy="64" r="2.8"/><circle class="w-flake f4" cx="33" cy="64" r="1.8"/></g>',
    storm: '<g class="w-drift2">' + cloud('', 'gCloudDark') + '</g>' +
      '<polygon class="w-bolt" points="42,56 32,72 40,72 36,84 52,64 43,64 48,56" fill="#ffe14d"/>'
  };
  window.getWeatherKind = function (code) {
    if (code === 0) return 'sun';
    if (code === 1 || code === 2) return 'partly';
    if (code === 3) return 'cloud';
    if (code === 45 || code === 48) return 'fog';
    if ([51, 53, 55, 61, 63, 65, 80, 81, 82].indexOf(code) > -1) return 'rain';
    if ([71, 73, 75, 77, 85, 86].indexOf(code) > -1) return 'snow';
    if ([95, 96, 99].indexOf(code) > -1) return 'storm';
    return 'partly';
  };
  window.weatherArt = function (kind) {
    return '<svg class="w-art" viewBox="0 0 80 80" aria-hidden="true">' + (ART[kind] || ART.partly) + '</svg>';
  };
})();

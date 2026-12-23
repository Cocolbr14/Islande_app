// =========================================================================
// MODULE LIGHTBOX : zoom molette / boutons / pinch 2 doigts + clamp + guards
// =========================================================================
(function () {
  'use strict';

  var currentZoom = 1;
  var panX = 0;
  var panY = 0;
  var isDragging = false;
  var startX = 0;
  var startY = 0;
  var pinchStartDist = 0;
  var pinchStartZoom = 1;

  var $ = function (id) { return document.getElementById(id); };

  function isOpen() {
    var modal = $('imageLightbox');
    return Boolean(modal && !modal.classList.contains('hidden'));
  }

  function clampPan() {
    var vp = $('lightboxViewport');
    var img = $('lightboxImg');
    if (!vp || !img || currentZoom <= 1.01) {
      panX = 0;
      panY = 0;
      return;
    }
    var maxX = Math.max(0, (img.offsetWidth * currentZoom - vp.clientWidth) / 2 + 60);
    var maxY = Math.max(0, (img.offsetHeight * currentZoom - vp.clientHeight) / 2 + 60);
    panX = Math.max(-maxX, Math.min(maxX, panX));
    panY = Math.max(-maxY, Math.min(maxY, panY));
  }

  function updateTransform() {
    var img = $('lightboxImg');
    var zoomText = $('zoomLevelDisplay');
    clampPan();
    if (img) img.style.transform = 'translate(' + panX.toFixed(1) + 'px,' + panY.toFixed(1) + 'px) scale(' + currentZoom.toFixed(3) + ')';
    if (zoomText) zoomText.textContent = Math.round(currentZoom * 100) + '%';
  }

  function resetZoom() {
    currentZoom = 1;
    panX = 0;
    panY = 0;
    updateTransform();
  }

  function zoomBy(delta) {
    currentZoom = Math.min(Math.max(1, currentZoom + delta), 4.0);
    if (Math.abs(currentZoom - 1) < 0.01) {
      currentZoom = 1;
      panX = 0;
      panY = 0;
    }
    updateTransform();
  }

  function openLightbox(imgSrc, title) {
    var safe = window.getImgSrc ? window.getImgSrc(imgSrc) : String(imgSrc || '');
    if (!safe) return;
    var modal = $('imageLightbox');
    var img = $('lightboxImg');
    var titleEl = $('lightboxTitle');
    if (!modal || !img) return;
    img.dataset.imgTried = '0';
    img.classList.remove('hidden');
    img.src = safe;
    if (titleEl) titleEl.textContent = String(title || 'Lieu');
    resetZoom();
    modal.classList.remove('hidden');
    if (typeof window.syncSnowState === 'function') window.syncSnowState();
  }

  function closeLightbox() {
    var modal = $('imageLightbox');
    var img = $('lightboxImg');
    if (modal) modal.classList.add('hidden');
    if (img) {
      img.removeAttribute('src');
      img.classList.remove('hidden');
    }
    isDragging = false;
    pinchStartDist = 0;
    resetZoom();
    if (typeof window.syncSnowState === 'function') window.syncSnowState();
  }

  function touchDist(t1, t2) {
    var dx = t2.clientX - t1.clientX;
    var dy = t2.clientY - t1.clientY;
    return Math.hypot(dx, dy);
  }

  function init() {
    $('lbZoomIn')?.addEventListener('click', function () { zoomBy(0.25); });
    $('lbZoomOut')?.addEventListener('click', function () { zoomBy(-0.25); });
    $('lbReset')?.addEventListener('click', resetZoom);
    $('lbClose')?.addEventListener('click', closeLightbox);

    var modal = $('imageLightbox');
    var vp = $('lightboxViewport');
    var img = $('lightboxImg');
    if (img) img.addEventListener('error', function () { window.handleImgError(img); });

    if (vp) {
      vp.addEventListener('click', function (e) {
        if (e.target === vp && currentZoom <= 1.01) closeLightbox();
      });
      vp.addEventListener('wheel', function (e) {
        if (!isOpen()) return;
        e.preventDefault();
        zoomBy(e.deltaY < 0 ? 0.2 : -0.2);
      }, { passive: false });

      vp.addEventListener('mousedown', function (e) {
        if (!isOpen() || currentZoom <= 1.01) return;
        e.preventDefault();
        isDragging = true;
        startX = e.clientX - panX;
        startY = e.clientY - panY;
      });

      vp.addEventListener('touchstart', function (e) {
        if (!isOpen()) return;
        if (e.touches.length === 2) {
          isDragging = false;
          pinchStartDist = touchDist(e.touches[0], e.touches[1]);
          pinchStartZoom = currentZoom;
        } else if (e.touches.length === 1 && currentZoom > 1.01) {
          isDragging = true;
          startX = e.touches[0].clientX - panX;
          startY = e.touches[0].clientY - panY;
        }
      }, { passive: true });

      vp.addEventListener('touchmove', function (e) {
        if (!isOpen()) return;
        if (e.touches.length === 2 && pinchStartDist > 0) {
          e.preventDefault();
          var ratio = touchDist(e.touches[0], e.touches[1]) / pinchStartDist;
          currentZoom = Math.min(Math.max(1, pinchStartZoom * ratio), 4.0);
          updateTransform();
        } else if (isDragging && e.touches.length === 1 && currentZoom > 1.01) {
          e.preventDefault();
          panX = e.touches[0].clientX - startX;
          panY = e.touches[0].clientY - startY;
          updateTransform();
        }
      }, { passive: false });

      vp.addEventListener('touchend', function (e) {
        if (e.touches.length < 2) pinchStartDist = 0;
        if (e.touches.length === 0) isDragging = false;
      });
    }

    window.addEventListener('mousemove', function (e) {
      if (!isDragging || !isOpen()) return;
      panX = e.clientX - startX;
      panY = e.clientY - startY;
      updateTransform();
    });
    window.addEventListener('mouseup', function () { isDragging = false; });

    window.addEventListener('keydown', function (e) {
      if (!isOpen()) return;
      if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === '+' || e.key === '=') zoomBy(0.25);
      else if (e.key === '-') zoomBy(-0.25);
      else if (e.key === '0') resetZoom();
    });

    if (modal) modal.addEventListener('dblclick', function (e) {
      if (e.target === img) {
        if (currentZoom > 1.01) resetZoom();
        else zoomBy(1.0);
      }
    });
  }

  window.openLightbox = openLightbox;
  window.closeLightbox = closeLightbox;
  window.zoomLightbox = zoomBy;
  window.resetLightboxZoom = resetZoom;

  init();
})();

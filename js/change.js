// =========================================================================
// CONVERTISSEUR EUR <-> ISK (taux mis en cache localement + actualisation)
// =========================================================================
(function () {
  'use strict';

  var CACHE_KEY = 'islande_fx_rate_v1';
  var DEFAULT_RATE = 150;
  var DEFAULT_DATE = 'réf. 2026';

  function getRateData() {
    var saved = window.safeJsonGet(CACHE_KEY, null);
    if (saved && Number.isFinite(Number(saved.rate)) && Number(saved.rate) > 0) {
      return { rate: Number(saved.rate), date: String(saved.date || DEFAULT_DATE) };
    }
    return { rate: DEFAULT_RATE, date: DEFAULT_DATE };
  }

  function updateLabel() {
    var lbl = document.getElementById('rateInfoLabel');
    if (!lbl) return;
    var d = getRateData();
    lbl.textContent = 'Taux indicatif : 1 € ≈ ' + d.rate.toFixed(1).replace('.', ',') + ' ISK (' + d.date + ')';
  }

  function convert(source) {
    var iskEl = document.getElementById('iskInput');
    var eurEl = document.getElementById('eurInput');
    if (!iskEl || !eurEl) return;
    var rate = getRateData().rate;

    if (source === 'isk') {
      if (iskEl.value.trim() === '') { eurEl.value = ''; return; }
      var iskVal = window.parseDecimal(iskEl.value);
      if (!Number.isFinite(iskVal) || iskVal < 0) { eurEl.value = ''; return; }
      eurEl.value = (iskVal / rate).toFixed(2);
    } else {
      if (eurEl.value.trim() === '') { iskEl.value = ''; return; }
      var eurVal = window.parseDecimal(eurEl.value);
      if (!Number.isFinite(eurVal) || eurVal < 0) { iskEl.value = ''; return; }
      iskEl.value = String(Math.round(eurVal * rate));
    }
  }

  async function refreshRate() {
    var btn = document.getElementById('rateRefreshBtn');
    if (!navigator.onLine) {
      if (window.showToast) window.showToast('Hors-ligne : taux local conservé');
      return;
    }
    if (btn) btn.disabled = true;
    try {
      var res = await fetch('https://open.er-api.com/v6/latest/EUR');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      var isk = data && data.rates ? Number(data.rates.ISK) : NaN;
      if (!Number.isFinite(isk) || isk <= 0) throw new Error('Taux invalide');
      var dateStr = new Date().toLocaleDateString('fr-FR');
      window.safeJsonSet(CACHE_KEY, { rate: isk, date: dateStr });
      updateLabel();
      convert('isk');
      if (window.showToast) window.showToast('Taux EUR/ISK mis à jour');
    } catch (e) {
      if (window.showToast) window.showToast('Mise à jour impossible : taux précédent conservé');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  document.getElementById('iskInput')?.addEventListener('input', function () { convert('isk'); });
  document.getElementById('eurInput')?.addEventListener('input', function () { convert('eur'); });
  document.getElementById('rateRefreshBtn')?.addEventListener('click', refreshRate);
  updateLabel();
  window.convertCurrency = convert;
})();

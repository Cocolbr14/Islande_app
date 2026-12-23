// =========================================================================
// WIDGET "AUJOURD'HUI" (heure d'Islande UTC+0, optional chaining, guards)
// =========================================================================
(function () {
  'use strict';

  function renderTodayWidget() {
    var section = document.getElementById("today-section");
    var container = document.getElementById("today-widget-container");
    if (!section || !container || typeof window.DAYS_CONFIG === 'undefined') return;

    var todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'Atlantic/Reykjavik' });
    var dayCfg = window.DAYS_CONFIG.find(function (d) { return d.key === todayKey; });
    if (!dayCfg) {
      section.classList.add("hidden");
      return;
    }

    section.classList.remove("hidden");
    var steps = (typeof window.getSteps === 'function' ? window.getSteps() : []).filter(function (s) { return s.dateKey === todayKey; });
    var mealsAll = (typeof window.getMeals === 'function') ? window.getMeals() : {};
    var meals = (mealsAll && mealsAll[todayKey]) ? mealsAll[todayKey] : {};
    var lunch = (meals.lunch && meals.lunch.title) ? meals.lunch.title : '';
    var dinner = (meals.dinner && meals.dinner.title) ? meals.dinner.title : '';
    var parts = String(dayCfg.fullLabel || '').split(' ');

    container.innerHTML =
      '<div class="today-card reveal in">' +
        '<span class="cd-label"><span class="pulse-dot" aria-hidden="true"></span> Aujourd\'hui</span>' +
        '<h3>' + window.escapeHtml(parts[0] || '') + ' <em>' + window.escapeHtml(parts.slice(1).join(' ')) + '</em></h3>' +
        '<div class="today-steps">' +
          (steps.length
            ? steps.map(function (s) {
                var nm = typeof window.getStepDisplayName === 'function' ? window.getStepDisplayName(s) : (s.name || '');
                return '<div class="today-step"><time>' + (window.escapeHtml(s.time || '') || '—') + '</time><span>' + window.escapeHtml(nm) + '</span></div>';
              }).join('')
            : '<span class="today-empty">Pas d\'étape prévue aujourd\'hui.</span>') +
        '</div>' +
        '<div class="today-meals">🍽️ Midi : ' + (window.escapeHtml(lunch) || 'À définir') + ' • Soir : ' + (window.escapeHtml(dinner) || 'À définir') + '</div>' +
      '</div>';
  }

  window.renderTodayWidget = renderTodayWidget;
})();

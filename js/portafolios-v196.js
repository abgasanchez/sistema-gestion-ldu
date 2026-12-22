/* v196: PORTAFOLIOS de Inventario LDU (PORTAFOLIO ACTUAL / NUEVO PORTAFOLIO).
 * Pedido del usuario: separar los modelos actuales de los nuevos en "📦 Resumen de Stock por Modelo" y en "📥 Importar Masivo",
 * y poder migrar modelos de un portafolio a otro. Un portafolio es una clasificación de MODELOS (backend: portfolio-service.gs);
 * migrar un modelo mueve toda su información (equipos, Stock, incidencias) porque todo se agrupa por modelo.
 * Este archivo: (1) lduPortfolioOf(modelo) usado por el Resumen (active-fixes-v97.js), (2) la ventana "🔀 Portafolios" para migrar,
 * (3) en Importar Masivo, la tarjeta "Stock Vivo" se divide en dos y el portafolio elegido viaja con la importación. */
(function () {
  'use strict';
  var DEFAULT = {
    ACTUAL: ['V60 LITE', 'V70', 'V70 FE', 'X300 PRO', 'Y05', 'Y11 5G', 'Y21 5G', 'Y21D', 'Y31', 'Y31_512'],
    NUEVO: ['X500 PRO MAX BLACK', 'X500 PRO MAX GRAY', 'V80 LITE BLACK', 'V80 LITE PINK', 'Y32 5G BLACK', 'Y32 5G GOLD']
  };
  var LABEL = { ACTUAL: 'PORTAFOLIO ACTUAL', NUEVO: 'NUEVO PORTAFOLIO' };
  var ALIAS = { Y11: 'Y11 5G', Y21: 'Y21 5G', V25E: 'V25 E' };
  var esc = function (v) { return (typeof safe === 'function') ? safe(v == null ? '' : v) : String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function key(m) {
    var s = String(m == null ? '' : m).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
    s = ALIAS[s] || s; return s.replace(/[^A-Z0-9]/g, '');
  }
  function catalog() { var c = (typeof state !== 'undefined' && state && state.portfolios) || null; return (c && c.ACTUAL && c.NUEVO) ? c : DEFAULT; }
  window.lduPortfolioOf = function (model) {
    var k = key(model); if (!k) return '';
    var c = catalog();
    if (c.NUEVO.some(function (m) { return key(m) === k; })) return 'NUEVO';
    if (c.ACTUAL.some(function (m) { return key(m) === k; })) return 'ACTUAL';
    return '';
  };

  /* ---------------- Ventana de migración ---------------- */
  window.lduOpenPortfolioManager = async function () {
    var drawer = document.createElement('div'); drawer.className = 'drawer';
    drawer.innerHTML = '<aside class="drawer-card" style="width:min(900px,100%)"><div class="section-head"><h2>🔀 Portafolios de Inventario LDU</h2><button class="btn secondary" id="pf-x">✕</button></div><div id="pf-body" class="empty">Cargando…</div></aside>';
    document.body.appendChild(drawer);
    var body = drawer.querySelector('#pf-body'); drawer.querySelector('#pf-x').onclick = function () { drawer.remove(); };
    var data = null;
    async function load() {
      var r = await api('getPortfolios');
      if (!r || r.status !== 'ok') throw new Error((r && r.message) || 'No se pudieron leer los portafolios.');
      data = r.data; draw();
    }
    function column(name) {
      var items = data.detail[name].slice();
      if (name === 'ACTUAL') (data.unassigned || []).forEach(function (u) { items.push({ modelo: u.modelo, stock: u.stock, equipos: u.equipos, sinAsignar: true }); });
      items.sort(function (a, b) { return a.modelo < b.modelo ? -1 : 1; });
      return '<div style="flex:1;min-width:260px"><h3 style="margin:0 0 8px">' + (name === 'ACTUAL' ? '📗 ' : '🆕 ') + LABEL[name] + ' <span class="muted">(' + items.length + ')</span></h3><div style="border:1px solid var(--line,#dbe4f3);border-radius:10px;max-height:46vh;overflow:auto">'
        + (items.map(function (it) { return '<label style="display:flex;gap:8px;align-items:center;padding:7px 10px;border-bottom:1px solid var(--line,#eef2f8);cursor:pointer"><input type="checkbox" data-pf-col="' + name + '" value="' + esc(it.modelo) + '"><span style="flex:1"><b>' + esc(it.modelo) + '</b>' + (it.sinAsignar ? ' <span class="badge yellow">sin asignar</span>' : '') + '</span><span class="muted" style="font-size:11px">' + it.stock + ' stock · ' + it.equipos + ' equipos</span></label>'; }).join('') || '<div class="empty" style="padding:14px">Sin modelos.</div>') + '</div></div>';
    }
    function draw() {
      body.className = '';
      body.innerHTML = '<p class="muted" style="margin:0 0 12px">Un portafolio agrupa <b>modelos</b>. Al migrar un modelo, <b>todo lo registrado con ese modelo</b> (equipos, Stock e incidencias) pasa con él al otro portafolio. Marca los modelos y elige el destino.</p>'
        + '<div style="display:flex;gap:16px;flex-wrap:wrap">' + column('ACTUAL') + '<div style="display:flex;flex-direction:column;gap:10px;justify-content:center"><button class="btn" id="pf-to-nuevo">➡️ Mover a NUEVO</button><button class="btn" id="pf-to-actual">⬅️ Mover a ACTUAL</button></div>' + column('NUEVO') + '</div>'
        + '<h3 style="margin:16px 0 8px">＋ Agregar un modelo nuevo</h3><div class="toolbar" style="margin:0"><input id="pf-new" class="input" placeholder="Ej.: X500 PRO MAX BLACK"><select id="pf-new-target" class="select"><option value="NUEVO">NUEVO PORTAFOLIO</option><option value="ACTUAL">PORTAFOLIO ACTUAL</option></select><button class="btn secondary" id="pf-add">Agregar</button></div><div id="pf-msg" class="muted" style="margin-top:10px"></div>';
      var msg = body.querySelector('#pf-msg');
      async function migrate(models, target, confirmText) {
        if (!models.length) { msg.textContent = 'Selecciona al menos un modelo.'; return; }
        if (!confirm(confirmText + '\n\n' + models.join('\n'))) return;
        msg.textContent = 'Guardando…';
        try {
          var r = await api('migratePortfolio', { models: JSON.stringify(models), target: target, userId: (typeof lduUserId === 'function' ? lduUserId() : '') });
          if (!r || r.status !== 'ok') throw new Error((r && r.message) || 'No se pudo migrar.');
          if (r.data && r.data.catalog) state.portfolios = r.data.catalog;
          if (typeof window.lduInvalidateSnapshot === 'function') window.lduInvalidateSnapshot();
          await load(); msg = body.querySelector('#pf-msg'); msg.textContent = '✅ ' + (r.message || 'Listo.');
          if (typeof navigate === 'function' && state.view === 'dashboard') navigate('dashboard');
        } catch (e) { msg.textContent = '❌ ' + e.message; }
      }
      var picked = function (col) { return Array.prototype.map.call(body.querySelectorAll('[data-pf-col="' + col + '"]:checked'), function (c) { return c.value; }); };
      body.querySelector('#pf-to-nuevo').onclick = function () { var m = picked('ACTUAL'); migrate(m, 'NUEVO', '¿Mover ' + m.length + ' modelo(s) con TODA su información a NUEVO PORTAFOLIO?'); };
      body.querySelector('#pf-to-actual').onclick = function () { var m = picked('NUEVO'); migrate(m, 'ACTUAL', '¿Mover ' + m.length + ' modelo(s) con TODA su información a PORTAFOLIO ACTUAL?'); };
      body.querySelector('#pf-add').onclick = function () { var v = String(body.querySelector('#pf-new').value || '').trim(), t = body.querySelector('#pf-new-target').value; if (!v) { msg.textContent = 'Escribe el nombre del modelo.'; return; } migrate([v], t, '¿Agregar el modelo a ' + LABEL[t] + '?'); };
    }
    try { await load(); } catch (e) { body.className = 'empty'; body.textContent = '❌ ' + e.message; }
  };

  /* ---------------- Importar Masivo: Stock Vivo por portafolio ---------------- */
  var prevRenderImport = window.renderImport;
  if (typeof prevRenderImport === 'function') {
    window.renderImport = renderImport = function () {
      var out = prevRenderImport.apply(this, arguments);
      try {
        var cards = Array.prototype.slice.call(document.querySelectorAll('#app .import-card')), card = cards.filter(function (c) { var h = c.querySelector('h3'); return h && /^\s*Stock Vivo\s*$/i.test(h.textContent); })[0];
        if (card && !document.querySelector('#app .import-card[data-portfolio="NUEVO"]')) {
          card.setAttribute('data-portfolio', 'ACTUAL'); card.querySelector('h3').textContent = 'Stock Vivo — PORTAFOLIO ACTUAL';
          var nuevo = document.createElement('article'); nuevo.className = 'import-card'; nuevo.setAttribute('data-portfolio', 'NUEVO');
          nuevo.innerHTML = '<h3>Stock Vivo — NUEVO PORTAFOLIO</h3><input type="file" accept=".csv,.xlsx,.xls" data-file="2" data-pf="NUEVO"><button class="btn" data-preview="2" disabled>👁️ Revisar vista previa</button><div class="import-message" data-message="2"></div>';
          card.parentNode.insertBefore(nuevo, card.nextSibling);
          var input = nuevo.querySelector('input'), btn = nuevo.querySelector('[data-preview]');
          input.onchange = function () { window.__lduImportPortfolio = 'NUEVO'; btn.disabled = !input.files.length; btn.onclick = function () { window.__lduImportPortfolio = 'NUEVO'; previewImport(input.files[0], 2, nuevo); }; };
          var actualInput = card.querySelector('input[type=file]'); if (actualInput) actualInput.setAttribute('data-pf', 'ACTUAL');
        }
      } catch (e) {}
      return out;
    };
  }
  /* el portafolio de la tarjeta usada viaja con cada lote de importRows del Stock Vivo (módulo 2) */
  document.addEventListener('change', function (ev) { var t = ev.target; if (t && t.matches && t.matches('input[type=file][data-file="2"]')) window.__lduImportPortfolio = t.getAttribute('data-pf') || 'ACTUAL'; }, true);
  var prevApi = window.api;
  if (typeof prevApi === 'function') {
    window.api = api = async function (action, payload) {
      if (action === 'importRows' && payload && Number(payload.module) === 2 && !payload.portfolio) payload = Object.assign({}, payload, { portfolio: window.__lduImportPortfolio || 'ACTUAL' });
      return prevApi(action, payload);
    };
  }
}());

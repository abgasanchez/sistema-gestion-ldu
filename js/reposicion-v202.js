/* v202: pedido del usuario — una ventana en Herramientas, con el mismo diseño de IMEI NO VIVO, que diga REPOSICIÓN y reúna todas las
 * reposiciones registradas en Incidencias, para saber cuáles son los IMEI nuevos, con una sincronización.
 * Una "reposición" es una incidencia cuya MODALIDAD es REPOSICIÓN (la misma que cuenta la tarjeta 🔁 REPOSICIÓN del módulo Incidencias).
 * La ventana NO guarda una copia aparte: se arma siempre a partir de las incidencias, así que no puede quedar desactualizada ni duplicar
 * IMEI. "🔄 Sincronizar" vuelve a leer las incidencias y los equipos desde el servidor. Cada fila indica si el IMEI NUEVO ya está
 * registrado en el sistema (Inventario/Modelos, IMEI NO VIVO o solo Stock) o todavía falta registrarlo. */
(function () {
  'use strict';
  var N = function (v) { return String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim(); };
  var I = function (v) { return String(v == null ? '' : v).replace(/\D/g, ''); };
  var PAGE = 20;
  var lastStock = {};
  var COLS = [['imei_original', 'IMEI ORIGINAL'], ['imei_2', 'IMEI 2'], ['imei_nuevo', 'IMEI NUEVO'], ['marca', 'Marca'], ['modelo', 'Modelo'], ['n_linea', 'N° Línea'], ['responsable', 'Responsable'], ['dni', 'DNI'], ['cargo', 'Cargo'], ['tipo', 'Tipo'], ['supervisor', 'Supervisor'], ['zona', 'Zona'], ['cuenta', 'Cuenta'], ['departamento', 'Departamento'], ['ciudad', 'Ciudad'], ['canal', 'Canal'], ['tienda', 'Tienda'], ['tipo_uso', 'Tipo Uso'], ['fecha_incidente', 'F. Incidente'], ['valor', 'Valor S/'], ['estado_proceso', 'Estado Proceso'], ['en_sistema', 'En sistema']];
  var FILTERS = [['supervisor', 'SUPERVISOR'], ['zona', 'ZONA'], ['cuenta', 'CUENTA'], ['modelo', 'MODELO'], ['tipo', 'TIPO'], ['tipo_uso', 'TIPO USO'], ['estado_proceso', 'ESTADO PROCESO'], ['en_sistema', 'EN SISTEMA']];
  var WHERE_ICON = { 'Inventario': '✅ Inventario', 'IMEI NO VIVO': '📵 IMEI NO VIVO', 'Solo Stock': '📦 Solo Stock', 'Sin registrar': '❌ Sin registrar' };

  /* Menú: dentro de Herramientas, justo debajo de Buscador. */
  (function registerNavItem() {
    if (typeof LDU_NAV === 'undefined') return;
    var tools = LDU_NAV.find(function (g) { return g[0] === 'Herramientas'; });
    if (!tools || tools[1].some(function (it) { return it[0] === 'reposicion'; })) return;
    var at = tools[1].findIndex(function (it) { return it[0] === 'search'; });
    tools[1].splice(at >= 0 ? at + 1 : 0, 0, ['reposicion', '🔁', 'Reposición']);
  }());
  var baseNavigate = window.navigate;
  window.navigate = navigate = function (view) {
    if (view === 'reposicion') { state.view = view; setTitle('Reposición'); window.renderReposicion(); return; }
    return baseNavigate(view);
  };

  /* Filas: una por incidencia con modalidad REPOSICIÓN + dónde está registrado su IMEI nuevo. */
  function buildRows(snap, nv) {
    var known = {};
    function eat(list, where, rank) {
      (list || []).forEach(function (r) {
        var a = I(r.imei), b = I(r.imei_2);
        [[a, b], [b, a]].forEach(function (p) {
          if (!p[0]) return;
          var cur = known[p[0]];
          if (!cur || rank < cur.rank) known[p[0]] = { where: where, rank: rank, partner: p[1] && p[1] !== p[0] ? p[1] : '' };
          else if (cur && !cur.partner && p[1]) cur.partner = p[1];
        });
      });
    }
    eat(snap.devices, 'Inventario', 0); eat(nv, 'IMEI NO VIVO', 1); eat(snap.stock, 'Solo Stock', 2);
    var out = (snap.incidents || []).filter(function (r) { return N(r.modalidad) === 'REPOSICION'; }).map(function (r) {
      var nuevo = I(r.imei_nuevo), k = nuevo ? known[nuevo] : null, orig = known[I(r.imei_original)];
      return Object.assign({}, r, {
        modulo: 'Incidencias',
        responsable: r.nombre_completo || r.responsable || '',
        /* IMEI 2 del equipo ORIGINAL: el de la incidencia o, si no lo trae, el que el sistema conoce de ese equipo */
        imei_2: I(r.imei_2) || (orig ? orig.partner : ''),
        en_sistema: !nuevo ? '' : (k ? k.where : 'Sin registrar')
      });
    });
    out.sort(function (x, y) { return String(y.fecha_incidente || y.creado_en || '').localeCompare(String(x.fecha_incidente || x.creado_en || '')); });
    return out;
  }

  function cards(rows) {
    var by = function (fn) { return rows.filter(fn).length; };
    var valor = rows.reduce(function (a, r) { var n = Number(String(r.valor == null ? '' : r.valor).replace(/[^0-9.-]/g, '')); return a + (isFinite(n) ? n : 0); }, 0);
    function click(label, value, sel, val) { return '<article class="metric metric-clickable" data-rp-sel="' + sel + '" data-rp-val="' + safe(val) + '"><strong>' + value + '</strong><span>' + label + '</span></article>'; }
    return card('📊 TOTAL REPOSICIONES', rows.length)
      + card('✅ IMEI NUEVO REGISTRADO', by(function (r) { return r.en_sistema && r.en_sistema !== 'Sin registrar'; }))
      + click('❌ SIN REGISTRAR', by(function (r) { return r.en_sistema === 'Sin registrar'; }), '#rp-f-en_sistema', 'Sin registrar')
      + card('⚠️ SIN IMEI NUEVO', by(function (r) { return !r.en_sistema; }))
      + click('⏳ PENDIENTES', by(function (r) { return N(r.estado_proceso) === 'PENDIENTE'; }), '#rp-f-estado_proceso', 'PENDIENTE')
      + click('✔️ FINALIZADAS', by(function (r) { return N(r.estado_proceso) === 'FINALIZADO'; }), '#rp-f-estado_proceso', 'FINALIZADO')
      + click('🧾 DESCONTADAS', by(function (r) { return N(r.estado_proceso) === 'DESCONTADO'; }), '#rp-f-estado_proceso', 'DESCONTADO')
      + card('💰 VALOR TOTAL', money(valor));
  }

  async function load(force) {
    var snap = await window.getLduSnapshot(!!force), nv = [];
    try { var r = await api('listImeiNoVivo'); nv = (r && r.data) || []; } catch (e) {}
    lastStock = {};
    ((snap && snap.stock) || []).forEach(function (s) { var a = I(s.imei), b = I(s.imei_2); if (a) lastStock[a] = s; if (b) lastStock[b] = s; });
    return buildRows(snap || {}, nv);
  }

  /* Fila de Stock para el IMEI NUEVO de una reposición: hereda marca, modelo, cuenta y monto del equipo que repone (mismo modelo → mismo
   * monto de Stock), con la fecha de la incidencia y una observación que deja el rastro de qué IMEI repuso. */
  function stockPayload(x) {
    var st = lastStock[I(x.imei_original)] || {};
    return { imei: I(x.imei_nuevo), cuenta: x.cuenta || st.cuenta || '', marca: x.marca || st.marca || 'VIVO', modelo: x.modelo || st.modelo || '', monto: st.monto || '', fecha_ingreso: x.fecha_incidente || '', observaciones: 'REPOSICIÓN del IMEI ' + I(x.imei_original) };
  }
  async function registerInStock(list) {
    var rows = list.map(stockPayload), sinModelo = rows.filter(function (r) { return !r.modelo; });
    var msg = 'Se registrarán en Stock ' + rows.length + ' IMEI nuevo(s) de reposición, con la marca, modelo, cuenta y monto del equipo que reponen:\n\n' + rows.map(function (r) { return '• ' + r.imei + ' — ' + (r.modelo || 'SIN MODELO'); }).join('\n') + (sinModelo.length ? '\n\n⚠️ Los que no tienen modelo no se podrán registrar (el modelo decide en qué hoja de Stock van).' : '') + '\n\n¿Continuar?';
    if (!confirm(msg)) return false;
    var busy = window.lduBusy && window.lduBusy.start('Registrando en Stock…', 2, 0);
    try {
      var r = await api('registerReposicionStock', { rows: rows, userId: lduUserId() });
      if (!r || r.status !== 'ok') throw new Error((r && r.message) || 'No se pudo registrar.');
      alert(typeof r.data === 'string' ? r.data : (r.message || 'Listo.'));
      return true;
    } finally { if (window.lduBusy) window.lduBusy.end(busy); }
  }

  window.renderReposicion = async function (force) {
    loading('Cargando Reposición...');
    try {
      var rows = await load(force), page = { value: 1 }, currentOut = rows;
      var optionsHtml = FILTERS.map(function (f) {
        var seen = {}, list = [];
        rows.map(function (x) { return x[f[0]]; }).filter(Boolean).forEach(function (v) { var k = N(v); if (!seen[k]) { seen[k] = true; list.push(v); } });
        list.sort();
        return '<select id="rp-f-' + f[0] + '" class="select"><option value="">' + f[1] + '</option>' + list.map(function (v) { return '<option value="' + safe(v) + '">' + safe(String(v).toUpperCase()) + '</option>'; }).join('') + '</select>';
      }).join('');
      document.querySelector('#app').innerHTML = '<section class="section"><div class="section-head"><h2>🔁 Reposición</h2><div>'
        + '<button type="button" class="btn secondary" id="rp-reg" style="display:none"></button><button type="button" class="btn secondary" id="rp-sync">🔄 Sincronizar</button><button type="button" class="btn secondary" id="rp-export">📤 Exportar</button></div></div>'
        + '<div class="cards compact module-cards" id="rp-cards"></div>'
        + '<div class="toolbar module-filters"><input id="rp-q" class="input search-field" placeholder="🔍 Buscar IMEI nuevo, IMEI original, nombre, modelo...">' + optionsHtml + '</div>'
        + '<div class="table-wrap module-table"><table><thead><tr>' + COLS.map(function (f) { return '<th>' + f[1] + '</th>'; }).join('') + '<th>ACCIONES</th></tr></thead><tbody id="rp-body"></tbody></table><div id="rp-pager"></div></div></section>';
      document.querySelector('#rp-sync').onclick = function () { window.renderReposicion(true); };
      document.querySelector('#rp-export').onclick = function () { exportRows(currentOut, 'reposiciones', COLS); };
      var pend = rows.filter(function (x) { return x.en_sistema === 'Sin registrar'; }), regBtn = document.querySelector('#rp-reg');
      if (pend.length) { regBtn.style.display = ''; regBtn.textContent = '➕ Registrar en Stock los sin registrar (' + pend.length + ')'; }
      async function doRegister(list) { try { if (await registerInStock(list)) window.renderReposicion(true); } catch (e) { alert('No se pudo registrar en Stock: ' + (e.message || e)); } }
      regBtn.onclick = function () { doRegister(pend); };
      function draw() {
        var q = N(document.querySelector('#rp-q').value);
        var out = rows.filter(function (x) {
          return (!q || Object.values(x).some(function (v) { return N(v).indexOf(q) >= 0; }))
            && FILTERS.every(function (f) { var el = document.querySelector('#rp-f-' + f[0]); return !el.value || N(x[f[0]]) === N(el.value); });
        });
        currentOut = out;
        page.value = Math.min(page.value, Math.max(1, Math.ceil(out.length / PAGE)));
        document.querySelector('#rp-cards').innerHTML = cards(out);
        document.querySelectorAll('#rp-cards [data-rp-sel]').forEach(function (c) {
          c.onclick = function () {
            var el = document.querySelector(c.dataset.rpSel); if (!el) return;
            var val = c.dataset.rpVal; el.value = (el.value && N(el.value) === N(val)) ? '' : val;
            page.value = 1; draw();
          };
        });
        var pageRows = out.slice((page.value - 1) * PAGE, page.value * PAGE);
        document.querySelector('#rp-body').innerHTML = pageRows.map(function (x, i) {
          return '<tr>' + COLS.map(function (f) {
            var v = x[f[0]];
            if (f[0] === 'imei_nuevo') return '<td><strong>' + safe(v || '— SIN IMEI NUEVO —') + '</strong></td>';
            if (f[0] === 'tipo') return '<td>' + badgeTipo(v) + '</td>';
            if (f[0] === 'tipo_uso') return '<td>' + badgeTipoUso(v) + '</td>';
            if (f[0] === 'valor') return '<td>' + safe(money(v)) + '</td>';
            if (f[0] === 'en_sistema') return '<td' + (v === 'Sin registrar' ? ' title="Este IMEI nuevo no está en Inventario, IMEI NO VIVO ni Stock. Usa ➕ para registrarlo en Stock."' : '') + '>' + safe(WHERE_ICON[v] || '—') + '</td>';
            return '<td>' + safe(displayImportValue(v, f[0])) + '</td>';
          }).join('') + '<td class="row-actions">'
            + '<button type="button" data-rp="view" data-i="' + i + '">👁️</button>'
            + '<button type="button" data-rp="history" data-i="' + i + '">📜</button>'
            + '<button type="button" data-rp="edit" data-i="' + i + '">✎️</button>' + (x.en_sistema === 'Sin registrar' ? '<button type="button" data-rp="stock" data-i="' + i + '" title="Registrar este IMEI nuevo en Stock">➕</button>' : '') + '</td></tr>';
        }).join('') || '<tr><td colspan="' + (COLS.length + 1) + '" class="empty">SIN RESULTADOS</td></tr>';
        document.querySelectorAll('[data-rp]').forEach(function (b) {
          b.onclick = function () {
            var x = pageRows[Number(b.dataset.i)]; if (!x) return;
            if (b.dataset.rp === 'view') showDetail(x);
            if (b.dataset.rp === 'history') { state.historyImei = x.imei_nuevo || x.imei_original; navigate('history'); }
            if (b.dataset.rp === 'edit') openIncidentForm(x);
            if (b.dataset.rp === 'stock') doRegister([x]);
          };
        });
        if (window.lduRenderPager) window.lduRenderPager(document.querySelector('#rp-pager'), page.value, out.length, PAGE, function (p) { page.value = p; draw(); });
      }
      document.querySelector('#rp-q').oninput = function () { page.value = 1; draw(); };
      FILTERS.forEach(function (f) { document.querySelector('#rp-f-' + f[0]).onchange = function () { page.value = 1; draw(); }; });
      draw();
    } catch (e) { errorView('No se pudo cargar Reposición', e, 'renderReposicion'); }
  };
}());

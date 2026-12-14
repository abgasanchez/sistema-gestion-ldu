/* v108: correcciones pedidas sobre el módulo IMEI NO VIVO y el Dashboard.
 *   1) Las tarjetas GENERALES del Dashboard (la fila de arriba, antes de cualquier sección
 *      "Estados — …") ahora suman también los dispositivos de LDU_IMEI_No_Vivo (antes solo
 *      sumaban Inventario+Modelos A/B, así que "TOTAL DEVUELTOS" y el resto quedaban por
 *      debajo del total real) y muestran de nuevo "TOTAL IMEI NO VIVO" — pero solo ahí, no en
 *      cada sección "Estados — …" (que ya tienen su propio total, sería redundante).
 *   2) Esas mismas tarjetas generales ya NO filtran ni navegan al tocarlas (antes sí, por
 *      error) — esa función queda solo para las tarjetas de sección: Estados — Inventario
 *      LDU/Modelos A/Modelos B/IMEI NO VIVO e Incidencias, y ahora cada una lleva al módulo
 *      CORRECTO (antes, sin importar qué sección tocaras, siempre te mandaba a Inventario LDU).
 *   3) Buscador ahora también consulta LDU_IMEI_No_Vivo — antes no, así que un IMEI migrado a
 *      esa hoja aparecía en el buscador solo con su fila de Stock (si tenía una), con todos los
 *      campos de dispositivo (responsable, dni, supervisor, etc.) vacíos.
 * Depende de que ya estén cargados: state, api, totals/syncedTotals, overviewCards, card, safe,
 * money, badge, groupFor, navigate, lduIncidentCards (todos definidos en archivos anteriores).
 */
(function () {
  'use strict';

  /* v140: pedido del usuario — "eliminar desde cualquier módulo, con motivo OPCIONAL; si no se
   * ingresa, el sistema registra automáticamente el motivo según el módulo (ej. ELIMINACIÓN
   * DESDE BUSCADOR)". Ya era posible eliminar directamente desde Stock, Inventario/Modelos A/B,
   * IMEI NO VIVO, Incidencias y Buscador (sin pasar por el módulo Eliminar) — lo que faltaba era
   * unificar el motivo: antes era mandatorio en Incidencias (prompt que bloqueaba si estaba
   * vacío) e inexistente en el resto (quedaba fijo en un texto genérico). Este único helper
   * reemplaza todos esos confirm()/prompt() sueltos: pide el motivo UNA vez, nunca bloquea por
   * dejarlo vacío, y arma el default "ELIMINACIÓN DESDE <MÓDULO>" automáticamente. Devuelve
   * null solo si el usuario cancela el diálogo (equivalente a "Cancelar" en el confirm viejo). */
  window.lduDeleteReason_ = function (moduleLabel) {
    var input = prompt('¿Eliminar este registro?\n\nMotivo (opcional — si lo dejas vacío, se registra automáticamente):', '');
    if (input === null) return null;
    input = input.trim();
    return input || ('ELIMINACIÓN DESDE ' + String(moduleLabel || 'SISTEMA').toUpperCase());
  };

  /* v161: pedido del usuario — acciones PROPIAS del registro de Stock (antes ✎️/🗑️ en Stock
   * abrían "Editar Dispositivo" o borraban la ficha de Inventario del IMEI). Editar cambia solo
   * los campos del Stock (cuenta, marca, modelo, monto, fecha de ingreso, guía, observaciones);
   * eliminar quita solo la fila de Stock. Las usan el módulo Stock (active-fixes-v98.js) y el
   * Buscador (searchRowAction_, más abajo) para las filas de Stock. */
  window.lduOpenStockForm = function (row, onDone) {
    row = row || {};
    var isoDate = function (v) { var s = String(v == null ? '' : v); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : ''; };
    var drawer = document.createElement('div'); drawer.className = 'drawer';
    drawer.innerHTML = '<aside class="drawer-card device-form-card"><div class="section-head"><h2>📦 Editar Stock</h2><button class="btn secondary" id="lstk-x">✕</button></div>'
      + '<form class="device-form" id="lstk-form"><div class="form-grid">'
      + field('IMEI', 'imei', 'text', row.imei, 'readonly')
      + field('Cuenta', 'cuenta', 'text', row.cuenta)
      + field('Marca', 'marca', 'text', row.marca)
      + field('Modelo', 'modelo', 'text', row.modelo)
      + field('Monto S/', 'monto', 'number', row.monto, 'min="0" step="0.01"')
      + field('Fecha de ingreso', 'fecha_ingreso', 'date', isoDate(row.fecha_ingreso))
      + field('N° Guía', 'guia', 'text', row.guia)
      + '<label class="full-field"><span>Observaciones</span><textarea class="input" name="observaciones">' + safe(row.observaciones == null ? '' : row.observaciones) + '</textarea></label>'
      + '</div><div id="lstk-msg" class="muted"></div><div class="form-actions"><button type="button" class="btn secondary" id="lstk-cancel">Cancelar</button><button class="btn" type="submit">💾 Guardar</button></div></form></aside>';
    document.body.appendChild(drawer);
    var close = function () { drawer.remove(); };
    drawer.querySelector('#lstk-x').onclick = close; drawer.querySelector('#lstk-cancel').onclick = close;
    drawer.querySelector('#lstk-form').onsubmit = async function (e) {
      e.preventDefault();
      var data = Object.fromEntries(new FormData(e.target).entries()), msg = drawer.querySelector('#lstk-msg'), btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true; msg.textContent = '';
      try {
        var r = await api('updateStock', { stock: data, userId: lduUserId() });
        if (!r || r.status !== 'ok') { msg.textContent = (r && r.message) || 'No se pudo guardar.'; btn.disabled = false; return; }
        close(); if (onDone) onDone();
      } catch (err) { msg.textContent = (err && err.message) || 'No se pudo guardar.'; btn.disabled = false; }
    };
  };
  window.lduDeleteStock = function (imei, onDone) {
    var motivo = window.lduDeleteReason_ ? window.lduDeleteReason_('STOCK') : null;
    if (motivo === null) return;
    api('deleteStock', { imei: imei, justification: motivo, userId: lduUserId() })
      .then(function (r) { if (!r || r.status !== 'ok') return alert((r && r.message) || 'No se pudo eliminar.'); if (onDone) onDone(); })
      .catch(function (e) { alert((e && e.message) || 'No se pudo eliminar.'); });
  };

  /* v161: pedido del usuario — cuando el sistema esté guardando, importando, exportando, cargando
   * o actualizando algo, mostrar un reloj de arena girando con el texto de lo que hace
   * ("⏳ Guardando…"). Es un indicador GLOBAL (píldora fija arriba al centro, no tapa la pantalla
   * ni bloquea clics) que se engancha en api() — toda acción que habla con Apps Script lo
   * enciende sola, sin tocar cada pantalla — y en exportRows (exportación a Excel, que es
   * síncrona). Las lecturas (acciones list y get) esperan 400 ms antes de mostrarlo para no parpadear en
   * cargas instantáneas; guardar/eliminar/importar/enviar/procesar lo muestran de inmediato. Si
   * hay varias acciones a la vez gana la más "importante" (escribir > procesar > cargar). Al
   * terminar se oculta con 250 ms de gracia, así los lotes seguidos de una importación no hacen
   * parpadear la píldora. window.lduBusy.start/end queda disponible para cualquier otra pantalla. */
  (function () {
    var jobs = {}, seq = 0, el = null, hideTimer = null;
    function ensureEl() {
      if (el && document.body.contains(el)) return el;
      el = document.createElement('div'); el.id = 'ldu-busy'; el.className = 'ldu-busy'; el.hidden = true;
      el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
      el.innerHTML = '<span class="ldu-busy-icon">⏳</span><span class="ldu-busy-text"></span>';
      document.body.appendChild(el);
      return el;
    }
    /* v164: pedido del usuario — salían DOS indicadores a la vez (la píldora global y el "⏳ Cargando
     * Historial IMEI…" que dibuja loading() dentro de la pantalla) y debía quedar UNO solo, en el
     * centro. Ahora el texto de cualquier marcador ".loading" (loading() de app.js y los
     * "Buscando…"/"Cargando…" internos) se oculta por CSS (visibility, sigue ocupando su lugar) y
     * este mismo indicador central lo muestra: si hay un marcador .loading, el indicador está
     * visible con SU texto ("Cargando Historial IMEI…"), salvo que haya una acción de escritura/
     * proceso en curso (Guardando…, Importando…, etc.), que manda. Un solo elemento, siempre. */
    function placeholderText() {
      var ph = document.querySelector('.loading');
      if (!ph) return null;
      return String(ph.textContent || '').replace(/^[^A-Za-zÁÉÍÓÚÑáéíóúñ0-9]+/, '').trim() || 'Cargando…';
    }
    function update() {
      var best = null;
      Object.keys(jobs).forEach(function (id) { var j = jobs[id]; if (j.show && (!best || j.prio > best.prio)) best = j; });
      var ph = placeholderText();
      clearTimeout(hideTimer);
      if (best || ph) { var e = ensureEl(); e.querySelector('.ldu-busy-text').textContent = (best && (best.prio >= 2 || !ph)) ? best.label : ph; e.hidden = false; }
      else if (el) hideTimer = setTimeout(function () { if (el && !placeholderText() && !Object.keys(jobs).some(function (id) { return jobs[id].show; })) el.hidden = true; }, 250);
    }
    new MutationObserver(function (muts) { if (el && muts.every(function (m) { return el.contains(m.target); })) return; update(); }).observe(document.body, { childList: true, subtree: true });
    window.lduBusy = {
      start: function (label, prio, delayMs) {
        var id = ++seq, job = jobs[id] = { label: label, prio: prio || 1, show: !(delayMs > 0) };
        if (delayMs > 0) setTimeout(function () { if (jobs[id]) { jobs[id].show = true; update(); } }, delayMs);
        update(); return id;
      },
      end: function (id) { delete jobs[id]; update(); }
    };
    function busyInfo(action) {
      var a = String(action || '');
      if (/^(list|get|lookup|health)/i.test(a)) return { label: 'Cargando…', prio: 1, delay: 400 };
      if (/^(create|add|save|update|upload|insert)/i.test(a)) return { label: 'Guardando…', prio: 3, delay: 0 };
      if (/^(delete|clear)/i.test(a)) return { label: 'Eliminando…', prio: 3, delay: 0 };
      if (/^import/i.test(a)) return { label: 'Importando…', prio: 3, delay: 0 };
      if (/^send/i.test(a)) return { label: 'Enviando…', prio: 3, delay: 0 };
      if (/^login/i.test(a)) return { label: 'Verificando…', prio: 3, delay: 0 };
      if (/^logout/i.test(a)) return { label: 'Cerrando sesión…', prio: 2, delay: 0 };
      return { label: 'Procesando…', prio: 2, delay: 0 };
    }
    var prevApi = window.api;
    if (typeof prevApi === 'function') {
      window.api = api = async function (action, payload) {
        var info = busyInfo(action), id = window.lduBusy.start(info.label, info.prio, info.delay);
        try { return await prevApi(action, payload); } finally { window.lduBusy.end(id); }
      };
    }
    /* v170: pedido del usuario — revisar que TODA exportación lleve las columnas que corresponden.
     * Varias pantallas llaman exportRows(filas, nombre) SIN lista de columnas (Incidencias,
     * Estados del Dashboard, Modelos A/B, Stock antiguo…): en ese caso app.js vuelca TODAS las
     * propiedades del objeto, incluidas columnas internas (id_dispositivo, hoja_origen, creado_por…)
     * y, según el origen, sin Observaciones. Aquí se reconoce el tipo de fila (incidencia / stock /
     * dispositivo) y se aplica la lista de columnas del módulo, siempre con OBSERVACIONES. */
    var INC_EXPORT_FIELDS = [['imei_original', 'IMEI ORIGINAL'], ['imei_2', 'IMEI 2'], ['tipo', 'TIPO'], ['imei_nuevo', 'IMEI NUEVO'], ['nombre', 'NOMBRE COMPLETO'], ['dni', 'DNI'], ['cargo', 'CARGO'], ['zona', 'ZONA'], ['supervisor', 'SUPERVISOR'], ['modelo', 'MODELO'], ['fecha_incidente', 'FECHA DEL INCIDENTE'], ['tipo_uso', 'TIPO USO'], ['valor', 'VALOR S/'], ['doc_autorizacion', 'DOC. AUTORIZACIÓN'], ['modalidad', 'MODALIDAD'], ['estado_proceso', 'ESTADO PROCESO'], ['documentos_adjuntos', 'DOCUMENTOS ADJUNTOS'], ['observaciones', 'OBSERVACIONES']];
    function inferExport(rows, fields) {
      if (fields && fields.length) return { rows: rows, fields: fields };
      var first = (rows || [])[0];
      if (!first || typeof first !== 'object') return { rows: rows, fields: fields };
      if (first.id_incidencia !== undefined || first.imei_original !== undefined || first.fecha_incidente !== undefined) {
        return { rows: rows.map(function (r) { return Object.assign({}, r, { imei_original: r.imei_original || r.imei || '', nombre: r.nombre || r.nombre_completo || r.responsable || '', valor: r.valor !== undefined && r.valor !== '' ? r.valor : (r.monto || '') }); }), fields: INC_EXPORT_FIELDS };
      }
      if (first.fecha_ingreso !== undefined || first.en_inventario !== undefined || first.estado_inventario !== undefined || first.id_stock !== undefined) {
        return { rows: rows.map(function (r) { return Object.assign({}, r, { inventario: r.inventario || r.en_inventario || '', estado: r.estado_inventario || r.estado || '' }); }), fields: typeof LDU_STOCK_EXPORT_FIELDS !== 'undefined' ? LDU_STOCK_EXPORT_FIELDS : fields };
      }
      if (first.imei !== undefined && first.accion === undefined && (first.responsable !== undefined || first.modelo !== undefined || first.marca !== undefined)) {
        return { rows: rows, fields: typeof LDU_DEVICE_EXPORT_FIELDS !== 'undefined' ? LDU_DEVICE_EXPORT_FIELDS : fields };
      }
      return { rows: rows, fields: fields };
    }
    var prevExportRows = window.exportRows;
    if (typeof prevExportRows === 'function') {
      window.exportRows = exportRows = function () {
        var self = this, args = Array.prototype.slice.call(arguments), id = window.lduBusy.start('Exportando…', 3, 0);
        try { var inf = inferExport(args[0], args[2]); args[0] = inf.rows; args[2] = inf.fields; } catch (inferError) {}
        setTimeout(function () { try { prevExportRows.apply(self, args); } finally { window.lduBusy.end(id); } }, 80);
      };
    }
  }());

  /* v163: pedido del usuario — la columna OBSERVACIONES no debe ser tan ancha en NINGUNA tabla del
   * sistema. En Stock ya existía un ajuste propio (.v98-obs-col, components.css), pero Inventario,
   * Modelos A/B, IMEI NO VIVO, Buscador, Historial, Incidencias, etc. arman sus tablas cada una
   * por su cuenta, sin una clase común, así que una observación larga ensanchaba toda la tabla.
   * En vez de tocar cada generador de tabla (hay más de diez), este marcador busca en #app toda
   * tabla cuyo encabezado sea "OBSERVACIONES" y le pone la clase .ldu-obs-col a esa columna
   * (ancho acotado + "…" al desbordar); el texto completo queda en el tooltip (title) de la
   * celda. Se re-ejecuta (agrupado en ~40 ms) cada vez que #app cambia — navegar, filtrar,
   * paginar o buscar vuelven a dibujar las filas. Solo cambia clases/atributos, que el propio
   * observador no vigila, así que no se dispara a sí mismo. */
  (function () {
    var scheduled = false;
    function markObservationColumns() {
      scheduled = false;
      document.querySelectorAll('#app table').forEach(function (table) {
        var head = table.tHead && table.tHead.rows[0];
        if (!head) return;
        var idx = -1;
        Array.prototype.forEach.call(head.cells, function (th, i) {
          var key = String(th.textContent || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
          if (key === 'OBSERVACIONES' || key === 'OBSERVACION') idx = i;
        });
        if (idx < 0) return;
        head.cells[idx].classList.add('ldu-obs-col');
        Array.prototype.forEach.call(table.tBodies, function (body) {
          Array.prototype.forEach.call(body.rows, function (tr) {
            if (tr.cells.length !== head.cells.length) return;
            var td = tr.cells[idx], text = td.textContent.trim();
            td.classList.add('ldu-obs-col');
            if (text && text !== '—' && !td.title) td.title = text;
          });
        });
      });
    }
    var appHost = document.querySelector('#app');
    if (appHost) new MutationObserver(function () { if (!scheduled) { scheduled = true; setTimeout(markObservationColumns, 40); } }).observe(appHost, { childList: true, subtree: true });
  }());

  /* v164: pedido del usuario — DETALLE con mejor visualización y estandarizado. Antes cada pantalla
   * mostraba una lista plana "clave cruda / valor" con TODAS las propiedades del registro
   * (incluidos campos internos como __searchBlob, acciones, id_dispositivo, hoja_origen…) y con el
   * nombre técnico de la columna como encabezado (TIPO_USO, FECHA_ASIGNACION, N_LINEA…). Ahora hay UN
   * solo diseño para todos los detalles (el cajón de DETALLE de Inventario/Modelos/IMEI NO VIVO/
   * Stock/Incidencias/Buscador/Notificaciones y el "Panel del Equipo" de Stock): un encabezado con
   * IMEI/modelo/estado y secciones (Identificación, Responsable, Ubicación, Asignación, Stock,
   * Incidencia, Observaciones, Registro), cada una una tabla de dos columnas con el nombre de campo
   * IGUAL al de las tablas del sistema ("N° Línea", "F. Asignación", "Monto S/"…). Solo se muestran
   * las secciones que el registro realmente tiene; los valores usan las mismas reglas del sistema
   * (mayúsculas, fechas de Perú, montos "S/", badges de Estado/Tipo/Tipo Uso, enlaces a documentos).
   * Los campos internos nunca se muestran; un campo desconocido va a "Otros datos". */
  (function () {
    var LABELS = { imei: 'IMEI', imei_2: 'IMEI 2', imei_original: 'IMEI Original', imei_nuevo: 'IMEI Nuevo', marca: 'Marca', modelo: 'Modelo', n_linea: 'N° Línea', estado: 'Estado', responsable: 'Responsable', dni: 'DNI', cargo: 'Cargo', tipo: 'Tipo', supervisor: 'Supervisor', zona: 'Zona', departamento: 'Departamento', ciudad: 'Ciudad', cuenta: 'Cuenta', canal: 'Canal', tienda: 'Tienda', tipo_uso: 'Tipo Uso', fecha_asignacion: 'F. Asignación', monto: 'Monto S/', fecha_ingreso: 'Fecha de Ingreso', guia: 'Guía', en_inventario: 'En Inventario', estado_inventario: 'Estado Inventario', fecha_incidente: 'Fecha del Incidente', valor: 'Valor S/', modalidad: 'Modalidad', doc_autorizacion: 'Doc. Autorización', estado_proceso: 'Estado del Proceso', documentos_adjuntos: 'Documentos Adjuntos', observaciones: 'Observaciones', modulo: 'Módulo', hoja_origen: 'Hoja de Origen', id_dispositivo: 'ID Dispositivo', id_incidencia: 'ID Incidencia', id_stock: 'ID Stock', creado_en: 'Creado En', creado_por: 'Creado Por', actualizado_en: 'Actualizado En', actualizado_por: 'Actualizado Por' };
    /* v165: el contenido depende del módulo donde se abre (device = Inventario/Modelos A y B/IMEI NO VIVO,
     * stock, incident); el tercer elemento indica en qué contextos aparece cada sección. */
    var SECTIONS = [
      ['🪪 Identificación del equipo', ['imei', 'imei_2', 'marca', 'modelo', 'n_linea', 'estado'], 'device'],
      ['📦 Equipo en Stock', ['imei', 'imei_2', 'marca', 'modelo', 'cuenta', 'estado'], 'stock'],
      ['📥 Ingreso a Stock', ['fecha_ingreso', 'guia', 'monto'], 'stock'],
      ['🏬 Inventario', ['en_inventario', 'estado_inventario'], 'stock'],
      ['⚠️ Datos de la incidencia', ['imei_original', 'imei_2', 'imei_nuevo', 'marca', 'modelo', 'fecha_incidente', 'valor', 'modalidad', 'estado_proceso'], 'incident'],
      ['📎 Autorización y documentos', ['doc_autorizacion', 'documentos_adjuntos'], 'incident'],
      ['👤 Responsable', ['responsable', 'dni', 'cargo', 'tipo', 'supervisor'], 'device,stock,incident'],
      ['📍 Ubicación', ['zona', 'departamento', 'ciudad', 'cuenta', 'canal', 'tienda'], 'device,incident'],
      ['📋 Asignación', ['tipo_uso', 'fecha_asignacion', 'monto'], 'device'],
      ['📝 Observaciones', ['observaciones'], 'device,stock,incident'],
      ['🗂️ Registro', ['modulo', 'hoja_origen', 'id_dispositivo', 'id_incidencia', 'id_stock', 'creado_en', 'creado_por', 'actualizado_en', 'actualizado_por'], 'device,stock,incident']
    ];
    function detailContext(row) {
      var m = String(row.modulo || '').toUpperCase(), v = (window.state && state.view) || '';
      if (m.indexOf('INCIDEN') === 0) return 'incident';
      if (m.indexOf('STOCK') === 0) return 'stock';
      if (m) return 'device';
      if (v === 'incidents' || row.id_incidencia || row.fecha_incidente) return 'incident';
      if (v === 'stock' || row.id_stock || row.fecha_ingreso) return 'stock';
      return 'device';
    }
    var ALIAS = { responsable: ['nombre_completo', 'nombre'], documentos_adjuntos: ['doc_adjunto', 'documentos'], estado: ['estado_inventario'] };
    var IGNORE = { acciones: 1, nombre_completo: 1, nombre: 1, doc_adjunto: 1, documentos: 1, json_antes: 1, json_despues: 1, json_instantanea: 1, source_sheet: 1, incident_id: 1, region: 1 };
    var blank = function (v) { return v === undefined || v === null || String(v).trim() === ''; };
    function pretty(key) { return String(key).replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }); }
    function docLinks(value) {
      var urls = String(value || '').split(/[,\n]+/).map(function (u) { return u.trim(); }).filter(Boolean).map(function (u) { return /^https?:\/\//i.test(u) ? u : (/^(drive|docs)\.google\.com\//i.test(u) || /^www\./i.test(u) ? 'https://' + u : ''); }).filter(Boolean);
      if (!urls.length) return '—';
      return urls.map(function (u, i) { return '<a class="doc-link" href="' + safe(u) + '" target="_blank" rel="noopener">📄 ' + (urls.length > 1 ? 'DOC. ' + (i + 1) : 'VER DOCUMENTO') + '</a>'; }).join(' ');
    }
    window.lduDetailHtml = function (row) {
      row = row || {};
      var value = function (k) {
        var v = row[k];
        if (blank(v) && ALIAS[k]) for (var i = 0; i < ALIAS[k].length; i++) if (!blank(row[ALIAS[k][i]])) { v = row[ALIAS[k][i]]; break; }
        return v;
      };
      var has = function (k) { return row[k] !== undefined || (ALIAS[k] || []).some(function (a) { return row[a] !== undefined; }); };
      var cell = function (k) {
        var v = value(k);
        if (blank(v)) return '—';
        if (k === 'documentos_adjuntos') return docLinks(v);
        if (k === 'estado' || k === 'estado_proceso' || k === 'estado_inventario' || k === 'en_inventario') return badge(v);
        if (k === 'tipo') return typeof badgeTipo === 'function' ? badgeTipo(v) : safe(displayImportValue(v, k));
        if (k === 'tipo_uso') return typeof badgeTipoUso === 'function' ? badgeTipoUso(v) : safe(displayImportValue(v, k));
        if (k === 'monto' || k === 'valor') return safe(money(v));
        return safe(displayImportValue(v, k));
      };
      var used = {}, ctx = detailContext(row);
      var sections = SECTIONS.map(function (sec) {
        sec[1].forEach(function (k) { used[k] = 1; (ALIAS[k] || []).forEach(function (a) { used[a] = 1; }); });
        if (sec[2].split(',').indexOf(ctx) < 0) return '';
        var keys = sec[1].filter(function (k) { return has(k) && !blank(value(k)); });
        if (!keys.length) return '';
        return '<section class="detail-section"><h3>' + sec[0] + '</h3><table class="detail-table"><tbody>' + keys.map(function (k) { return '<tr><th>' + safe(LABELS[k] || pretty(k)) + '</th><td>' + cell(k) + '</td></tr>'; }).join('') + '</tbody></table></section>';
      }).join('');
      var others = Object.keys(row).filter(function (k) { return !used[k] && !IGNORE[k] && k.indexOf('__') !== 0 && !blank(row[k]) && typeof row[k] !== 'object'; });
      if (others.length) sections += '<section class="detail-section"><h3>🧾 Otros datos</h3><table class="detail-table"><tbody>' + others.map(function (k) { return '<tr><th>' + safe(LABELS[k] || pretty(k)) + '</th><td>' + safe(displayImportValue(row[k], k)) + '</td></tr>'; }).join('') + '</tbody></table></section>';
      if (!sections) return '<div class="empty">Sin datos.</div>';
      var id = (ctx === 'incident' ? (value('imei_nuevo') || value('imei_original')) : '') || value('imei') || value('imei_original') || '', sub = [value('marca'), value('modelo')].filter(function (x) { return !blank(x); }).map(function (x) { return String(displayImportValue(x, 'modelo')); }).join(' · '), st = value('estado') || value('estado_proceso');
      return '<div class="detail-hero"><div><small>' + (ctx === 'incident' ? 'INCIDENCIA · IMEI' : ctx === 'stock' ? 'STOCK · IMEI' : 'EQUIPO · IMEI') + '</small><strong>' + safe(id || '—') + '</strong>' + (sub ? '<small>' + safe(sub) + '</small>' : '') + '</div>' + (st ? '<div class="detail-hero-state">' + badge(st) + '</div>' : '') + '</div>' + sections;
    };
    window.showDetail = showDetail = function (row) {
      var drawer = document.createElement('div'); drawer.className = 'drawer';
      drawer.innerHTML = '<aside class="drawer-card detail-card"><div class="section-head"><h2>📋 DETALLE</h2><button class="btn secondary" id="ldu-detail-x">✕</button></div>' + window.lduDetailHtml(row) + '</aside>';
      document.body.appendChild(drawer);
      drawer.querySelector('#ldu-detail-x').onclick = function () { drawer.remove(); };
    };
  }());

  var N = function (v) { return String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim(); };

  /* ---------------------------------------------------------------------
   * 0) Mayúsculas por defecto en toda la información mostrada, excepto la
   *    columna TIENDA (pedido explícito del usuario). Es un cambio de
   *    VISUALIZACIÓN — no reescribe los datos guardados en el Sheet, así
   *    que aplica igual a datos nuevos y a los ya existentes sin tener
   *    que migrar nada, y no arriesga romper comparaciones/filtros que
   *    dependan del valor real guardado (esos siguen comparando con
   *    normalización propia, N()/toUpperCase(), no con este valor
   *    ya-mayusculizado de pantalla).
   * ------------------------------------------------------------------- */
  /* v119: pedido del usuario — nunca debe verse un timestamp en formato ISO ("...T...Z") en
   * ningún módulo. displayImportValue (app.js) ya sabía convertir un serial de Excel o un
   * objeto Date real a DD/MM/YYYY, pero un valor que YA llegó como texto ISO desde la API
   * (cualquier fecha guardada como objeto Date en el Sheet se serializa así al viajar por
   * JSON) no coincidía con ninguno de esos dos casos y se mostraba tal cual, crudo.
   * lduFormatDate119_ convierte ese texto (o un objeto Date) a la hora de Perú de verdad
   * (America/Lima, no la del navegador de quien mira la pantalla), nunca el formato ISO con
   * T/Z.
   * v123: pedido del usuario — fecha_asignacion (y similares) deben verse EXACTAMENTE igual
   * que creado_en, con fecha Y hora real, no solo la fecha — antes esta función recortaba la
   * hora para esos campos (v119), lo que ahora el usuario pidió explícitamente revertir para
   * que no haya discrepancia de formato entre columnas (mismo criterio ya aplicado en
   * formatLduDates_, backend/repository.gs). Se quita el recorte: todo campo de fecha
   * reconocido muestra fecha y hora por igual. */
  var LDU_ISO_RE_119_ = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
  function lduPeruParts119_(d) {
    var fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    var parts = {};
    fmt.formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
    return parts;
  }
  function lduFormatDate119_(value, key) {
    var d = value instanceof Date ? value : (typeof value === 'string' && LDU_ISO_RE_119_.test(value) ? new Date(value) : null);
    if (!d || isNaN(d.getTime())) return null;
    var p = lduPeruParts119_(d);
    return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute;
  }
  /* v127: BUG DE RAÍZ — el paso anterior solo intentaba reformatear la fecha si el NOMBRE del
   * campo contenía "fecha"/"date"/"creado_en"/"actualizado_en"/"timestamp". Cualquier columna
   * de fecha con otro nombre (eliminado_en, fecha_hora con guión bajo distinto, un alias de
   * import, un campo de un snapshot de Historial, etc.) no pasaba ese filtro y se mostraba tal
   * cual — de ahí que siguiera apareciendo el ISO crudo pese a la corrección anterior. En vez
   * de mantener una lista de nombres de campo (frágil, siempre va a faltar uno), ahora se
   * intenta reformatear CUALQUIER valor, sin mirar el nombre de la columna — lduFormatDate119_
   * ya decide por la FORMA del valor (¿es un objeto Date, o un texto ISO "...T...Z"?), no por
   * su nombre, así que esto es seguro: un valor que no es fecha simplemente no matchea y sigue
   * su camino normal (uppercase, etc.) sin ningún costo extra relevante (una sola prueba de
   * regex por valor). */
  /* v134: BUG — un enlace de Google Drive (documentos_adjuntos/doc_adjunto) es sensible a
   * mayúsculas/minúsculas; mostrarlo en mayúsculas en pantalla no corrompe el dato guardado,
   * pero SÍ rompería el enlace para cualquier vista que arme el <a href> a partir de este
   * valor ya mayusculizado (mismo tipo de bug que ya se corrigió del lado del backend,
   * validators.gs/repository.gs, que sí llegó a corromper el dato real). Se excluye junto con
   * 'tienda'. */
  var LDU_UPPERCASE_SKIP_KEYS_108_ = { tienda: 1, documentos_adjuntos: 1, doc_adjunto: 1 };
  /* v141: pedido del usuario — IMEI/DNI/N° Línea en notación científica en el Excel exportado.
   * El backend ya fuerza texto al ESCRIBIR (ver _lduIdText_, utils.gs) y hay un botón de
   * Mantenimiento para reparar lo ya corrompido en la hoja — pero mientras una fila vieja no se
   * repare (o si alguna vía nueva se escapa), el valor puede llegar aquí como NÚMERO de JS, y
   * tanto la pantalla como el exportador (que usa displayImportValue para cada celda, ver
   * ldu-v106-mejoras.js/app.js) lo mostrarían/exportarían tal cual — Excel/Sheets renderiza
   * números grandes como notación científica. Se normaliza aquí, en el único punto por el que
   * pasan TODOS los valores mostrados y exportados, así que corrige ambos casos a la vez sin
   * depender de que ya se haya corrido la reparación del lado del Spreadsheet. */
  var LDU_ID_LIKE_KEYS_108_ = { imei: 1, imei_2: 1, imei_original: 1, imei_nuevo: 1, dni: 1, n_linea: 1 };
  var lduIdLikeToText108_ = function (v) {
    if (typeof v === 'number' && isFinite(v)) return String(Math.round(v));
    var s = String(v == null ? '' : v).trim();
    if (/^-?\d+(\.\d+)?[eE][+-]?\d+$/.test(s)) { var n = Number(s); if (isFinite(n)) return String(Math.round(n)); }
    return v;
  };
  var baseDisplayImportValue108_ = window.displayImportValue;
  if (typeof baseDisplayImportValue108_ === 'function') {
    window.displayImportValue = displayImportValue = function (value, key) {
      if (LDU_ID_LIKE_KEYS_108_[String(key || '').toLowerCase()]) return lduIdLikeToText108_(value);
      var formatted = lduFormatDate119_(value, key);
      if (formatted != null) return formatted;
      var v = baseDisplayImportValue108_(value, key);
      if (typeof v === 'string' && !LDU_UPPERCASE_SKIP_KEYS_108_[String(key || '').toLowerCase()]) return v.toUpperCase();
      return v;
    };
  }

  /* ---------------------------------------------------------------------
   * 1) renderDashboard: precarga state.imeiNoVivo ANTES de que se calculen
   *    los totales generales, para que salgan sincronizados desde el primer
   *    render (no solo después de que la sección de abajo termine de cargar).
   * ------------------------------------------------------------------- */
  /* v110: antes se esperaba 'listImeiNoVivo' ANTES de llamar a la función base — eso suma
   * un viaje de red completo, en serie, a cada carga del Dashboard (uno de los motivos de la
   * lentitud reportada). Ahora se dispara en paralelo con lo que la función base ya pide
   * (listDevices/listStock/listIncidents vía loadSync24): las promesas corren al mismo tiempo,
   * así que el costo real es el de la más lenta de todas, no la suma de todas. */
  /* v185: pedido del usuario — al iniciar sesión el Dashboard salía con cifras incompletas (p. ej. TOTAL IMEI
   * NO VIVO en 0 y Activos/Almacén/Perdidos más bajos) hasta pulsar Actualizar. Desde la copia local (v183) el
   * snapshot llega al instante, ANTES que la lista de IMEI NO VIVO, y la tarjeta general suma ambos: el primer
   * dibujo salía sin NO VIVO y nadie lo redibujaba. Ahora se espera la lista de IMEI NO VIVO (que se pide en
   * paralelo con el snapshot) ANTES de dibujar el Dashboard. */
  /* v194: medición real — IMEI NO VIVO tarda ~1,6 s en llegar y el Dashboard lo esperaba SIEMPRE antes de dibujar. Ahora, si ya
   * hay una copia (de esta sesión o guardada en el navegador desde la vez anterior), el Dashboard se dibuja AL INSTANTE con
   * ella y la lista se actualiza en segundo plano; solo si cambió se vuelve a dibujar. Sin copia (primer uso) se espera,
   * como antes, para no mostrar IMEI NO VIVO en 0. */
  var baseRenderDashboard108_ = window.renderDashboard;
  if (typeof baseRenderDashboard108_ === 'function') {
    window.renderDashboard = renderDashboard = async function () {
      var args = arguments, self = this;
      if (typeof loading === 'function') loading('Cargando Dashboard...');
      if (typeof window.getLduSnapshot === 'function') window.getLduSnapshot(false).catch(function () {});
      var fresh = api('listImeiNoVivo').then(function (r) {
        var d = (r && r.data) || [], changed = JSON.stringify(d) !== JSON.stringify(state.imeiNoVivo || null);
        state.imeiNoVivo = d; if (window.lduKvPut) window.lduKvPut('novivo', d);
        return changed;
      }).catch(function () { return false; });
      if (!state.imeiNoVivo && window.lduKvGet) { try { var cached = await window.lduKvGet('novivo'); if (cached) state.imeiNoVivo = cached; } catch (e) {} }
      if (!state.imeiNoVivo) await fresh;
      else fresh.then(function (changed) { if (changed) document.dispatchEvent(new Event('ldu:data-changed')); });
      return baseRenderDashboard108_.apply(self, args);
    };
  }

  /* ---------------------------------------------------------------------
   * 2) totals(): sin argumentos = llamada GENERAL (fila de arriba del
   *    Dashboard) — se le suma IMEI NO VIVO y se marca t.__general para que
   *    overviewCards() sepa que debe mostrar tarjetas planas (sin clic) más
   *    la de IMEI NO VIVO. Con (rows, group) = llamada por sección/módulo —
   *    se marca t.__target con el módulo real (antes esa información se
   *    perdía y el clic siempre mandaba a Inventario LDU).
   * ------------------------------------------------------------------- */
  var G108_ = function (m) { return typeof groupFor === 'function' ? groupFor(m) : 'INVENTARIO'; };
  var baseTotals108_ = window.totals;
  if (typeof baseTotals108_ === 'function') {
    window.totals = totals = function (rows, group) {
      if (rows === undefined && group === undefined) {
        /* v111: pedido explícito del usuario — la tarjeta general debe ser la SUMA LITERAL de
         * las 4 secciones "Estados — …" (Inventario LDU + Modelos A + Modelos B + IMEI NO
         * VIVO), campo por campo. La ÚNICA excepción es TOTAL STOCK / TOTAL FALTANTE / TOTAL
         * IMEI NO INVENTARIO: esas tres van atadas 1:1 al Resumen de Stock por Modelo (que es
         * el dueño real de esas cifras) y NUNCA deben variar según cómo se sumen las
         * secciones — se calculan aparte, sin tocarlas. */
        var devices = state.devices || [];
        var tInv = baseTotals108_(devices.filter(function (d) { return G108_(d.modelo) === 'INVENTARIO'; }), 'INVENTARIO');
        var tA = baseTotals108_(devices.filter(function (d) { return G108_(d.modelo) === 'A'; }), 'A');
        var tB = baseTotals108_(devices.filter(function (d) { return G108_(d.modelo) === 'B'; }), 'B');
        var noVivo = state.imeiNoVivo || [];
        var byStateNoVivo = function (s) { return noVivo.filter(function (r) { return N(r.estado) === N(s); }).length; };
        var moneyOf = function (r) { var n = Number(String(r.monto != null && r.monto !== '' ? r.monto : r.valor || 0).replace(/[^0-9.-]/g, '')); return isFinite(n) ? n : 0; };
        var tNoVivo = {
          act: byStateNoVivo('Activo'), alm: byStateNoVivo('Almacén'), dan: byStateNoVivo('Dañado'),
          rep: byStateNoVivo('En Reparación'), per: byStateNoVivo('Perdido'), baja: byStateNoVivo('Baja'),
          pdev: byStateNoVivo('Pendiente Devolución'), dev: byStateNoVivo('Devuelto'),
          valor: noVivo.reduce(function (a, r) { return a + moneyOf(r); }, 0)
        };
        var sum = function (key) { return (tInv[key] || 0) + (tA[key] || 0) + (tB[key] || 0) + (tNoVivo[key] || 0); };
        var tStock = baseTotals108_(); // TOTAL STOCK/TOTAL FALTANTE/TOTAL IMEI NO INVENTARIO: solo Stock decide esto
        return {
          stock: tStock.stock, falt: tStock.falt, noInv: tStock.noInv,
          act: sum('act'), alm: sum('alm'), dan: sum('dan'), rep: sum('rep'), per: sum('per'),
          baja: sum('baja'), pdev: sum('pdev'), dev: sum('dev'), valor: sum('valor'),
          __general: true, noVivoCount: noVivo.length
        };
      }
      var t2 = baseTotals108_(rows, group);
      t2.__target = group === 'A' ? 'modelA' : group === 'B' ? 'modelB' : 'inventory';
      return t2;
    };
  }

  /* ---------------------------------------------------------------------
   * 3) overviewCards(): reemplazo completo — antes clickableCard() (dentro
   *    de final-corrections-v90.js) llamaba siempre a goToStateFilter(), que
   *    a su vez hacía navigate('inventory') sin importar el grupo. Ahora la
   *    tarjeta general (t.__general) sale plana y sin clic; las de sección
   *    (t.__target) navegan al módulo correcto y aplican el filtro ahí.
   * ------------------------------------------------------------------- */
  window.overviewCards = overviewCards = function (t) {
    t = t || {};
    if (t.__general) {
      return '<div class="cards dashboard-overview">'
        + card('📦 TOTAL STOCK', t.stock) + card('✅ TOTAL ACTIVOS', t.act) + card('🏬 TOTAL EN ALMACÉN', t.alm)
        + card('🛠️ TOTAL DAÑADOS', t.dan) + card('🔧 TOTAL EN REPARACIÓN', t.rep) + card('🔎 TOTAL PERDIDOS', t.per)
        + card('⛔ TOTAL EN BAJA', t.baja) + card('📦 PENDIENTE DE DEVOLUCIÓN', t.pdev) + card('↩️ TOTAL DEVUELTOS', t.dev)
        + card('⚠️ TOTAL FALTANTE', t.falt) + card('🚫 TOTAL IMEI NO INVENTARIO', t.noInv)
        + card('📵 TOTAL IMEI NO VIVO', t.noVivoCount || 0)
        + card('💰 VALOR TOTAL', window.money(t.valor)) + '</div>';
    }
    var target = t.__target || 'inventory';
    function cc(label, value, stateName) {
      return '<article class="metric metric-clickable" data-ldu-goto="' + target + '" data-ldu-value="' + safe(stateName) + '"><strong>' + safe(String(value)) + '</strong><span>' + safe(label) + '</span></article>';
    }
    return '<div class="cards dashboard-overview">'
      + card('📦 TOTAL STOCK', t.stock) + card('✅ TOTAL ACTIVOS', t.act) + card('🏬 TOTAL EN ALMACÉN', t.alm)
      + cc('🛠️ TOTAL DAÑADOS', t.dan, 'Dañado') + cc('🔧 TOTAL EN REPARACIÓN', t.rep, 'En Reparación')
      + cc('🔎 TOTAL PERDIDOS', t.per, 'Perdido') + cc('⛔ TOTAL EN BAJA', t.baja, 'Baja')
      + cc('📦 PENDIENTE DE DEVOLUCIÓN', t.pdev, 'Pendiente Devolución') + cc('↩️ TOTAL DEVUELTOS', t.dev, 'Devuelto')
      + card('⚠️ TOTAL FALTANTE', t.falt) + card('🚫 TOTAL IMEI NO INVENTARIO', t.noInv)
      + card('💰 VALOR TOTAL', window.money(t.valor)) + '</div>';
  };

  /* v116: BUG — antes el sondeo se detenía en el PRIMER select que encontraba y dejaba de
   * insistir. navigate() es asíncrono (renderDevices/renderStock/etc. son funciones async) y
   * no se puede "esperar" desde afuera — así que la primera vuelta del sondeo, a los 100ms,
   * casi siempre encontraba el select VIEJO (de la pantalla anterior, todavía no reemplazado)
   * o un select recién creado pero SIN sus <option> poblados aún, le aplicaba el filtro
   * correctamente sin ningún error… y unos milisegundos después el propio render terminaba de
   * reemplazar TODO #app, borrando el filtro que se acababa de aplicar. Por eso "entra al
   * módulo pero no filtra". Ahora insiste durante toda la ventana de sondeo (no se detiene en
   * el primer acierto), así que aunque una vuelta temprana caiga en un elemento que luego se
   * reemplaza, una vuelta posterior (ya con el render definitivo en el DOM) vuelve a aplicarlo
   * y esa es la que queda. */
  /* v124: BUG — el valor real guardado en las hojas (sobre todo el de una importación masiva,
   * que nunca pasa por normalizeState_ del lado del servidor) puede venir en cualquier
   * mayúscula/minúscula ("ACTIVO", "Activo", "activo"), mientras que data-ldu-value aquí usa
   * siempre el Título canónico ("Activo", "Dañado"...). La comparación `o.value === value` era
   * EXACTA y sensible a mayúsculas, así que en producción casi nunca encontraba coincidencia
   * — el filtro "entraba al módulo pero no filtraba" para cualquier dato que no viniera ya en
   * ese Título exacto. Se compara normalizado (N(), ya usado por el delegado de Incidencias
   * más abajo, mismo criterio). */
  /* v125: la ventana de sondeo (20 intentos × 150ms = 3s) podía ser más corta que lo que tarda
   * un módulo en cargar (listDevices/listStock recién invalidados por "Sincronizar Todo el
   * Sistema", o simplemente una hoja grande) — si el <select> real aparece después de esos 3s,
   * el sondeo ya se había detenido y el filtro se perdía en silencio. Se sube a 60 intentos
   * (9s), tiempo suficiente incluso para una carga en frío. */
  function lduGoToModuleFilter108_(target, value, selector) {
    navigate(target);
    var tries = 0, timer = setInterval(function () {
      tries++;
      var sel = document.querySelector(selector);
      if (sel && N(sel.value) !== N(value)) {
        var match = Array.prototype.find.call(sel.options || [], function (o) { return N(o.value) === N(value); });
        if (match) { sel.value = match.value; sel.dispatchEvent(new Event('input')); sel.dispatchEvent(new Event('change')); }
      }
      if (tries > 60) clearInterval(timer);
    }, 150);
  }
  /* Delegado único de clic para toda tarjeta "ir al módulo y filtrar" — usado por
   * overviewCards() de aquí arriba y por imeiNoVivoCards() (ldu-v107-imei-no-vivo.js), que
   * arma sus tarjetas con los mismos atributos data-ldu-goto/data-ldu-value/data-ldu-selector. */
  document.addEventListener('click', function (event) {
    var el = event.target.closest && event.target.closest('[data-ldu-goto]');
    if (!el) return;
    lduGoToModuleFilter108_(el.dataset.lduGoto, el.dataset.lduValue, el.dataset.lduSelector || '#v26-d-estado');
  });

  /* ---------------------------------------------------------------------
   * 4) Incidencias: la sección del Dashboard usa window.lduIncidentCards
   *    (active-fixes-v98.js) — antes esas tarjetas eran de solo lectura,
   *    ahora las accionables (todas menos TOTAL/VALOR TOTAL/SIN DEFINIR)
   *    llevan al módulo Incidencias con el filtro correspondiente ya
   *    aplicado (tipo/modalidad/estado del proceso).
   * ------------------------------------------------------------------- */
  function incVal108_(r, k) {
    return r[k] !== undefined && r[k] !== '' ? r[k]
      : k === 'nombre' ? (r.nombre_completo || r.responsable || '')
      : k === 'documentos_adjuntos' ? (r.doc_adjunto || r.documentos || '')
      : k === 'modalidad' ? (r.modality || '')
      : k === 'estado_proceso' ? (r.estadoProceso || r.estadoproceso || '')
      : '';
  }
  function incCount108_(rows, field, val) { return rows.filter(function (r) { return N(incVal108_(r, field)) === N(val); }).length; }
  function incClickable108_(label, count, field, value) {
    return '<article class="metric metric-clickable" data-ldu-inc-goto="1" data-ldu-inc-field="' + field + '" data-ldu-inc-value="' + safe(value) + '"><strong>' + safe(String(count)) + '</strong><span>' + safe(label) + '</span></article>';
  }
  window.lduIncidentCards = function (rows) {
    rows = rows || [];
    var valor = rows.reduce(function (t, r) { var n = Number(String(incVal108_(r, 'valor') || 0).replace(/[^0-9.-]/g, '')); return t + (isFinite(n) ? n : 0); }, 0);
    return card('📊 TOTAL', rows.length)
      + incClickable108_('⏳ PENDIENTES', incCount108_(rows, 'estado_proceso', 'Pendiente'), 'estado_proceso', 'Pendiente')
      + incClickable108_('🔄 EN CURSO', incCount108_(rows, 'estado_proceso', 'En Curso'), 'estado_proceso', 'En Curso')
      + incClickable108_('✅ FINALIZADO', incCount108_(rows, 'estado_proceso', 'Finalizado'), 'estado_proceso', 'Finalizado')
      + incClickable108_('➖ DESCONTADO', incCount108_(rows, 'estado_proceso', 'Descontado'), 'estado_proceso', 'Descontado')
      + incClickable108_('💥 DAÑOS', incCount108_(rows, 'tipo', 'Daño'), 'tipo', 'Daño')
      + incClickable108_('🔍 PÉRDIDAS', incCount108_(rows, 'tipo', 'Pérdida'), 'tipo', 'Pérdida')
      + incClickable108_('🕵️ ROBOS', incCount108_(rows, 'tipo', 'Robo'), 'tipo', 'Robo')
      + incClickable108_('📌 OTROS (TIPO)', incCount108_(rows, 'tipo', 'Otro'), 'tipo', 'Otro')
      + incClickable108_('🔁 REPOSICIÓN', incCount108_(rows, 'modalidad', 'Reposición'), 'modalidad', 'Reposición')
      + incClickable108_('💸 DESCUENTO', incCount108_(rows, 'modalidad', 'Descuento'), 'modalidad', 'Descuento')
      + incClickable108_('💳 PAGO', incCount108_(rows, 'modalidad', 'Pago'), 'modalidad', 'Pago')
      + incClickable108_('🕓 MODALIDAD PENDIENTE', incCount108_(rows, 'modalidad', 'Pendiente'), 'modalidad', 'Pendiente')
      + card('❔ SIN DEFINIR', rows.filter(function (r) { var v = incVal108_(r, 'modalidad'); return !v || N(v) === 'SIN DEFINIR'; }).length)
      + card('💰 VALOR TOTAL', 'S/ ' + valor.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  };
  var INC_FIELD_SELECTOR_108_ = { tipo: '#v98-itipo', modalidad: '#v98-imodalidad', estado_proceso: '#v98-iestado' };
  /* v116: mismo arreglo de condición de carrera que lduGoToModuleFilter108_ de arriba — insiste
   * durante toda la ventana de sondeo en vez de detenerse en el primer acierto. */
  document.addEventListener('click', function (event) {
    var el = event.target.closest && event.target.closest('[data-ldu-inc-goto]');
    if (!el) return;
    var field = el.dataset.lduIncField, value = el.dataset.lduIncValue, selector = INC_FIELD_SELECTOR_108_[field];
    navigate('incidents');
    var tries = 0, timer = setInterval(function () {
      tries++;
      var sel = document.querySelector(selector);
      if (sel) {
        var match = Array.prototype.find.call(sel.options, function (o) { return N(o.value) === N(value); });
        var target = match ? match.value : value;
        if (sel.value !== target) { sel.value = target; sel.dispatchEvent(new Event('change')); }
      }
      if (tries > 60) clearInterval(timer);
    }, 150);
  });

  /* ---------------------------------------------------------------------
   * 5) Buscador: se agrega LDU_IMEI_No_Vivo como cuarta fuente — reemplazo
   *    completo de renderSearch (los campos/tabla de la versión original
   *    viven como variables internas de final-v23.js, no accesibles desde
   *    aquí, así que se reconstruyen aquí con la misma forma).
   * ------------------------------------------------------------------- */
  var SEARCH_FIELDS_108_ = ['modulo', 'imei', 'imei_2', 'marca', 'modelo', 'n_linea', 'responsable', 'dni', 'cargo', 'tipo', 'supervisor', 'zona', 'cuenta', 'departamento', 'ciudad', 'canal', 'tienda', 'tipo_uso', 'fecha_asignacion', 'monto', 'estado', 'observaciones'];
  var SEARCH_LABELS_108_ = { modulo: 'MÓD.', imei: 'IMEI', imei_2: 'IMEI 2', marca: 'MARCA', modelo: 'MODELO', n_linea: 'N° L./IMEI NUEVO', responsable: 'RESP./NOMBRE', dni: 'DNI', cargo: 'CARGO', tipo: 'TIPO', supervisor: 'SUPERVISOR', zona: 'ZONA', cuenta: 'CUENTA', departamento: 'DEPARTAMENTO', ciudad: 'CIUDAD', canal: 'CANAL', tienda: 'TIENDA', tipo_uso: 'TIPO USO', fecha_asignacion: 'F. ASIG./FECHA', monto: 'MONTO S/', estado: 'ESTADO', observaciones: 'OBSERVACIONES' };
  /* v110: pedido del usuario — los estados en la tabla del Buscador deben verse con el mismo
   * color que en el resto del sistema (badge()), y una fila de Incidencias no tiene columna
   * "estado" propia (usa "estado_proceso") — sin el fallback salía en blanco.
   * v114: se agrega columna ACCIONES real (ver/historial/editar/eliminar), antes solo se
   * armaba un texto "acciones" con emojis que ni siquiera se pintaba en ninguna columna. */
  function searchTable108_(rowsOut) {
    return '<div class="table-wrap"><table><thead><tr>' + SEARCH_FIELDS_108_.map(function (f) { return '<th>' + SEARCH_LABELS_108_[f] + '</th>'; }).join('') + '<th>ACCIONES</th></tr></thead><tbody>'
      + (rowsOut.length ? rowsOut.map(function (row, idx) {
          return '<tr>' + SEARCH_FIELDS_108_.map(function (f) {
            if (f === 'estado') return '<td>' + badge(row.estado || row.estado_proceso) + '</td>';
            if (f === 'tipo_uso') return '<td>' + badgeTipoUso(row.tipo_uso) + '</td>';
            if (f === 'tipo') return '<td>' + badgeTipo(row.tipo) + '</td>';
            var value = f === 'n_linea' ? (row.n_linea || row.imei_nuevo) : f === 'responsable' ? (row.responsable || row.nombre) : f === 'fecha_asignacion' ? (row.fecha_asignacion || row.fecha_incidente) : f === 'monto' ? money(row.monto || row.valor) : row[f];
            /* v119: antes se mostraba el valor CRUDO (safe(value) sin pasar por
             * displayImportValue) — así, ni el arreglo de mayúsculas ni el de fechas ISO de
             * arriba se aplicaban en esta tabla del Buscador, aunque sí en el resto del
             * sistema. Se enruta por la misma función para que quede consistente. */
            return '<td>' + safe(value == null ? '' : displayImportValue(value, f)) + '</td>';
          }).join('')
          + '<td class="row-actions">'
          + '<button type="button" data-search-act="view" data-search-idx="' + idx + '">👁️</button>'
          + '<button type="button" data-search-act="history" data-search-idx="' + idx + '">📜</button>'
          + '<button type="button" data-search-act="edit" data-search-idx="' + idx + '">✎️</button>'
          + '<button type="button" data-search-act="delete" data-search-idx="' + idx + '">🗑️</button>'
          + '</td></tr>';
        }).join('') : '<tr><td colspan="' + (SEARCH_FIELDS_108_.length + 1) + '" class="empty">SIN DATOS</td></tr>')
      + '</tbody></table></div>';
  }
  /* v114: despacha editar/eliminar según el módulo real del resultado — cada módulo tiene su
   * propio formulario/acción de borrado (dispositivo, incidencia, o el dispositivo asociado
   * cuando la fila es de Stock). */
  function searchRowAction_(row, act, onDone) {
    var isIncident = row.modulo === 'INCIDENCIAS';
    var isStock = String(row.modulo || '').indexOf('STOCK') === 0;
    var device = isStock ? row.__device : row;
    if (act === 'view') { showDetail(row); return; }
    if (act === 'history') { state.historyImei = row.imei; navigate('history'); return; }
    if (act === 'edit') {
      if (isIncident) { openIncidentForm(row); return; }
      if (isStock) {
        /* v161: la fila de Stock se edita como Stock (no abre "Editar Dispositivo"). Se pasa la
         * cuenta PROPIA del Stock: la fila del Buscador muestra la del dispositivo. */
        window.lduOpenStockForm(Object.assign({}, row, { cuenta: row.__stockCuenta != null ? row.__stockCuenta : row.cuenta }), onDone);
        return;
      }
      openDeviceForm(row);
      return;
    }
    if (act === 'delete') {
      if (isIncident) {
        var motivoInc = window.lduDeleteReason_ ? window.lduDeleteReason_('BUSCADOR') : null;
        if (motivoInc === null) return;
        api('deleteIncident', { id_incidencia: row.id_incidencia, imei: row.imei_original || row.imei, tipo: row.tipo, justification: motivoInc, userId: lduUserId() })
          .then(function (r2) { if (r2.status !== 'ok') return alert(r2.message || 'No se pudo eliminar.'); onDone(); })
          .catch(function (e) { alert(e.message || 'No se pudo eliminar.'); });
        return;
      }
      if (isStock) {
        /* v161: eliminar una fila de Stock quita el registro de STOCK, no la ficha del dispositivo. */
        var motivoStk = window.lduDeleteReason_ ? window.lduDeleteReason_('BUSCADOR') : null;
        if (motivoStk === null) return;
        api('deleteStock', { imei: row.imei, justification: motivoStk, userId: lduUserId() })
          .then(function (rs) { if (!rs || rs.status !== 'ok') return alert((rs && rs.message) || 'No se pudo eliminar.'); onDone(); })
          .catch(function (e) { alert(e.message || 'No se pudo eliminar.'); });
        return;
      }
      var targetImei = isStock ? (device && device.imei) : row.imei;
      if (!targetImei) { alert('Este IMEI no tiene una ficha en Inventario para eliminar.'); return; }
      var motivoDev = window.lduDeleteReason_ ? window.lduDeleteReason_('BUSCADOR') : null;
      if (motivoDev === null) return;
      api('deleteDevice', { imei: targetImei, justification: motivoDev, userId: lduUserId() })
        .then(function () { onDone(); })
        .catch(function (e) { alert(e.message || 'No se pudo eliminar.'); });
      return;
    }
  }
  /* v113: BUG — un IMEI que Google Sheets guardó en notación científica (celda no formateada
   * como texto, p. ej. "8.6010508994763E+14") llega así tal cual desde el backend; el filtro
   * de búsqueda comparaba ese texto contra los dígitos que el usuario escribe y nunca
   * coincidía — de ahí "SIN DATOS" para IMEI que sí existen. Mismo problema que ya resuelve
   * stockKey() en final-corrections-v90.js; se replica aquí para no depender de esa variable
   * local (no está expuesta fuera de su archivo). */
  function imeiKey108_(v) {
    if ((typeof v === 'number' && isFinite(v)) || (typeof v === 'string' && /^[0-9.]+e[+-]?\d+$/i.test(String(v).trim()))) {
      var numeric = Number(v);
      if (isFinite(numeric)) v = numeric.toLocaleString('fullwide', { useGrouping: false, maximumFractionDigits: 0 });
    }
    return String(v == null ? '' : v).replace(/\D/g, '');
  }
  window.renderSearch = async function () {
    loading('Cargando buscador...');
    try {
      var r = await Promise.all([api('listDevices'), api('listStock'), api('listImeiNoVivo').catch(function () { return { data: [] }; }), api('listIncidents')]);
      var devices = r[0].data || [], stock = r[1].data || [], noVivo = r[2].data || [], incidents = r[3].data || [];
      state.imeiNoVivo = noVivo;
      var G108_ = function (m) { return typeof groupFor === 'function' ? groupFor(m) : 'INVENTARIO'; };
      /* v113: mapa IMEI→dispositivo para que la fila de Stock en el Buscador muestre el ESTADO
       * real del dispositivo (antes mostraba el estado propio de Stock, casi siempre vacío —
       * "SIN ESTADO" aunque el dispositivo sí tuviera un estado real, p. ej. "Pendiente
       * Devolución"). Mismo criterio que ya usa el módulo Stock (active-fixes-v98.js, CX/SX). */
      var deviceByImei108_ = {};
      devices.concat(noVivo).forEach(function (d) { var k = imeiKey108_(d.imei); if (k && !deviceByImei108_[k]) deviceByImei108_[k] = d; });
      var rows = devices.map(function (x) { return Object.assign({}, x, { imei: imeiKey108_(x.imei), modulo: G108_(x.modelo) === 'INVENTARIO' ? 'INVENTARIO LDU' : 'MODELOS ANT. ' + G108_(x.modelo), acciones: '👁️ 📜 ✎️ ✕' }); })
        .concat(noVivo.map(function (x) { return Object.assign({}, x, { imei: imeiKey108_(x.imei), modulo: 'IMEI NO VIVO', acciones: '👁️ 📜 ✎️ ✕' }); }))
        .concat(stock.map(function (x) {
          var device = deviceByImei108_[imeiKey108_(x.imei)];
          return Object.assign({}, x, {
            imei: imeiKey108_(x.imei), modulo: 'STOCK ' + G108_(x.modelo), acciones: '👁️ 📜 ✎️ ✕',
            cuenta: (device && device.cuenta) ? device.cuenta : x.cuenta, __stockCuenta: x.cuenta,
            estado: device ? (device.estado || device.estado_inventario) : (x.estado_inventario || x.estado),
            __device: device || null
          });
        }))
        .concat(incidents.map(function (x) { return Object.assign({}, x, { imei: imeiKey108_(x.imei || x.imei_original), modulo: 'INCIDENCIAS', responsable: x.responsable || x.nombre, acciones: '👁️ 📜 ✎️ ✕' }); }));
      /* v126: BUG DE RENDIMIENTO — cada tecleada en el buscador volvía a normalizar (N(),
       * acentos+mayúsculas) TODOS los campos de TODAS las filas (miles de dispositivos+stock+
       * incidencias) para armar el texto de búsqueda — con ~5000 filas x ~20 campos, eso son
       * decenas de miles de operaciones de texto en el hilo principal por cada letra escrita,
       * sin ningún margen (sin debounce), de ahí la intermitencia/cuelgue reportado. Ahora el
       * texto buscable de cada fila se normaliza UNA sola vez aquí (al cargar los datos), y
       * cada tecleada solo hace una búsqueda de substring sobre texto ya normalizado. */
      rows.forEach(function (x) { x.__searchBlob = N(Object.values(x).join(' ')); });
      var moduleOptions = Array.from(new Set(rows.map(function (x) { return x.modulo; }))).sort();
      /* v159: pedido del usuario — filtros ZONA / SUPERVISOR / CUENTA / TIPO / TIPO DE USO /
       * ESTADO en el Buscador, los mismos que ya tiene el módulo Inventario LDU. Se combinan con
       * el texto buscado y el filtro de módulo; las opciones salen de los datos reales (sin
       * repetidos por mayúsculas/tildes). Una fila de Stock/Incidencias usa el mismo valor que
       * ya se le muestra (estado del dispositivo, estado_proceso). */
      var SEARCH_FILTERS_108_ = [['zona', 'ZONA'], ['supervisor', 'SUPERVISOR'], ['cuenta', 'CUENTA'], ['tipo', 'TIPO'], ['tipo_uso', 'TIPO DE USO'], ['estado', 'ESTADO']];
      var searchFieldOf108_ = function (x, k) { return k === 'estado' ? (x.estado || x.estado_proceso || x.estado_inventario) : x[k]; };
      var searchFilterOptions108_ = {};
      SEARCH_FILTERS_108_.forEach(function (f) {
        var seen = {};
        rows.forEach(function (x) { var raw = searchFieldOf108_(x, f[0]), key = N(raw); if (key && !seen[key]) seen[key] = (f[0] === 'estado' && typeof lduStateLabel === 'function') ? lduStateLabel(raw) : String(raw).trim().replace(/\s+/g, ' ').toUpperCase(); });
        searchFilterOptions108_[f[0]] = Object.keys(seen).sort(function (a, b) { return seen[a].localeCompare(seen[b]); }).map(function (key) { return [key, seen[key]]; });
      });
      /* v116: pedido del usuario — botón para exportar el resultado de la búsqueda actual
       * (respeta el texto buscado y el filtro de módulo). */
      document.querySelector('#app').innerHTML = '<section class="section"><div class="section-head"><h2>🔎 BUSCADOR</h2><div><button class="btn secondary" onclick="renderSearch()">🔄 ACTUALIZAR</button><button class="btn secondary" id="v25-search-export">📤 Exportar</button></div></div><div class="section-body"><div class="toolbar"><input id="v25-search-q" class="input search-field" placeholder="🔍 BUSCAR IMEI, NOMBRE, MODELO, DNI...">'
        + '<select id="v25-search-module" class="select"><option value="">MÓDULO</option>' + moduleOptions.map(function (m) { return '<option value="' + safe(m) + '">' + safe(m) + '</option>'; }).join('') + '</select>'
        + SEARCH_FILTERS_108_.map(function (f) { return '<select id="v25-search-f-' + f[0] + '" class="select"><option value="">' + f[1] + '</option>' + searchFilterOptions108_[f[0]].map(function (o) { return '<option value="' + safe(o[0]) + '">' + safe(o[1]) + '</option>'; }).join('') + '</select>'; }).join('')
        + '<button class="btn secondary" id="v25-search-clear">🧹 LIMPIAR</button>'
        + '</div></div><div id="v25-search-cards"></div><div id="v25-search-results"><div class="empty">ESCRIBE UN TÉRMINO O ELIGE UN FILTRO PARA BUSCAR.</div></div></section>';
      document.querySelector('#v25-search-export').onclick = function () {
        var out = window.__searchRows || [];
        if (!out.length) { alert('No hay resultados para exportar — escribe un término de búsqueda primero.'); return; }
        exportRows(out, 'buscador', SEARCH_FIELDS_108_.map(function (f) { return [f, SEARCH_LABELS_108_[f]]; }));
      };
      var SEARCH_RESULT_CAP_108_ = 200;
      var draw = function () {
        var qRaw = document.querySelector('#v25-search-q').value, q = N(qRaw), module = document.querySelector('#v25-search-module').value;
        /* v195: BUG — qDigits tomaba TODOS los dígitos del texto escrito: buscar "Briceno_Cajamarca2" dejaba qDigits="2" y el
         * filtro "IMEI contiene qDigits" devolvía todo equipo cuyo IMEI tuviera un 2 (2487 resultados). Los dígitos solo
         * cuentan como IMEI/DNI cuando lo escrito es un número (admite espacios, puntos y guiones). */
        var qDigits = /^[0-9\s.\-]+$/.test(qRaw.trim()) ? qRaw.replace(/\D/g, '') : '';
        var activeFilters = {}, anyFilter = false;
        SEARCH_FILTERS_108_.forEach(function (f) { var v = document.querySelector('#v25-search-f-' + f[0]).value; activeFilters[f[0]] = v; if (v) anyFilter = true; });
        var matched = rows.filter(function (x) {
          if (module && x.modulo !== module) return false;
          for (var i = 0; i < SEARCH_FILTERS_108_.length; i++) { var fk = SEARCH_FILTERS_108_[i][0]; if (activeFilters[fk] && N(searchFieldOf108_(x, fk)) !== activeFilters[fk]) return false; }
          if (!q) return true;
          if (qDigits && ((x.imei && x.imei.indexOf(qDigits) >= 0) || (x.imei_2 && String(x.imei_2).indexOf(qDigits) >= 0))) return true;
          return x.__searchBlob.indexOf(q) >= 0;
        });
        /* v159: pedido del usuario — al buscar por DNI, la tarjeta MONTO S/ debe sumar el valor de
         * TODOS los equipos registrados con ese DNI (igual que "VALOR TOTAL" del módulo Inventario
         * LDU, que suma los montos de las filas filtradas), no solo el del primer resultado. Solo
         * suman dispositivos (Inventario LDU / Modelos A / Modelos B / IMEI NO VIVO): una fila de
         * Stock no trae DNI y una Incidencia tiene su propio "valor", que es otro concepto y
         * duplicaría el equipo. Se activa solo si el texto buscado es EXACTAMENTE un DNI existente. */
        var searchNum108_ = function (v) { if (typeof v === 'number') return isFinite(v) ? v : 0; var s = String(v == null ? '' : v).replace(/[^0-9,.-]/g, ''); if (s.indexOf(',') >= 0 && s.indexOf('.') >= 0) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''); else if (s.indexOf(',') >= 0) s = s.replace(',', '.'); var n = Number(s); return isFinite(n) ? n : 0; };
        var dniDevices = qDigits.length >= 6 ? matched.filter(function (x) { return x.modulo !== 'INCIDENCIAS' && String(x.modulo).indexOf('STOCK') !== 0 && String(x.dni == null ? '' : x.dni).replace(/\D/g, '') === qDigits; }) : [];
        var dniTotal = dniDevices.reduce(function (sum, x) { return sum + searchNum108_(x.monto != null && x.monto !== '' ? x.monto : x.valor); }, 0);
        var hasCriteria = !!q || anyFilter;
        /* v126: sin límite, un término común (p. ej. una letra sola) podía armar una tabla de
         * miles de filas de golpe — costoso de construir y de pintar, y otra fuente del
         * cuelgue. Se limita lo RENDERIZADO (no el filtro en sí) a un tope razonable, avisando
         * cuántos resultados reales hay para que el usuario afine la búsqueda. */
        var out = matched.slice(0, SEARCH_RESULT_CAP_108_);
        /* v111: pedido del usuario — más detalle en las tarjetas del primer resultado (antes
         * solo 6: módulo/imei/estado/cuenta/modelo/tipo). Estado con su color (badge). */
        var first = dniDevices.length ? dniDevices[0] : out[0], cd = function (v, k) { return (v == null || v === '') ? '—' : (displayImportValue(v, k) || '—'); };
        document.querySelector('#v25-search-cards').innerHTML = q && first ? '<div class="cards module-cards">'
          + card('📦 MÓDULO', first.modulo) + card('📱 IMEI', first.imei) + card('📱 IMEI 2', cd(first.imei_2, 'imei_2'))
          + '<article class="metric"><strong>' + badge(first.estado || first.estado_proceso) + '</strong><span>ESTADO</span></article>'
          + card('📱 MARCA', cd(first.marca, 'marca')) + card('📱 MODELO', cd(first.modelo, 'modelo')) + card('📋 TIPO', cd(first.tipo, 'tipo'))
          + card('👤 RESPONSABLE', cd(first.responsable || first.nombre, 'responsable')) + card('🪪 DNI', cd(first.dni, 'dni')) + card('💼 CARGO', cd(first.cargo, 'cargo'))
          + card('👤 SUPERVISOR', cd(first.supervisor, 'supervisor')) + card('📍 ZONA', cd(first.zona, 'zona')) + card('🏢 CUENTA', cd(first.cuenta, 'cuenta'))
          + card('🗺️ DEPARTAMENTO', cd(first.departamento, 'departamento')) + card('🏙️ CIUDAD', cd(first.ciudad, 'ciudad')) + card('🏪 TIENDA', cd(first.tienda, 'tienda'))
          + card('📋 TIPO DE USO', cd(first.tipo_uso, 'tipo_uso'))
          + (dniDevices.length ? card('💰 MONTO S/ (' + dniDevices.length + ' EQUIPO' + (dniDevices.length === 1 ? '' : 'S') + ')', money(dniTotal)) : card('💰 MONTO S/', money(first.monto || first.valor)))
          + card('📅 F. ASIGNACIÓN', displayImportValue(first.fecha_asignacion || first.fecha_incidente, 'fecha_asignacion') || '—')
          + '</div>' : '';
        var capNotice = matched.length > out.length ? '<div class="muted" style="margin:8px 0">Mostrando ' + out.length + ' de ' + matched.length + ' resultados — afina la búsqueda para ver menos. El botón Exportar sí descarga los ' + matched.length + ' resultados completos.</div>' : '';
        document.querySelector('#v25-search-results').innerHTML = hasCriteria ? capNotice + searchTable108_(out) : '<div class="empty">ESCRIBE UN TÉRMINO O ELIGE UN FILTRO PARA BUSCAR.</div>';
        /* v126: __searchRows alimenta el botón Exportar — debe llevar TODOS los resultados
         * (matched), no solo los que se muestran en pantalla (out, limitado por rendimiento). */
        window.__searchRows = hasCriteria ? matched : [];
        document.querySelectorAll('[data-search-act]').forEach(function (btn) {
          btn.onclick = function () {
            var row = out[Number(btn.dataset.searchIdx)];
            if (!row) return;
            searchRowAction_(row, btn.dataset.searchAct, function () { state.imeiNoVivo = null; renderSearch(); });
          };
        });
      };
      /* v126: debounce — sin esto, "draw" (que ya de por sí construye una tabla) se ejecutaba
       * en CADA tecleada; con el debounce solo corre 220ms después de la última tecla, así una
       * palabra escrita rápido dispara UN redibujado en vez de uno por letra. */
      var searchDebounceTimer108_ = null;
      var debouncedDraw108_ = function () { clearTimeout(searchDebounceTimer108_); searchDebounceTimer108_ = setTimeout(draw, 220); };
      document.querySelector('#v25-search-q').oninput = debouncedDraw108_;
      document.querySelector('#v25-search-module').oninput = draw;
      SEARCH_FILTERS_108_.forEach(function (f) { document.querySelector('#v25-search-f-' + f[0]).onchange = draw; });
      document.querySelector('#v25-search-clear').onclick = function () {
        document.querySelector('#v25-search-q').value = ''; document.querySelector('#v25-search-module').value = '';
        SEARCH_FILTERS_108_.forEach(function (f) { document.querySelector('#v25-search-f-' + f[0]).value = ''; });
        draw();
      };
    } catch (e) { errorView('No se pudo cargar Buscador', e, 'renderSearch'); }
  };

  /* ---------------------------------------------------------------------
   * 6) Historial IMEI: tarjetas ricas y dinámicas basadas en el registro
   *    MÁS RECIENTE de verdad (por fecha, no por posición en el array —
   *    LDU_Historial devuelve las filas en orden de inserción, y "más
   *    viejo primero" no es lo mismo que "rows[0]" si alguna vez se
   *    reordenan/filtran). Antes mostraba pocas tarjetas y a veces el
   *    estado del evento más antiguo ("SIN ESTADO").
   *    Se usa un MutationObserver puntual sobre #v36-hcards en vez de un
   *    wrap de una sola pasada: cuando se llega desde "Ver historial" con
   *    un IMEI precargado, la propia pantalla vuelve a dibujar sus
   *    tarjetas (más simples) al disparar la búsqueda automática — sin
   *    esto, esas tarjetas simples pisaban a las nuestras justo después.
   * ------------------------------------------------------------------- */
  function parseHistDate108_(v) {
    if (v instanceof Date) return v.getTime();
    var t = Date.parse(v);
    return isNaN(t) ? 0 : t;
  }
  var historyCardsObserver108_ = null, historyCardsHost108_ = null;
  function renderHistoryCards108_() {
    var rows = window.__historyRows || [];
    var host = document.querySelector('#v36-hcards');
    if (!host || !rows.length) return;
    var last = rows.slice().sort(function (a, b) { return parseHistDate108_(b.fecha) - parseHistDate108_(a.fecha); })[0];
    /* v159: pedido del usuario — "ÚLTIMA ACCIÓN: actualizado" y "USUARIO: admin" se veían en
     * minúscula en las tarjetas del Historial IMEI: estas tarjetas recibían el valor CRUDO de la
     * hoja (card() no lo pasa por displayImportValue, que es quien aplica las mayúsculas en las
     * tablas). Ahora cada valor de texto pasa por displayImportValue(valor, campo) — mismas
     * reglas que el resto del sistema (mayúsculas; TIENDA y enlaces quedan como están). */
    var D = function (v, k) { return (v == null || v === '') ? '—' : (displayImportValue(v, k) || '—'); };
    var html = '<div class="cards module-cards">'
      + card('📱 IMEI', last.imei) + card('📱 MARCA', D(last.marca, 'marca')) + card('📱 MODELO', D(last.modelo, 'modelo'))
      + '<article class="metric"><strong>' + badge(last.estado || last.estado_proceso || last.estado_inventario) + '</strong><span>ESTADO</span></article>'
      + card('📅 ÚLTIMA ACCIÓN', D(last.accion, 'accion')) + card('👤 USUARIO', D(last.usuario, 'usuario'))
      + card('👤 RESPONSABLE', D(last.responsable || last.nombre_completo, 'responsable')) + card('🪪 DNI', D(last.dni, 'dni')) + card('💼 CARGO', D(last.cargo, 'cargo'))
      + card('👤 SUPERVISOR', D(last.supervisor, 'supervisor')) + card('📍 ZONA', D(last.zona, 'zona')) + card('🏢 CUENTA', D(last.cuenta, 'cuenta'))
      + card('🗺️ DEPARTAMENTO', D(last.departamento, 'departamento')) + card('🏙️ CIUDAD', D(last.ciudad, 'ciudad')) + card('🏪 TIENDA', D(last.tienda, 'tienda'))
      + card('📋 MODALIDAD', D(last.modalidad, 'modalidad')) + card('💰 MONTO S/', money(last.monto || last.valor))
      + card('📅 FECHA', displayImportValue(last.fecha, 'fecha') || '—')
      + '</div>';
    if (historyCardsObserver108_) historyCardsObserver108_.disconnect();
    host.innerHTML = html;
    if (historyCardsObserver108_) historyCardsObserver108_.observe(host, { childList: true });
  }
  function ensureHistoryCardsObserver108_() {
    var host = document.querySelector('#v36-hcards');
    if (!host) { historyCardsHost108_ = null; return; }
    if (host === historyCardsHost108_) return;
    historyCardsHost108_ = host;
    if (historyCardsObserver108_) historyCardsObserver108_.disconnect();
    historyCardsObserver108_ = new MutationObserver(function () { renderHistoryCards108_(); });
    historyCardsObserver108_.observe(host, { childList: true });
    renderHistoryCards108_();
  }
  var appHostHistory108_ = document.querySelector('#app');
  if (appHostHistory108_) new MutationObserver(ensureHistoryCardsObserver108_).observe(appHostHistory108_, { childList: true });
  document.addEventListener('DOMContentLoaded', ensureHistoryCardsObserver108_);
  setTimeout(ensureHistoryCardsObserver108_, 300);
}());

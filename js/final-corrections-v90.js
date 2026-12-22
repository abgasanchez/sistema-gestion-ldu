/* v90: correcciones activas de presentación y consistencia de datos. */
(function () {
  'use strict';
  var stockKey = function (v) { if ((typeof v === 'number' && isFinite(v)) || (typeof v === 'string' && /^[0-9.]+e[+-]?\d+$/i.test(v.trim()))) { var numeric = Number(v); if (isFinite(numeric)) v = numeric.toLocaleString('fullwide', { useGrouping: false, maximumFractionDigits: 0 }); } return String(v == null ? '' : v).replace(/\D/g, ''); };
  /* v101: la Vista previa de importación armaba las columnas con Object.keys(fila), es decir
   * en el orden en que aparecían las columnas del Excel de origen — cada archivo real trae
   * sus columnas en un orden distinto (y muchas veces sin IMEI Original al inicio), así que
   * la tabla de Vista previa cambiaba de orden según qué archivo se subiera, sin relación con
   * el orden real de LDU_Incidencias (config.gs, LDU.HEADERS.LDU_Incidencias). Para
   * Incidencias (module 1), ahora se reordenan las columnas detectadas según ese esquema
   * canónico — solo se muestran las columnas que sí tienen dato en el archivo (no se agregan
   * columnas vacías que no vinieron en el Excel), pero siempre en el mismo orden. */
  var INCIDENT_FIELD_ORDER_ = ['imei_original', 'imei_2', 'tipo', 'imei_nuevo', 'marca', 'modelo', 'n_linea', 'nombre_completo', 'dni', 'cargo', 'tipo_uso', 'supervisor', 'zona', 'cuenta', 'departamento', 'ciudad', 'canal', 'tienda', 'fecha_incidente', 'valor', 'doc_autorizacion', 'modalidad', 'estado_proceso', 'documentos_adjuntos', 'observaciones'];
  var previewColumns = function (rows, module) {
    var keys = Object.keys(rows[0] || {});
    if (module !== 1) return keys;
    var rank = {}; INCIDENT_FIELD_ORDER_.forEach(function (k, i) { rank[k] = i; });
    return keys.slice().sort(function (a, b) { var ra = rank[a], rb = rank[b]; if (ra == null && rb == null) return 0; if (ra == null) return 1; if (rb == null) return -1; return ra - rb; });
  };
  /* v91: detección de fila de encabezado tolerante. Antes exigía una celda EXACTA
   * "IMEI"/"IMEI ORIGINAL"/"MEI"/"MEI ORIGINAL" (sin tildes, sin "N°", sin ":" ni espacios
   * extra); cualquier variante real ("N° IMEI Original", "IMEI Original *", "Nº MEI", etc.)
   * no matcheaba, headerIndex quedaba en -1 y el fallback usaba sheet_to_json con la FILA 1
   * como encabezado tal cual (aunque fuera un título/banner) — eso arrastraba encabezados
   * incorrectos a canonicalizeImportRows, que no reconocía ningún alias y descartaba casi
   * todas las columnas (y filas sin IMEI reconocible). Ahora se normaliza cada celda (sin
   * tildes, mayúsculas, solo alfanumérico+espacio) y se acepta cualquier celda que contenga
   * la palabra IMEI o MEI como token, en cualquier fila de las primeras 15. */
  var headerCellLooksLikeImei = function (cell) { var normalized = String(cell == null ? '' : cell).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); return /(^|\s)(IMEI|MEI)(\s|$)/.test(normalized); };
  /* v54: una fila del Excel real completamente vacía salvo por un valor suelto en UNA sola
   * columna (p. ej. "DocAutorizacion: Sí" sin IMEI ni ningún otro dato — común cuando queda
   * una celda con formato/valor residual en una fila que en la práctica está vacía) pasaba el
   * filtro de "¿alguna celda no está en blanco?" y se contaba como un registro más; como ese
   * registro no tiene IMEI, la validación "cada registro debe contener un IMEI válido"
   * rechazaba la importación COMPLETA por esa única fila basura, aunque las otras 100+ filas
   * fueran válidas. Ahora, si el archivo tiene una columna reconocible como IMEI (la misma que
   * detecta la fila de encabezado), una fila sin valor ahí para pasa a ignorarse en vez de
   * bloquear todo el lote; se informa cuántas se ignoraron en readImportRows.skippedBlank. */
  var readImportRows = function (sheet) {
    var matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }), headerIndex = matrix.findIndex(function (row) { return row.some(headerCellLooksLikeImei); });
    if (headerIndex < 0) { var fallback = XLSX.utils.sheet_to_json(sheet, { defval: '' }); fallback.skippedBlank = 0; return fallback; }
    var headerRow = matrix[headerIndex], headers = headerRow.map(function (cell) { return String(cell == null ? '' : cell).trim(); }), imeiColIndex = headerRow.findIndex(headerCellLooksLikeImei), out = [], skipped = 0;
    matrix.slice(headerIndex + 1).forEach(function (row) {
      var item = {}; headers.forEach(function (header, index) { if (header) item[header] = row[index] == null ? '' : row[index]; });
      var hasAnyValue = Object.values(item).some(function (value) { return String(value).trim() !== ''; });
      if (!hasAnyValue) return;
      var hasImei = imeiColIndex < 0 || String(row[imeiColIndex] == null ? '' : row[imeiColIndex]).trim() !== '';
      if (hasImei) out.push(item); else skipped++;
    });
    out.skippedBlank = skipped;
    return out;
  };
  var normKey = function (v) { return String(v == null ? '' : v).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim(); };
  var moneyValue = function (v) { if (typeof v === 'number') return isFinite(v) ? v : 0; var s = String(v == null ? '' : v).replace(/[^0-9,.-]/g, ''); if (s.indexOf(',') >= 0 && s.indexOf('.') >= 0) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, ''); else if (s.indexOf(',') >= 0) s = s.replace(',', '.'); var n = Number(s); return isFinite(n) ? n : 0; };
  var group = function (model) { return typeof groupFor === 'function' ? groupFor(model) : 'INVENTARIO'; };
  window.totals = function (rows) { rows = rows || []; var stock = state.stock || [], stockIds = new Set(stock.map(function (r) { return stockKey(r.imei); }).filter(Boolean)), deviceIds = new Set((state.devices || []).map(function (r) { return stockKey(r.imei); }).filter(Boolean)), modelIds = new Set(rows.map(function (r) { return normKey(r.modelo); }).filter(Boolean)), scopedStock = modelIds.size ? stock.filter(function (r) { return modelIds.has(normKey(r.modelo)); }) : stock; var count = function (name) { return rows.filter(function (r) { return normKey(r.estado || r.estado_inventario) === normKey(name); }).length; }; var noVivo = rows.filter(function (r) { var k = stockKey(r.imei); return k && !stockIds.has(k); }).length; var noInv = scopedStock.filter(function (r) { var k = stockKey(r.imei); return k && !deviceIds.has(k); }).length; return { stock: modelIds.size ? scopedStock.length : stock.length, enInv: rows.filter(function (r) { return !['DEVUELTO', 'BAJA'].includes(normKey(r.estado)); }).length, act: count('Activo'), alm: count('Almacén'), dan: count('Dañado'), rep: count('En Reparación'), per: count('Perdido'), baja: count('Baja'), pdev: count('Pendiente Devolución'), dev: count('Devuelto'), falt: noInv, noInv: noInv, noVivo: noVivo, valor: rows.reduce(function (sum, r) { return sum + moneyValue(r.monto != null && r.monto !== '' ? r.monto : r.valor); }, 0) }; };
  /* v107: el botón Exportar de cada bloque del dashboard (Inventario/Modelos A/Modelos B)
   * incrustaba el JSON completo de las filas dentro del atributo onclick (con las columnas
   * internas del sistema incluidas) y lo pasaba a exportRows sin lista de columnas — ahora se
   * guardan las filas en window.__dashGroupRows[g] y se llama a un exportador con nombre que sí
   * indica las columnas reales del IMEI (LDU_DEVICE_EXPORT_FIELDS, definidas en app.js). */
  window.__dashGroupRows = window.__dashGroupRows || {};
  window.exportDashGroup = function (g) { exportRows(window.__dashGroupRows[g] || [], g, LDU_DEVICE_EXPORT_FIELDS); };
  window.stateSection = function (title, rows, g) { var t = totals(rows, g), target = g === 'A' ? 'modelA' : g === 'B' ? 'modelB' : 'inventory'; window.__dashGroupRows[g] = rows; return '<section class="section dashboard-module ' + g.toLowerCase() + '"><div class="section-head"><h2>' + title + '</h2><div class="dashboard-actions"><button class="btn secondary" onclick="exportDashGroup(\'' + g + '\')">📤 Exportar</button><button class="btn secondary" onclick="navigate(\'' + target + '\')">📋 Ver módulo</button></div></div>' + overviewCards(t) + '</section>'; };
  window.stockSummary = function () { var groups = [['✅ Inventario LDU', 'INVENTARIO', 'inventory'], ['🟦 Modelos Antiguos A', 'A', 'modelA'], ['🟧 Modelos Antiguos B', 'B', 'modelB']]; return '<section class="section stock-summary"><div class="section-head"><h2>📦 RESUMEN DE STOCK POR MODELO</h2><button class="btn secondary" onclick="renderDashboard()">🔄 ACTUALIZAR</button></div>' + groups.map(function (g) { var rows = (state.devices || []).filter(function (d) { return group(d.modelo) === g[1]; }), models = Array.from(new Set(rows.map(function (r) { return r.modelo; }).filter(Boolean))).sort(), items = models.map(function (model) { var r = rows.filter(function (x) { return normKey(x.modelo) === normKey(model); }), t = totals(r); return { modelo: model, stock: r.length, activos: t.act, almacen: t.alm, danados: t.dan, reparacion: t.rep, perdidos: t.per, baja: t.baja, pendiente_devolucion: t.pdev, devueltos: t.dev, monto: t.valor, faltante: t.noVivo }; }), total = items.reduce(function (a, r) { Object.keys(r).forEach(function (k) { if (k !== 'modelo') a[k] = (a[k] || 0) + moneyValue(r[k]); }); return a; }, { modelo: 'TOTAL' }); return '<div class="stock-group"><div class="stock-group-head"><h3>' + g[0] + '</h3><div><button class="btn secondary" onclick="navigate(\'' + g[2] + '\')">📋 Ver módulo</button><button class="btn secondary" onclick="exportRows(' + JSON.stringify(rows).replaceAll('"', '&quot;') + ',\'' + g[1] + '\')">📤 Exportar</button></div></div>' + table(items.concat(total), ['modelo', 'stock', 'activos', 'almacen', 'danados', 'reparacion', 'perdidos', 'baja', 'pendiente_devolucion', 'devueltos', 'monto', 'faltante']) + '</div>'; }).join('') + '</section>'; };
  /* v107: table() es el renderizador genérico usado por Historial IMEI, Buscador y otras
   * tablas — antes mostraba la columna "documentos_adjuntos" como texto plano (la URL de
   * Google Drive escapada), así que en Historial IMEI no había forma de abrir el archivo, solo
   * de leer el link. Ahora, igual que ya se hace en la tabla de Incidencias
   * (active-fixes-v98.js), se detectan una o más URLs separadas por coma/salto de línea y se
   * arman como enlaces "📄 VER DOCUMENTO" / "📄 DOC. N" clicables. */
  var docLinksCell_ = function (raw) { var urls = String(raw || '').split(/[,\n]+/).map(function (u) { return u.trim(); }).filter(Boolean).map(function (u) { return /^https?:\/\//i.test(u) ? u : (/^(drive|docs)\.google\.com\//i.test(u) || /^www\./i.test(u) ? 'https://' + u : ''); }).filter(Boolean); if (!urls.length) return ''; return urls.map(function (u, i) { return '<a class="doc-link" href="' + u.replace(/"/g, '&quot;') + '" target="_blank" rel="noopener">📄 ' + (urls.length > 1 ? 'DOC. ' + (i + 1) : 'VER DOCUMENTO') + '</a>'; }).join(' '); };
  window.table = function (rows, fields) { var labels = { modelo: 'MODELO', stock: 'STOCK', en_inventario: 'EN INV.', activos: 'ACTIVOS', almacen: 'ALMACÉN', danados: 'DAÑADOS', reparacion: 'REPARAC.', perdidos: 'PERDIDOS', baja: 'BAJA', pendiente_devolucion: 'P.DEV', devueltos: 'DEVUELTO', monto: 'MONTO S/', faltante: 'FALTANTE' }; return '<div class="table-wrap"><table><thead><tr>' + fields.map(function (f) { return '<th class="col-' + f + '">' + (labels[f] || f.replaceAll('_', ' ')) + '</th>'; }).join('') + '</tr></thead><tbody>' + (rows.length ? rows.map(function (r) { var total = normKey(r.modelo) === 'TOTAL'; return '<tr class="' + (total ? 'total-row' : '') + '">' + fields.map(function (f) { var value = displayImportValue(r[f], f); if (f.indexOf('documento') >= 0 || f.indexOf('adjunto') >= 0) { var links = docLinksCell_(r[f]); return '<td class="col-' + f + '">' + (links || '—') + '</td>'; } return '<td class="col-' + f + '">' + (f.includes('estado') ? badge(value) : f === 'tipo_uso' ? badgeTipoUso(r[f]) : f === 'tipo' ? badgeTipo(r[f]) : safe(value)) + '</td>'; }).join('') + '</tr>'; }).join('') : '<tr><td colspan="' + fields.length + '" class="empty">Sin datos</td></tr>') + '</tbody></table></div>'; };
  var oldRenderStock = window.renderStock; window.renderStock = async function () { await oldRenderStock(); var filter = document.querySelector('#stock-state'); if (filter) filter.options[0].textContent = 'ESTADO'; document.querySelectorAll('#stock-state option').forEach(function (o) { if (o.textContent.trim() === 'STATE') o.textContent = 'ESTADO'; }); };
  /* v108: BUG — este selector incluía ".nav-item" (los botones del menú lateral). LDU_NAV
   * (app.js) ya etiqueta ese botón como "Importar" sin más — "IMPORTAR MASIVO" nunca aparece
   * ahí, así que el reemplazo nunca hacía nada útil en la barra lateral. Pero el efecto
   * colateral sí era real: el.textContent = el.textContent.replaceAll(...) primero LEE
   * textContent (que aplana ícono + etiqueta + badge de pendientes en un solo string, p. ej.
   * "⚠️Incidencias34") y luego lo vuelve a ESCRIBIR como textContent — eso destruye los <span>
   * internos (nav-icon, nav-badge) y dead un único nodo de texto plano con el número ya
   * fusionado a la etiqueta. Si después updateIncidentsBadge_() (active-fixes-v97.js) vuelve a
   * correr, no encuentra ".nav-badge" (ya no existe) y agrega un badge NUEVO al lado del texto
   * ya fusionado — de ahí "Incidencias3434" en la barra lateral. Ahora el selector solo toca
   * los títulos reales de la pantalla de Importar (#app h2/h3), nunca el menú lateral. */
  var oldRenderImport = window.renderImport; window.renderImport = function () { var result = oldRenderImport.apply(this, arguments); setTimeout(function () { document.querySelectorAll('#app h2,#app h3').forEach(function (el) { el.textContent = el.textContent.replaceAll('IMPORTAR MASIVO', 'IMPORTAR'); }); }, 0); return result; };
  var importBaseApi = window.api;
  async function verifyPendingImport(pendingRows, host) {
    var missing = [], confirmed = [], lookupError = '';
    try {
      var response = await importBaseApi('listDevices'), serverRows = (response && response.data) || [], server = {};
      serverRows.forEach(function (row) { var rid = stockKey(row.imei || row.IMEI || row.imei_original); if (rid) server[rid] = true; });
      pendingRows.forEach(function (row) { var rid = stockKey(row.imei || row.imei_original); (server[rid] ? confirmed : missing).push(rid); });
    } catch (error) { lookupError = error.message || 'No se pudo verificar las hojas'; pendingRows.forEach(function (row) { missing.push(stockKey(row.imei || row.imei_original)); }); }
    var section = document.createElement('section'); section.className = 'v74-import-report';
    section.innerHTML = '<hr><strong>Verificación de lotes sin confirmar</strong><p>' + (lookupError ? 'No se pudo consultar nuevamente Apps Script. Los siguientes IMEI quedan <b>sin confirmar</b>:' : 'De los lotes sin confirmar: <b>' + confirmed.length + '</b> ya aparecen en las hojas y <b>' + missing.length + '</b> no aparecen.') + '</p>';
    if (missing.length) {
      var list = missing.join('\n');
      section.innerHTML += '<p><b>IMEI faltantes/sin confirmar (' + missing.length + '):</b></p><textarea readonly rows="8" style="width:100%;box-sizing:border-box">' + list + '</textarea><button type="button" class="btn secondary" data-download-missing>⬇️ Descargar IMEI faltantes</button>';
      section.querySelector('[data-download-missing]').onclick = function () { var blob = new Blob([list + '\n'], { type: 'text/plain;charset=utf-8' }), url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = 'imei-faltantes-importacion.txt'; a.click(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000); };
    } else if (!lookupError) { section.innerHTML += '<p>✅ No hay IMEI faltantes. El problema fue únicamente la confirmación de respuesta.</p>'; }
    host.appendChild(section);
  }
  window.previewImport = async function (file, module, card) {
    var msg = card && card.querySelector('[data-message]');
    try {
      if (!window.XLSX && window.ensureXlsx) { try { await window.ensureXlsx(); } catch (loadError) {} }
      if (!window.XLSX) throw Error('No se pudo cargar el lector de archivos.');
      var book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false }), sheet = book.Sheets[book.SheetNames[0]], raw = readImportRows(sheet), skippedBlank = raw.skippedBlank || 0, rows = (window.canonicalizeImportRows ? canonicalizeImportRows(raw, module) : raw);
      if (!rows.length) throw Error('El archivo no contiene registros.');
      /* v115: BUG — antes, si UNA sola fila del archivo no traía un IMEI reconocible (columna
       * con un nombre no detectado, celda vacía puntual, etc.), se rechazaba el archivo
       * COMPLETO con "Cada registro debe contener un IMEI válido." — aunque el resto de las
       * filas sí tuvieran su IMEI correcto. Ahora esas filas puntuales se descartan (se
       * informa cuántas y por qué, igual que ya se hace con las filas totalmente vacías) y el
       * resto de filas válidas sí se importa. Solo se rechaza el archivo completo si NINGUNA
       * fila tiene un IMEI reconocible. */
      var skippedNoImei = rows.filter(function (r) { return !stockKey(r.imei || r.imei_original); }).length;
      if (skippedNoImei) rows = rows.filter(function (r) { return !!stockKey(r.imei || r.imei_original); });
      if (!rows.length) throw Error('Ninguna fila del archivo tiene un IMEI reconocible. Revisa que exista una columna de IMEI con un encabezado reconocible (p. ej. "IMEI", "IMEI Original").');
      var drawer = document.createElement('div'); drawer.className = 'drawer'; drawer.innerHTML = '<aside class="drawer-card import-preview-card"><div class="section-head"><h2>📥 VISTA PREVIA — ' + safe(file.name) + '</h2><button class="btn secondary" data-close>✕</button></div><p>Registros detectados: <strong>' + rows.length + '</strong>' + (skippedBlank ? ' · <span class="muted">' + skippedBlank + ' fila' + (skippedBlank === 1 ? '' : 's') + ' vacía' + (skippedBlank === 1 ? '' : 's') + ' del Excel ignorada' + (skippedBlank === 1 ? '' : 's') + ' (sin IMEI ni datos)</span>' : '') + (skippedNoImei ? ' · <span class="muted">' + skippedNoImei + ' fila' + (skippedNoImei === 1 ? '' : 's') + ' ignorada' + (skippedNoImei === 1 ? '' : 's') + ' por no tener un IMEI reconocible</span>' : '') + '</p>' + table(rows.slice(0, 10), previewColumns(rows, module)) + '<progress max="100" value="0" data-progress></progress><div data-status>LISTO PARA IMPORTAR.</div><div data-result></div><div data-detail></div><div class="form-actions"><button class="btn secondary" data-cancel>CANCELAR</button><button class="btn" data-confirm>📥 IMPORTAR</button></div></aside>'; document.body.appendChild(drawer);
      var close = function () { drawer.remove(); }; drawer.querySelector('[data-close]').onclick = close; drawer.querySelector('[data-cancel]').onclick = close;
      /* v106: lotes de 5 filas significaban ~200 llamadas HTTP secuenciales para un archivo de
       * 1000 IMEI, cada una compitiendo contra el timeout de 45s del cliente (api-client.js) —
       * cualquier lote que tardara de más quedaba "sin confirmar" (aunque Apps Script sí
       * terminara de guardarlo del lado del servidor), y con ~200 intentos la probabilidad de
       * que alguno se pasara de 45s era alta. Subir el lote a 60 reduce esas llamadas a ~17
       * para el mismo archivo, bajando proporcionalmente el riesgo de un timeout aislado.
       * v120: pedido del usuario — al terminar, quería VER el detalle de qué se creó y qué se
       * actualizó (no solo el conteo) y cerrar la ventana él mismo, no que el sistema navegara
       * solo al módulo 700ms después (antes no le daba tiempo a leer nada). Ahora:
       *  1) el backend (repository.gs/stock-service.gs/incident-service.gs) devuelve, además
       *     de los conteos, un array "detail" por fila con imei/modelo/responsable-o-cuenta/
       *     estado ("Nuevo"/"Actualizado"), que se acumula aquí en detailAll;
       *  2) se pinta como tabla dentro del mismo drawer (data-detail);
       *  3) ya NO se cierra ni navega solo — el botón CANCELAR pasa a decir CERRAR y el
       *     usuario decide cuándo salir. */
      drawer.querySelector('[data-confirm]').onclick = async function () { var button = this, progress = drawer.querySelector('[data-progress]'), status = drawer.querySelector('[data-status]'), result = drawer.querySelector('[data-result]'), detailHost = drawer.querySelector('[data-detail]'), batchSize = 60, imported = 0, updated = 0, rejected = [], pendingRows = [], detailAll = []; button.disabled = true; for (var start = 0, batchNo = 1; start < rows.length; start += batchSize, batchNo++) { var batch = rows.slice(start, start + batchSize); status.textContent = 'PROCESANDO LOTE ' + batchNo + '...'; try { var response = await api('importRows', { module: module, rows: batch, userId:lduUserId(), batchId: 'imp90-' + Date.now() + '-' + batchNo }); var data = response && response.data || {}; imported += Number(data.imported || data.inserted || 0); updated += Number(data.updated || 0); detailAll = detailAll.concat(data.detail || []); (data.rejectedRows || []).forEach(function (x) { rejected.push({ imei: x.imei || 'IMEI no identificado', reason: x.reason || x.message || 'Dato inválido' }); }); if (!response || response.status !== 'ok') pendingRows = pendingRows.concat(batch); } catch (error) { pendingRows = pendingRows.concat(batch); } progress.value = Math.round(Math.min(start + batch.length, rows.length) * 100 / rows.length); result.textContent = 'Procesados: ' + Math.min(start + batch.length, rows.length) + '/' + rows.length + ' · Nuevos: ' + imported + ' · Actualizados: ' + updated + ' · Rechazados: ' + rejected.length + ' · Sin confirmar: ' + pendingRows.length; } status.textContent = pendingRows.length || rejected.length ? '⚠️ FINALIZADO CON OBSERVACIONES' : '✅ IMPORTACIÓN COMPLETADA'; result.innerHTML = '<strong>RESUMEN:</strong> Procesados: ' + rows.length + ' · Nuevos: ' + imported + ' · Actualizados: ' + updated + ' · Rechazados: ' + rejected.length + ' · Sin confirmar: ' + pendingRows.length + (rejected.length ? '<div class="v37-rejected-list"><strong>Filas rechazadas:</strong><ul>' + rejected.map(function (x) { return '<li>' + safe(x.imei) + ' — ' + safe(x.reason) + '</li>'; }).join('') + '</ul></div>' : ''); if (detailAll.length && detailHost) { var detailCols = ['imei']; ['modelo', 'responsable', 'cuenta'].forEach(function (k) { if (detailAll.some(function (d) { return d[k]; })) detailCols.push(k); }); detailCols.push('estado'); detailHost.innerHTML = '<h3 style="margin-top:14px">📋 Detalle de la importación</h3>' + table(detailAll, detailCols); } button.disabled = false; if (pendingRows.length) await verifyPendingImport(pendingRows, result.parentElement || drawer.querySelector('.drawer-card') || drawer); if (!pendingRows.length && !rejected.length) { var cancelButton = drawer.querySelector('[data-cancel]'); if (cancelButton) cancelButton.textContent = 'CERRAR'; } };
    } catch (error) { if (msg) msg.textContent = 'Error: ' + error.message; else alert(error.message); }
  };
  /* El resumen se construye desde Stock + Inventario para no perder modelos cargados solo en Stock. */
  window.__stockSummaryRows = window.__stockSummaryRows || {};
  window.exportStockSummaryGroup = function (g) { exportRows(window.__stockSummaryRows[g] || [], g, LDU_STOCK_EXPORT_FIELDS); };
  /* v124: pedido del usuario — el botón "🔄 ACTUALIZAR" de este panel llamaba a
   * renderDashboard(), que reconstruye TODA la página (tarjetas generales, secciones
   * "Estados —", Incidencias, Análisis de LDU, etc.), no solo esta tabla. Ahora refresca
   * datos (listDevices/listStock, ya cacheados así que es rápido) y reemplaza únicamente
   * el bloque .stock-summary con una versión nueva de stockSummary(). */
  window.refreshStockSummary = async function () {
    var button = document.querySelector('[data-stock-summary-refresh]');
    if (button) { button.disabled = true; button.textContent = '🔄 Actualizando...'; }
    try {
      var results = await Promise.all([api('listDevices'), api('listStock')]);
      state.devices = results[0].data || [];
      state.stock = results[1].data || [];
      var host = document.querySelector('.stock-summary');
      if (host) host.outerHTML = stockSummary();
    } catch (error) { alert('No se pudo actualizar: ' + error.message); }
    finally { var freshButton = document.querySelector('[data-stock-summary-refresh]'); if (freshButton) { freshButton.disabled = false; freshButton.textContent = '🔄 ACTUALIZAR'; } }
  };
  window.stockSummary = function () { var groups = [['✅ Inventario LDU', 'INVENTARIO', 'inventory'], ['🟦 Modelos Antiguos A', 'A', 'modelA'], ['🟧 Modelos Antiguos B', 'B', 'modelB']]; return '<section class="section stock-summary"><div class="section-head"><h2>📦 RESUMEN DE STOCK POR MODELO</h2><button class="btn secondary" data-stock-summary-refresh onclick="refreshStockSummary()">🔄 ACTUALIZAR</button></div>' + groups.map(function (g) { var devices = (state.devices || []).filter(function (r) { return group(r.modelo) === g[1]; }), stock = (state.stock || []).filter(function (r) { return group(r.modelo) === g[1]; }), models = Array.from(new Set(devices.concat(stock).map(function (r) { return r.modelo; }).filter(Boolean))).sort(), rows = models.map(function (model) { var st = stock.filter(function (r) { return normKey(r.modelo) === normKey(model); }), inv = devices.filter(function (r) { return normKey(r.modelo) === normKey(model); }), by = {}; inv.forEach(function (r) { var k = stockKey(r.imei); if (k) by[k] = r; }); var matched = st.filter(function (r) { return by[stockKey(r.imei)]; }), status = function (r) { var d = by[stockKey(r.imei)] || {}; return normKey(d.estado || d.estado_inventario || r.estado || r.estado_inventario); }, count = function (name) { return matched.filter(function (r) { return status(r) === normKey(name); }).length; }, value = st.reduce(function (sum, r) { var d = by[stockKey(r.imei)] || {}; return sum + moneyValue(d.monto != null && d.monto !== '' ? d.monto : d.valor != null && d.valor !== '' ? d.valor : r.monto != null && r.monto !== '' ? r.monto : r.valor); }, 0); return { modelo: model, stock: st.length, en_inventario: matched.length, activos: count('Activo'), almacen: count('Almacén'), danados: count('Dañado'), reparacion: count('En Reparación'), perdidos: count('Perdido'), baja: count('Baja'), pendiente_devolucion: count('Pendiente Devolución'), devueltos: count('Devuelto'), monto: value, faltante: Math.max(0, st.length - matched.length) }; }), total = rows.reduce(function (a, r) { Object.keys(r).forEach(function (k) { if (k !== 'modelo') a[k] = (a[k] || 0) + moneyValue(r[k]); }); return a; }, { modelo: 'TOTAL' }); window.__stockSummaryRows[g[1]] = stock; return '<div class="stock-group"><div class="stock-group-head"><h3>' + g[0] + '</h3><div><button class="btn secondary" onclick="navigate(\'' + g[2] + '\')">📋 Ver módulo</button><button class="btn secondary" onclick="exportStockSummaryGroup(\'' + g[1] + '\')">📤 Exportar</button></div></div>' + table(rows.concat(total), ['modelo', 'stock', 'en_inventario', 'activos', 'almacen', 'danados', 'reparacion', 'perdidos', 'baja', 'pendiente_devolucion', 'devueltos', 'monto', 'faltante']) + '</div>'; }).join('') + '</section>'; };
  /* v108: BUG — esta función marcaba cada fila de Stock sin dispositivo asociado con
   * "__noStock: true", pero active-fixes-v98.js usa EXACTAMENTE el mismo nombre de campo
   * ("__noStock") con el significado OPUESTO: ahí marca un DISPOSITIVO sin Stock asociado
   * (para pintar "IMEI NO VIVO" en la pestaña de Stock). Como state.stock pasa por esta
   * función en cada listStock/listDevices, toda fila real de Stock sin dispositivo quedaba
   * con "__noStock=true" con el sentido de v90, y renderStock98 (v98) leía ese mismo campo
   * creyendo que significaba "es un dispositivo huérfano" — así que la mostraba como
   * "IMEI NO VIVO" en vez de "NO EN INVENTARIO". Renombrado a "__sinDispositivo" para que
   * ya no choque con el campo de v98. */
  var baseApi = window.api; function reconcileSafe() { var stock = {}, devices = {}; (state.stock || []).forEach(function (r) { var k = stockKey(r.imei); if (k) stock[k] = true; }); (state.devices || []).forEach(function (r) { var k = stockKey(r.imei); if (k) devices[k] = true; }); state.devices = (state.devices || []).map(function (r) { return Object.assign({}, r, { en_inventario: devices[stockKey(r.imei)] && stock[stockKey(r.imei)] ? 'SI' : 'IMEI NO VIVO' }); }); state.stock = (state.stock || []).map(function (r) { return Object.assign({}, r, { en_inventario: devices[stockKey(r.imei)] ? 'EN INVENTARIO' : 'NO EN INVENTARIO', __sinDispositivo: !devices[stockKey(r.imei)] }); }); }
  window.api = async function (action, payload) { var result = await baseApi(action, payload); if (result && result.status === 'ok' && (action === 'listDevices' || action === 'listStock')) { if (action === 'listDevices') state.devices = result.data || []; else state.stock = result.data || []; reconcileSafe(); result.data = action === 'listDevices' ? state.devices : state.stock; } return result; };
  var clickableCard = function (label, value, stateName) { return '<article class="metric metric-clickable" data-state-filter="' + safe(stateName) + '"><strong>' + safe(String(value)) + '</strong><span>' + safe(label) + '</span></article>'; };
  window.goToStateFilter = function (stateName) { window.__pendingStateFilter = stateName; navigate('inventory'); var tries = 0, timer = setInterval(function () { tries++; var select = document.querySelector('#app select[id$="-estado"]') || document.querySelector('#app select[id$="-d-estado"]') || document.querySelector('#estado'); var isRealElement = select && typeof select.dispatchEvent === 'function'; if (isRealElement && window.__pendingStateFilter) { select.value = window.__pendingStateFilter; select.dispatchEvent(new Event('input')); select.dispatchEvent(new Event('change')); window.__pendingStateFilter = null; clearInterval(timer); } else if (tries > 40) { clearInterval(timer); window.__pendingStateFilter = null; } }, 100); };
  if (!document.body.dataset.stateFilterBound) { document.body.dataset.stateFilterBound = '1'; document.addEventListener('click', function (event) { var el = event.target.closest && event.target.closest('[data-state-filter]'); if (el) window.goToStateFilter(el.dataset.stateFilter); }); }
  /* v107: se quitó la tarjeta "📵 TOTAL IMEI NO VIVO" de aquí — pedido del usuario, porque esa
   * cifra ya se ve en su propia sección del Dashboard ("📈 Estados — IMEI NO VIVO",
   * js/ldu-v107-imei-no-vivo.js) y repetirla en el resumen general y en cada sección "Estados
   * — …"/módulo (Inventario LDU, Modelos A, Modelos B — todos comparten esta misma función)
   * ya no aporta, ahora que esos IMEI viven físicamente en su propia hoja y no en estas tres. */
  window.overviewCards = function (t) { return '<div class="cards dashboard-overview">' + card('📦 TOTAL STOCK', t.stock) + card('✅ TOTAL ACTIVOS', t.act) + card('🏬 TOTAL EN ALMACÉN', t.alm) + clickableCard('🛠️ TOTAL DAÑADOS', t.dan, 'Dañado') + clickableCard('🔧 TOTAL EN REPARACIÓN', t.rep, 'En Reparación') + clickableCard('🔎 TOTAL PERDIDOS', t.per, 'Perdido') + clickableCard('⛔ TOTAL EN BAJA', t.baja, 'Baja') + clickableCard('📦 PENDIENTE DE DEVOLUCIÓN', t.pdev, 'Pendiente Devolución') + clickableCard('↩️ TOTAL DEVUELTOS', t.dev, 'Devuelto') + card('⚠️ TOTAL FALTANTE', t.falt) + card('🚫 TOTAL IMEI NO INVENTARIO', t.noInv) + card('💰 VALOR TOTAL', window.money(t.valor)) + '</div>'; };
  var previousStock = window.renderStock; window.renderStock = async function () { try { await api('listDevices'); } catch (_) {} var result = await previousStock.apply(this, arguments); var by = {}; (state.devices || []).forEach(function (r) { var k = stockKey(r.imei); if (k) by[k] = r; }); document.querySelectorAll('[data-stock-imei]').forEach(function (button) { var row = button.closest('tr'), d = by[stockKey(button.dataset.stockImei)], status = d && (d.estado || d.estado_inventario); if (row && row.cells[7] && status) row.cells[7].innerHTML = badge(status); }); var filter = document.querySelector('#stock-state'); if (filter && filter.options[0]) filter.options[0].textContent = 'ESTADO'; return result; };
  window.money = function (value) { var n = moneyValue(value); return 'S/ ' + new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n); };
  window.profile = function () { var raw = sessionStorage.getItem('ldu-session') || localStorage.getItem('lduUser') || localStorage.getItem('currentUser') || '{}', user = {}; try { user = JSON.parse(raw); } catch (_) {} user = user.data || user; var role = user.role || user.rol || 'INVITADO', name = user.name || user.nombre || user.username || user.usuario || ''; var footer = document.querySelector('.sidebar-footer'); if (!footer) return; footer.innerHTML = '<div class="sidebar-profile"><b>👤 ' + safe(String(role).toUpperCase()) + '</b>' + (name ? '<small>' + safe(String(name).toUpperCase()) + '</small>' : '') + '</div><div>VERSIÓN MODULAR 1.0</div>'; };
  document.addEventListener('DOMContentLoaded', window.profile); setTimeout(window.profile, 350); setTimeout(window.profile, 1300);
  function refreshIncidentMoney() { var value = (state.incidents || []).reduce(function (sum, row) { return sum + moneyValue(row.valor != null && row.valor !== '' ? row.valor : row.monto); }, 0), formatted = window.money(value), roots = document.querySelectorAll('.dashboard-incidents,.incidents-screen'); roots.forEach(function (root) { root.querySelectorAll('.metric').forEach(function (metric) { var label = normKey(metric.textContent); if (label.includes('VALOR TOTAL') || label.includes('MONTO TOTAL')) { var strong = metric.querySelector('strong'); if (strong) strong.textContent = formatted; } }); }); }
  var baseIncidents = window.renderIncidents; window.renderIncidents = async function () { var result = await baseIncidents.apply(this, arguments); setTimeout(refreshIncidentMoney, 0); return result; };
  var baseDashboard = window.renderDashboard; window.renderDashboard = async function () { var result = await baseDashboard.apply(this, arguments); setTimeout(refreshIncidentMoney, 0); return result; };
  /* v102: esta tarjeta reemplazaba TODO el contenido de #v36-hcards, incluida la tarjeta de
   * IMEI que sí armaba el renderHistory base (window.__historyRows[0].imei) — por eso el
   * IMEI buscado desaparecía de las tarjetas. También le faltaban los campos propios de un
   * evento de Incidencia (estado_proceso/modalidad/doc_autorizacion), que sí existen en la
   * fila de LDU_Historial pero no estaban en esta lista de tarjetas. Ahora incluye IMEI
   * primero y cae a estado_proceso/valor cuando el evento es de Incidencias. */
  /* v113: BUG — "first" tomaba rows[0] (el evento MÁS VIEJO del historial, ya que
   * LDU_Historial devuelve las filas en el orden de la hoja = orden de inserción, más
   * antiguo primero), así que las tarjetas de arriba mostraban el estado/datos del PRIMER
   * evento registrado para ese IMEI, no el estado actual — de ahí "SIN ESTADO" en las
   * tarjetas aunque la tabla de abajo sí mostrara un estado real en filas más recientes.
   * Ahora usa el ÚLTIMO evento (el más reciente). También se agrega estado_inventario como
   * alias de estado, igual que se hace en el resto del sistema. */
  var baseHistoryCards = window.renderHistory; window.renderHistory = async function () { var result = await baseHistoryCards.apply(this, arguments), input = document.querySelector('#v36-hq'), rows = window.__historyRows || [], first = rows[rows.length - 1]; if (input && !input.value && state.historyImei) { input.value = state.historyImei; input.dispatchEvent(new Event('input')); return result; } if (first) { var fields = [['📱 IMEI', 'imei'], ['📱 MODELO', 'modelo'], ['👤 RESPONSABLE', 'responsable'], ['🪪 DNI', 'dni'], ['💼 CARGO', 'cargo'], ['📊 TIPO', 'tipo'], ['👤 SUPERVISOR', 'supervisor'], ['📍 ZONA', 'zona'], ['🏢 CUENTA', 'cuenta'], ['🗺️ DEPARTAMENTO', 'departamento'], ['🏙️ CIUDAD', 'ciudad'], ['🏪 TIENDA', 'tienda'], ['📈 ESTADO', 'estado'], ['📋 MODALIDAD', 'modalidad'], ['📄 DOC. AUTORIZACIÓN', 'doc_autorizacion'], ['💰 MONTO S/', 'monto']]; var host = document.querySelector('#v36-hcards'); if (host) host.innerHTML = '<div class="cards compact v36-history-cards">' + fields.map(function (item) { if (item[1] === 'monto') return card(item[0], window.money(moneyValue(first.monto != null && first.monto !== '' ? first.monto : first.valor))); if (item[1] === 'estado') return card(item[0], first.estado || first.estado_proceso || first.estado_inventario || ''); return card(item[0], displayImportValue(first[item[1]], item[1])); }).join('') + '</div>'; } return result; };
}());

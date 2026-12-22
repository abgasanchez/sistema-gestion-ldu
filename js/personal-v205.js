/* v205: Importar Masivo → dos tarjetas nuevas: "Datos de personal" (DNI · NOMBRE COMPLETO · CARGO) y "Cobertura" (N° LÍNEA · RESPONSABLE ·
 * DNI · CARGO · TIPO · SUPERVISOR · ZONA · CUENTA · DEPARTAMENTO · CIUDAD · CANAL · TIENDA). Buscan a la persona por DNI (o N° línea / nombre
 * exacto si la fila no tiene DNI) y corrigen sus datos en Inventario, Modelos A y B, IMEI NO VIVO e Incidencias (backend: personal-service.gs).
 * Flujo: 1) elegir archivo → 2) "Revisar vista previa" (no guarda nada: cambios, conflictos y DNI sin registros) → 3) "Aplicar cambios",
 * con respaldo previo en Drive (casilla marcada por defecto). Solo Administrador. El Excel manda; una celda vacía no borra lo registrado. */
(function () {
  'use strict';
  var prev = window.renderImport;
  if (typeof prev !== 'function') return;
  var KINDS = {
    personal: { title: '👤 Datos de personal', cols: 'DNI · NOMBRE COMPLETO · CARGO', fields: ['dni', 'nombre_completo', 'cargo'] },
    cobertura: { title: '📡 Cobertura', cols: 'N° LÍNEA · NOMBRE COMPLETO · DNI · CARGO · TIPO · SUPERVISOR · ZONA · CUENTA · DEPARTAMENTO · CIUDAD · CANAL · TIENDA', fields: ['n_linea', 'nombre_completo', 'dni', 'cargo', 'tipo', 'supervisor', 'zona', 'cuenta', 'departamento', 'ciudad', 'canal', 'tienda'] }
  };
  var ALIAS = {
    nombrecompleto: 'nombre_completo', nombres: 'nombre_completo', nombre: 'nombre_completo', apellidosynombres: 'nombre_completo', responsable: 'nombre_completo', colaborador: 'nombre_completo', asesor: 'nombre_completo',
    dni: 'dni', documento: 'dni', ndni: 'dni', docidentidad: 'dni',
    nlinea: 'n_linea', numerolinea: 'n_linea', numlinea: 'n_linea', linea: 'n_linea', nlineas: 'n_linea', celular: 'n_linea', telefono: 'n_linea', numero: 'n_linea',
    cargo: 'cargo', tipo: 'tipo', supervisor: 'supervisor', zona: 'zona', cuenta: 'cuenta', departamento: 'departamento', ciudad: 'ciudad', canal: 'canal', tienda: 'tienda'
  };
  var headKey = function (h) { return String(h == null ? '' : h).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
  function role() { try { var s = JSON.parse(sessionStorage.getItem('ldu-session') || '{}'); s = s.data || s; return String(s.rol || s.role || '').trim(); } catch (e) { return ''; } }
  function isAdmin() { return (window.LDU_CONFIG && window.LDU_CONFIG.DEMO_MODE) || role() === 'Administrador'; }
  function esc(v) { return typeof safe === 'function' ? safe(v) : String(v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  async function readRows(file, kind) {
    if (!window.XLSX && window.ensureXlsx) await window.ensureXlsx();
    var book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, raw: false });
    var raw = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { defval: '', raw: false });
    if (!raw.length) throw new Error('El archivo no contiene registros.');
    var allowed = KINDS[kind].fields, map = {}, ignored = [];
    Object.keys(raw[0]).forEach(function (h) { var k = ALIAS[headKey(h)]; if (k && allowed.indexOf(k) >= 0 && !Object.prototype.hasOwnProperty.call(map, k)) map[k] = h; else if (String(h).trim()) ignored.push(h); });
    if (!map.dni && !map.n_linea && !map.nombre_completo) throw new Error('No encontré columnas válidas. Esta tarjeta espera: ' + KINDS[kind].cols + '.');
    var rows = raw.map(function (r) { var o = {}; Object.keys(map).forEach(function (k) { o[k] = r[map[k]] == null ? '' : String(r[map[k]]).trim(); }); return o; })
      .filter(function (o) { return Object.keys(o).some(function (k) { return o[k] !== ''; }); });
    if (!rows.length) throw new Error('El archivo no tiene filas con datos.');
    return { rows: rows, found: Object.keys(map), ignored: ignored };
  }

  function openReport(kind, file, parsed, res) {
    var drawer = document.createElement('div'); drawer.className = 'drawer';
    drawer.innerHTML = '<aside class="drawer-card" style="width:min(820px,100%)"><div class="section-head"><h2>' + esc(KINDS[kind].title) + ' — vista previa</h2><button class="btn secondary" data-x>✕</button></div>'
      + '<textarea class="input" readonly spellcheck="false" data-text style="width:100%;box-sizing:border-box;height:calc(100vh - 250px);font-family:Consolas,monospace;font-size:12px;line-height:1.5;white-space:pre-wrap"></textarea>'
      + '<label style="display:flex;gap:8px;align-items:center;margin:10px 0 0"><input type="checkbox" data-backup checked> 💾 Respaldar en Google Drive antes de aplicar (recomendado)</label>'
      + '<div class="form-actions"><span class="muted" data-msg style="margin-right:auto"></span><button class="btn secondary" data-close>Cerrar</button><button class="btn secondary" data-copy>📋 Copiar</button><button class="btn" data-apply>✅ Aplicar cambios</button></div></aside>';
    document.body.appendChild(drawer);
    var ta = drawer.querySelector('[data-text]'), msg = drawer.querySelector('[data-msg]'), apply = drawer.querySelector('[data-apply]');
    var head = 'Archivo: ' + file.name + ' · columnas usadas: ' + parsed.found.join(', ') + (parsed.ignored.length ? ' · ignoradas: ' + parsed.ignored.join(', ') : '') + '\n\n';
    ta.value = head + (res.report || '');
    if (!res.changes) apply.style.display = 'none';
    var close = function () { drawer.remove(); };
    drawer.querySelector('[data-x]').onclick = close; drawer.querySelector('[data-close]').onclick = close;
    drawer.querySelector('[data-copy]').onclick = function () {
      ta.focus(); ta.select();
      var ok = function (v) { msg.textContent = v ? '✅ Copiado al portapapeles' : 'Selecciona el texto (Ctrl+A) y copia con Ctrl+C'; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(function () { ok(true); }, function () { try { ok(document.execCommand('copy')); } catch (e) { ok(false); } });
      else { try { ok(document.execCommand('copy')); } catch (e) { ok(false); } }
    };
    apply.onclick = async function () {
      var backup = drawer.querySelector('[data-backup]').checked;
      if (!confirm('Se corregirán ' + res.changes + ' campo(s) en ' + res.rows + ' fila(s).' + (backup ? '\nAntes se creará un respaldo en tu Google Drive.' : '\n⚠️ SIN respaldo previo.') + '\n\n¿Aplicar los cambios?')) return;
      apply.disabled = true; msg.textContent = '⏳ Aplicando… puede tardar un minuto.';
      try {
        var r = await api('applyPersonal', { rows: parsed.rows, kind: kind, backup: backup, userId: typeof lduUserId === 'function' ? lduUserId() : '' });
        if (!r || r.status !== 'ok') throw new Error((r && r.message) || 'No se pudo aplicar.');
        ta.value = head + (r.data && r.data.report || '');
        apply.style.display = 'none'; msg.textContent = '✅ Listo. Se refrescan las pantallas.';
        try { if (typeof state !== 'undefined') { state.devices = null; state.stock = null; } if (window.lduInvalidateSnapshot) window.lduInvalidateSnapshot(); document.dispatchEvent(new Event('ldu-data-changed')); } catch (e) {}
        try { if (window.getLduSnapshot) await window.getLduSnapshot(true); } catch (e) {}
      } catch (e) { apply.disabled = false; msg.textContent = '❌ ' + (e.message || e); alert('No se pudo aplicar: ' + (e.message || e)); }
    };
  }

  function addCard(grid, kind) {
    if (grid.querySelector('[data-pimport="' + kind + '"]')) return;
    var card = document.createElement('article'); card.className = 'import-card'; card.setAttribute('data-pimport', kind);
    card.innerHTML = '<h3>' + esc(KINDS[kind].title) + '</h3><p class="muted ldu-cols-hint" style="font-size:11px;margin:4px 0 8px">Columnas: ' + esc(KINDS[kind].cols) + '</p>'
      + '<input type="file" accept=".csv,.xlsx,.xls" data-pfile="' + kind + '"><button class="btn" data-ppreview="' + kind + '" disabled>👁️ Revisar vista previa</button><div class="import-message" data-pmsg></div>';
    grid.appendChild(card);
    var input = card.querySelector('input'), btn = card.querySelector('button'), msg = card.querySelector('[data-pmsg]');
    input.onchange = function () { btn.disabled = !input.files.length; msg.textContent = ''; };
    btn.onclick = async function () {
      var file = input.files[0]; if (!file) return;
      btn.disabled = true; msg.textContent = '⏳ Leyendo archivo y calculando cambios…';
      try {
        var parsed = await readRows(file, kind);
        var r = await api('previewPersonal', { rows: parsed.rows, kind: kind, userId: typeof lduUserId === 'function' ? lduUserId() : '' });
        if (!r || r.status !== 'ok') throw new Error((r && r.message) || 'No se pudo calcular la vista previa.');
        msg.textContent = '';
        openReport(kind, file, parsed, r.data || {});
      } catch (e) { msg.textContent = '❌ ' + (e.message || e); }
      finally { btn.disabled = !input.files.length; }
    };
  }

  window.renderImport = renderImport = function () {
    var out = prev.apply(this, arguments);
    try {
      var grid = document.querySelector('#app .import-grid');
      if (grid && isAdmin()) { addCard(grid, 'personal'); addCard(grid, 'cobertura'); }
    } catch (e) {}
    return out;
  };
}());

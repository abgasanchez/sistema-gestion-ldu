/* Capa final de estabilidad. Se carga después de las capas históricas para
 * evitar que una implementación antigua vuelva a tomar el control. */
/* v49: paginación estandarizada — antes cada módulo con tabla (Stock, Incidencias,
 * Inventario/Modelos A/B, Eliminar...) tenía su propio HTML/clases de paginación (algunos
 * "Mostrando X–Y de Z" con botones ‹›, otros "Página X de Y" solo, con marcado distinto en
 * cada caso), así que se veían y se comportaban distinto de un módulo a otro. Este es el
 * único paginador del sistema; los módulos abajo (active-fixes-v98.js, final-v23.js,
 * eliminar-v30.js) llaman a window.lduRenderPager en vez de armar su propio HTML. */
window.lduRenderPager = function (host, page, totalItems, pageSize, onChange) {
  if (!host) return;
  var pages = Math.max(1, Math.ceil(totalItems / pageSize));
  page = Math.min(Math.max(1, page), pages);
  var start = totalItems ? (page - 1) * pageSize + 1 : 0, end = Math.min(page * pageSize, totalItems);
  host.className = 'ldu-pager';
  host.innerHTML = '<span class="ldu-pager-info">Mostrando ' + start + '–' + end + ' de ' + totalItems + '</span><div class="ldu-pager-controls"><button type="button" class="btn secondary" data-ldu-pager="prev"' + (page <= 1 ? ' disabled' : '') + '>‹ Anterior</button><span class="ldu-pager-page">Página ' + page + ' de ' + pages + '</span><button type="button" class="btn secondary" data-ldu-pager="next"' + (page >= pages ? ' disabled' : '') + '>Siguiente ›</button></div>';
  var prev = host.querySelector('[data-ldu-pager="prev"]'), next = host.querySelector('[data-ldu-pager="next"]');
  if (prev) prev.onclick = function () { if (page > 1) onChange(page - 1); };
  if (next) next.onclick = function () { if (page < pages) onChange(page + 1); };
};
(function () {
  const readActions = new Set(['health', 'listDevices', 'listIncidents', 'listStock', 'listHistory', 'listUsers', 'listNotifications', 'listDeleted']);
  const pending = new Map();
  const cache = new Map();
  const cacheTtl = 15000;
  const baseApi = window.api;

  function requestKey(action, payload) {
    return action + '|' + JSON.stringify(payload || {}, Object.keys(payload || {}).sort());
  }

  /* v182: al iniciar/cerrar sesión se descarta lo guardado (una lectura que falló por sesión vencida no debe servirse de nuevo). */
  document.addEventListener('ldu:session-changed', function () { cache.clear(); pending.clear(); });
  window.api = api = async function (action, payload) {
    const key = requestKey(action, payload);
    if (readActions.has(action)) {
      const hit = cache.get(key);
      if (hit && hit.expires > Date.now()) return hit.value;
      if (pending.has(key)) return pending.get(key);
    }
    const request = Promise.resolve().then(() => baseApi(action, payload)).then(function (result) {
      if (readActions.has(action)) { if (result && result.status === 'ok') cache.set(key, { value: result, expires: Date.now() + cacheTtl }); }
      else cache.clear();
      return result;
    }).finally(function () { pending.delete(key); });
    if (readActions.has(action)) pending.set(key, request);
    return request;
  };

  function normalize(value) {
    return String(value == null ? '' : value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  }
  function imei(row) { return normalize(row && (row.imei || row.imei_original)).replace(/\D/g, ''); }
  function mergeInto(target, source) {
    Object.keys(source || {}).forEach(function (key) {
      if (source[key] !== undefined && source[key] !== null && source[key] !== '' && (target[key] === undefined || target[key] === null || target[key] === '')) target[key] = source[key];
    });
    if (!target.responsable && target.nombre) target.responsable = target.nombre;
    if (!target.nombre && target.responsable) target.nombre = target.responsable;
    if (!target.dni && source && source.DNI) target.dni = source.DNI;
    return target;
  }

  /* v102: BUG — un mismo IMEI que existe a la vez en Stock y en Incidencias (el caso normal:
   * el equipo sigue en Stock y además tiene una incidencia registrada) se estaba colapsando
   * en UNA sola fila, indexada solo por IMEI. Como los dispositivos se agregan antes que
   * Stock y Stock antes que Incidencias, esa fila única se quedaba con "modulo":"Stock" (el
   * primero en llegar) para siempre — la incidencia SÍ se fusionaba dentro de esa fila (rellenando
   * campos vacíos), pero como fila quedaba invisible: filtrar por "Incidencias" no la
   * encontraba (su modulo decía "Stock"), y sus campos propios (tipo, modalidad,
   * fecha_incidente, imei_nuevo, doc_autorizacion, documentos_adjuntos) no estaban en la
   * lista de columnas de todos modos. Ahora se indexa por IMEI+módulo, así que un IMEI con
   * historial en varios módulos aparece como una fila POR módulo (como Buscador ya lo hace
   * para IMEIs que solo viven en un módulo) — cada una con sus propios campos completos. */
  function canonicalRows(deviceRows, stockRows, incidentRows) {
    const byKey = new Map(), loose = [];
    /* v110: una fila de Stock casi nunca trae su propio "estado" (ese dato vive en el
     * dispositivo asociado, no en Stock — mismo motivo por el que se corrigió antes el
     * desplegable de Estado en el módulo Stock, active-fixes-v98.js). El Buscador armaba la
     * fila "Stock" de un IMEI sin cruzarla con su dispositivo, así que aunque el dispositivo
     * estuviera "Activo", la fila de Stock de ese mismo IMEI se veía "Sin estado" — dos filas
     * del mismo IMEI mostrando información contradictoria. Se arma aquí un mapa IMEI→estado
     * del dispositivo para completar el estado de la fila de Stock cuando ella misma no trae
     * uno. */
    const deviceStateByImei = new Map();
    (deviceRows || []).forEach(function (row) { var id = String(row.imei || '').replace(/\D/g, ''); if (id && row.estado) deviceStateByImei.set(id, row.estado); });
    function add(row, module) {
      const copy = Object.assign({}, row, { modulo: row.modulo || module, imei: row.imei || row.imei_original || '' });
      /* Una fila de Incidencias no tiene n_linea/monto/estado propios (tiene imei_nuevo/
       * valor/estado_proceso) — se rellenan aquí las columnas genéricas que ya usa el resto
       * del sistema (mismo criterio que loadUnified() en app.js) para no tener que duplicar
       * columnas "N° Línea" y "IMEI Nuevo" una al lado de la otra en Buscador/Notificaciones. */
      if (copy.n_linea === undefined || copy.n_linea === '') copy.n_linea = copy.imei_nuevo || '';
      if (copy.fecha_asignacion === undefined || copy.fecha_asignacion === '') copy.fecha_asignacion = copy.fecha_incidente || '';
      if (copy.monto === undefined || copy.monto === '') copy.monto = copy.valor !== undefined ? copy.valor : copy.monto;
      if (copy.estado === undefined || copy.estado === '') copy.estado = copy.estado_proceso || '';
      if ((copy.estado === undefined || copy.estado === '') && module === 'Stock') copy.estado = deviceStateByImei.get(String(copy.imei || '').replace(/\D/g, '')) || '';
      const id = imei(copy);
      if (!id) { loose.push(copy); return; }
      const key = id + '|' + (copy.modulo || module);
      if (!byKey.has(key)) byKey.set(key, copy);
      else mergeInto(byKey.get(key), copy);
    }
    (deviceRows || []).forEach(function (row) { add(row, groupFor(row.modelo) === 'A' ? 'Modelos Ant. A' : groupFor(row.modelo) === 'B' ? 'Modelos Ant. B' : 'Inventario LDU'); });
    (stockRows || []).forEach(function (row) { add(row, 'Stock'); });
    (incidentRows || []).forEach(function (row) { add(row, 'Incidencias'); });
    return Array.from(byKey.values()).concat(loose);
  }

  function cardValue(row, key) {
    const value = row[key];
    if (key === 'monto') return typeof amount === 'function' ? amount(value) : (value || '—');
    if (key === 'estado') return typeof badge === 'function' ? badge(value || row.estado_proceso) : (value || row.estado_proceso || '—');
    if (typeof formatVisibleValue === 'function' && value != null && value !== '') return esc(formatVisibleValue(value, key));
    return esc(value == null || value === '' ? '—' : value);
  }

  window.renderSearch = renderSearch = async function () {
    loading('Cargando Buscador...');
    try {
      const response = await Promise.all([api('listDevices'), api('listStock'), api('listIncidents')]);
      const rows = canonicalRows(response[0].data, response[1].data, response[2].data);
      const fields = ['modulo', 'imei', 'marca', 'modelo', 'n_linea', 'responsable', 'dni', 'cargo', 'tipo', 'modalidad', 'supervisor', 'zona', 'cuenta', 'departamento', 'ciudad', 'tienda', 'tipo_uso', 'fecha_asignacion', 'fecha_ingreso', 'monto', 'estado', 'doc_autorizacion', 'documentos_adjuntos', 'en_inventario', 'estado_inventario', 'guia', 'observaciones'];
      const cardFields = [['📱 IMEI', 'imei'], ['📱 MODELO', 'modelo'], ['📦 MÓDULO', 'modulo'], ['📊 ESTADO', 'estado'], ['📦 INVENTARIO', 'en_inventario'], ['👤 RESPONSABLE', 'responsable'], ['🪪 DNI', 'dni'], ['👤 SUPERVISOR', 'supervisor'], ['📍 ZONA', 'zona'], ['🏢 CUENTA', 'cuenta'], ['🗺️ DEPARTAMENTO', 'departamento'], ['🏙️ CIUDAD', 'ciudad'], ['🏪 TIENDA', 'tienda'], ['📅 FECHA ASIGNACIÓN', 'fecha_asignacion'], ['📋 MODALIDAD', 'modalidad'], ['📄 DOC. AUTORIZACIÓN', 'doc_autorizacion'], ['💰 MONTO S/', 'monto']];
      document.querySelector('#app').innerHTML = '<section class="section v36-search"><div class="section-head"><h2>🔎 Buscador</h2><button class="btn secondary" id="v36-refresh">🔄 Actualizar</button></div><div class="section-body"><div class="toolbar"><input id="v36-q" class="input search-field" placeholder="🔍 Buscar IMEI, DNI, nombre, modelo..."><select id="v36-module" class="select"><option value="">Todos los módulos</option><option>Inventario LDU</option><option>Modelos Ant. A</option><option>Modelos Ant. B</option><option>Stock</option><option>Incidencias</option></select></div></div><div id="v36-cards"></div><div id="v36-results"><div class="empty">Escribe un término para buscar.</div></div></section>';
      let sequence = 0;
      const draw = function () {
        const current = ++sequence, query = normalize(document.querySelector('#v36-q').value), module = document.querySelector('#v36-module').value;
        const out = query ? rows.filter(function (row) { return (!module || row.modulo === module) && Object.keys(row).some(function (key) { return key.charAt(0) !== '_' && normalize(row[key]).indexOf(query) >= 0; }); }) : [];
        /* v110: BUG — la tarjeta detallada (17 campos: IMEI/RESPONSABLE/DNI/etc.) solo se
         * mostraba cuando la búsqueda ERA un IMEI completo de 10+ dígitos que matcheaba
         * exacto. Buscar por DNI, nombre, N° de línea, etc. — aunque encontrara un único IMEI
         * inequívoco — siempre caía al resumen genérico (Registros encontrados/Monto total/
         * Criterio), con menos información que buscar por IMEI para el MISMO registro. Ahora
         * el criterio es "todos los resultados son el mismo IMEI" (un IMEI real puede
         * aparecer en más de una fila — Inventario + Stock, por ejemplo — y eso sigue siendo
         * "un solo resultado" desde el punto de vista del usuario); con más de un IMEI
         * distinto se sigue mostrando el resumen, que ahí sí tiene más sentido que el detalle
         * de un registro arbitrario. */
        const distinctImeis = new Set(out.map(function (row) { return String(row.imei || '').replace(/\D/g, ''); }).filter(Boolean));
        const singleMatch = out.length > 0 && distinctImeis.size === 1;
        window.__searchRows = out;
        if (current !== sequence) return;
        document.querySelector('#v36-results').innerHTML = query ? (out.length ? table(out, fields) : '<div class="empty">Sin resultados.</div>') : '<div class="empty">Escribe un término para buscar.</div>';
        document.querySelector('#v36-cards').innerHTML = singleMatch ? '<div class="cards compact v36-card-grid">' + cardFields.map(function (field) { return '<div class="metric"><strong>' + cardValue(out[0], field[1]) + '</strong><span>' + field[0] + '</span></div>'; }).join('') + '</div>' : (out.length ? '<div class="cards compact v36-search-summary"><div class="metric"><strong>' + out.length + '</strong><span>📊 REGISTROS ENCONTRADOS</span></div><div class="metric"><strong>' + cardValue({ monto: out.reduce(function (sum, row) { return sum + Number(row.monto || row.valor || 0); }, 0) }, 'monto') + '</strong><span>💰 MONTO TOTAL</span></div><div class="metric"><strong>' + (query || '—') + '</strong><span>🔎 CRITERIO DE BÚSQUEDA</span></div></div>' : '');
      };
      document.querySelector('#v36-q').oninput = draw;
      document.querySelector('#v36-module').onchange = draw;
      document.querySelector('#v36-refresh').onclick = renderSearch;
      draw();
    } catch (error) { errorView('No se pudo cargar Buscador', error, 'renderSearch'); }
  };

  window.renderUsers = renderUsers = async function () {
    document.querySelector('#app').innerHTML = '<section class="section"><div class="section-head"><h2>👥 Usuarios</h2><div class="toolbar"><button class="btn secondary" id="v36-users-refresh">🔄 Actualizar</button><button class="btn" id="v36-new-user">＋ Nuevo Usuario</button></div></div><div id="users-results"><div class="loading">Cargando usuarios...</div></div></section>';
    document.querySelector('#v36-users-refresh').onclick = renderUsers;
    document.querySelector('#v36-new-user').onclick = openUserForm;
    try {
      /* v107: listUsers está en LDU_ACTION_ROLES_ (api.gs) — a diferencia de listDevices/
       * listStock/listIncidents, SÍ exige rol (Administrador), y _lduCheckPermission_
       * necesita userId para poder resolver ese rol. Esta llamada nunca mandó userId, así
       * que el backend respondía {status:'error', message:'No se pudo verificar tu
       * usuario...'} — un error "normal" (no una excepción), así que el catch de abajo
       * nunca lo atrapaba: rows quedaba en [] y la tabla se veía vacía sin ningún aviso. */
      const result = await api('listUsers', { userId: lduUserId() });
      if (result.status !== 'ok') throw new Error(result.message || 'No se pudo cargar Usuarios.');
      const rows = result.data || [];
      document.querySelector('#users-results').innerHTML = '<div class="table-wrap"><table><thead><tr><th>ID</th><th>USUARIO</th><th>NOMBRE</th><th>ROL</th><th>CORREO</th><th>ESTADO</th><th>ACCIONES</th></tr></thead><tbody>' + rows.map((user, index) => '<tr><td>' + safe(user.id_usuario) + '</td><td>' + safe(user.usuario) + '</td><td>' + safe(user.nombre) + '</td><td>' + safe(user.rol) + '</td><td>' + safe(user.correo) + '</td><td>' + badge(user.activo === false || String(user.activo).toLowerCase() === 'no' ? 'Inactivo' : 'Activo') + '</td><td class="row-actions"><button type="button" class="btn secondary" data-v36-user="edit" data-index="' + index + '">✏️ Editar</button><button type="button" class="btn secondary" data-v36-user="toggle" data-index="' + index + '">⏻ Estado</button><button type="button" class="btn danger" data-v36-user="delete" data-index="' + index + '">🗑️ Eliminar</button></td></tr>').join('') + '</tbody></table></div>';
      document.querySelectorAll('[data-v36-user]').forEach(button => button.onclick = async function () { const user = rows[Number(button.dataset.index)]; if (!user) return; if (button.dataset.v36User === 'edit') return openUserEditor(user); if (button.dataset.v36User === 'toggle') { button.disabled = true; await api('updateUser', { userId: lduUserId(), user: { id_usuario: user.id_usuario, activo: (user.activo === true || ['sí','si','true'].includes(String(user.activo).toLowerCase())) ? 'No' : 'Sí' } }); return renderUsers(); } if (button.dataset.v36User === 'delete' && confirm('¿Eliminar este usuario? Esta acción quedará registrada.')) { button.disabled = true; await api('deleteUser', { userId: lduUserId(), userIdTarget: user.id_usuario }); return renderUsers(); } });
    } catch (error) { errorView('No se pudo cargar Usuarios', error, 'renderUsers'); }
  };

  function openUserEditor(user) {
    const drawer = document.createElement('div'); drawer.className = 'drawer';
    drawer.innerHTML = '<aside class="drawer-card"><div class="section-head"><h2>✏️ Editar usuario</h2><button type="button" class="btn secondary" data-v36-close>✕</button></div><form class="device-form">' + field('Usuario *', 'usuario', 'text', user.usuario || '', 'required') + field('Nombre completo', 'nombre', 'text', user.nombre || '') + field('Nueva contraseña', 'password', 'password', '', 'minlength="4"') + selectField('Rol', 'rol', ['Consulta', 'Operador', 'Supervisor', 'Administrador'], user.rol || 'Consulta') + field('Correo electrónico', 'correo', 'email', user.correo || '') + '<div id="v36-user-message"></div><div class="form-actions"><button type="button" class="btn secondary" data-v36-cancel>Cancelar</button><button class="btn" type="submit">💾 Guardar cambios</button></div></form></aside>';
    document.body.appendChild(drawer); const close = () => drawer.remove(); drawer.querySelector('[data-v36-close]').onclick = close; drawer.querySelector('[data-v36-cancel]').onclick = close;
    /* v109: BUG — mandaba userId: user.id_usuario (el UUID del usuario QUE SE ESTÁ EDITANDO)
     * en vez del usuario que hace la petición. api.gs (_lduCheckPermission_) exige que
     * "userId" sea el USUARIO LOGUEADO que ejecuta la acción (busca ese valor contra la
     * columna "usuario" de LDU_Usuarios para resolver su rol) — un UUID nunca calza con
     * ningún "usuario", así que el rol quedaba vacío y SIEMPRE fallaba con "No se pudo
     * verificar tu usuario para esta acción", en el 100% de las ediciones, sin importar la
     * sesión. Confirmado contra el backend en vivo: userId=admin (el que corresponde) sí
     * funciona; userId=<uuid del usuario editado> siempre da ese error. Ahora manda
     * lduUserId() — el mismo criterio que ya usan toggle/eliminar unas líneas arriba. */
    drawer.querySelector('form').onsubmit = async event => { event.preventDefault(); const value = Object.fromEntries(new FormData(event.target).entries()); value.id_usuario = user.id_usuario; if (!value.password) delete value.password; const result = await api('updateUser', { userId: lduUserId(), user: value }); if (result.status !== 'ok') drawer.querySelector('#v36-user-message').textContent = result.message || 'No se pudo actualizar el usuario.'; else { close(); renderUsers(); } };
  }

  /* Configuración: operaciones de mantenimiento protegidas por hoja. */
  function _v36CurrentUser_() { let raw = sessionStorage.getItem('ldu-session') || localStorage.getItem('lduUser') || localStorage.getItem('currentUser') || '{}', user = {}; try { user = JSON.parse(raw); } catch (_) {} user = user.data || user; return { username: user.usuario || user.username || 'admin', role: String(user.rol || user.role || '').trim() }; }
  /* v50: rediseño visual de Configuración para que quede igual al resto del sistema — antes
   * envolvía Seguridad/Mantenimiento/Limpieza en <article class="section"> DENTRO de un
   * <section class="section"> exterior (una tarjeta dentro de otra tarjeta, con su propio
   * borde/sombra duplicado), algo que ningún otro módulo hace: todos usan secciones
   * hermanas al nivel superior de #app. También se agrega una fila de tarjetas de estado
   * (rol, acceso, hojas protegidas) igual que el resto de módulos. */
  window.renderSettings = renderSettings = function () {
    const cleanup = [['INVENTORY','📱 Inventario LDU'],['MODEL_A','🟦 Modelos Antiguos A'],['MODEL_B','🟧 Modelos Antiguos B'],['STOCK','📦 Stock'],['STOCK_A','🟦📦 Stock Mod. A'],['STOCK_B','🟧📦 Stock Mod. B'],['INCIDENTS','⚠️ Incidencias'],['HISTORY','📋 Historial IMEI'],['NOTIFICATIONS','🔔 Notificaciones']];
    const currentUser = _v36CurrentUser_(), isAdmin = /^admin/i.test(currentUser.role) || currentUser.username === 'admin';
    const statusCards = '<div class="cards compact">' + card('👤 USUARIO', (currentUser.username || '—').toUpperCase()) + card('💼 ROL', (currentUser.role || 'Consulta').toUpperCase()) + card('🔐 ACCESO A MANTENIMIENTO', isAdmin ? 'HABILITADO' : 'RESTRINGIDO') + card('🧹 HOJAS PROTEGIDAS', cleanup.length) + '</div>';
    const maintenanceSection = !isAdmin ? '' : '<section class="section"><div class="section-head"><h2>🛠️ Mantenimiento</h2></div><div class="section-body"><div class="toolbar"><button class="btn" id="v36-health">🔌 Probar conexión</button><button class="btn secondary" id="v36-validate">📋 Validar estructura</button><button class="btn secondary" id="v36-reconcile">🔄 Sincronizar Stock por grupos</button><button class="btn secondary" id="v36-standardize">🧹 Estandarizar formatos</button><button class="btn secondary" id="v36-sync-novivo">📵 Sincronizar IMEI NO VIVO</button><button class="btn secondary" id="v36-migrate-novivo">📤 Migrar sin Stock a IMEI NO VIVO</button><button class="btn secondary" id="v36-backfill">🧩 Completar Marca/Modelo/Cuenta</button><button class="btn secondary" id="v36-repair-attachments">📎 Reparar enlaces de documentos</button><button class="btn secondary" id="v36-diagnose-attachments">🔍 Diagnosticar enlaces rotos</button><button class="btn secondary" id="v36-recover-attachments">🛠️ Recuperar enlaces por fecha</button><button class="btn secondary" id="v36-repair-sci-imei">🔢 Reparar IMEI en notación científica</button><button class="btn secondary" id="v36-cleanup-columns">🧹 Limpiar columnas no usadas</button><button class="btn secondary" id="v36-sync-observations">📝 Sincronizar observaciones de incidencias</button><button class="btn secondary" id="v36-install-stale-alert">📬 Activar alerta de 30 días</button><button class="btn secondary" id="v36-run-stale-alert">📨 Enviar alerta de 30 días ahora</button><button class="btn" id="v36-backup-drive">💾 Respaldar en Google Drive</button><button class="btn secondary" id="v36-organize-drive">📁 Organizar Drive</button><button class="btn secondary" id="v36-install-sheet-audit">📝 Activar registro de cambios hechos en la hoja</button><button class="btn secondary" id="v36-diagnose-stock">🔍 Diagnóstico de Stock</button><button class="btn" id="v36-repair-headers">🧱 Restaurar encabezados borrados</button><button class="btn secondary" id="v36-relocate-devices">🗂️ Reubicar equipos por modelo</button><button class="btn secondary" id="v36-apply-stock-monto">💰 Aplicar monto y modelo de Stock a los equipos</button><button class="btn" id="v36-consistency">🔎 Auditoría de consistencia</button><button class="btn secondary" id="v36-sync-personal">👤 Sincronizar DNI · Nombre · Cargo</button><button class="btn secondary" id="v36-sync-imei2">🔁 Sincronizar IMEI 2</button><button class="btn secondary" id="v36-speedtest">⏱️ Medir velocidad</button><button class="btn secondary" id="v36-prewarm">🔥 Mantener datos listos (cada 5 min)</button><button class="btn" id="v36-sync-all">🔄🗂️ Sincronizar Todo el Sistema</button></div></div></section>';
    const cleanupSection = !isAdmin ? '' : '<section class="section"><div class="section-head"><h2>🧹 Limpieza protegida por hoja</h2></div><div class="section-body"><p class="muted">Se conservarán los encabezados. Esta acción elimina los registros de la hoja seleccionada y no se puede deshacer — requiere seleccionar una hoja, ver cuántos registros se afectan y escribir la confirmación exacta.</p><div class="settings-buttons">' + cleanup.map(item => '<button type="button" class="btn danger" data-v36-clean="' + item[0] + '">' + item[1] + '</button>').join('') + '</div></div></section>';
    document.querySelector('#app').innerHTML = '<section class="section"><div class="section-head"><h2>⚙️ Configuración</h2></div><div class="section-body">' + statusCards + (isAdmin ? '' : '<p class="muted">El mantenimiento avanzado y la limpieza de hojas están reservados al rol Administrador.</p>') + '</div></section><section class="section"><div class="section-head"><h2>🔐 Seguridad</h2></div><div class="section-body"><form id="password-form" class="device-form">' + field('Contraseña actual', 'current_password', 'password', '', 'required') + field('Nueva contraseña', 'new_password', 'password', '', 'required minlength="4"') + field('Confirmar contraseña', 'confirm_password', 'password', '', 'required minlength="4"') + '<button class="btn">🔐 Cambiar contraseña</button></form></div></section>' + maintenanceSection + cleanupSection;
    document.querySelector('#password-form').onsubmit = function (event) { event.preventDefault(); const form = new FormData(event.target); if (form.get('new_password') !== form.get('confirm_password')) alert('Las contraseñas no coinciden.'); else alert('La solicitud de cambio está lista para conectarse con Apps Script.'); };
    if (!isAdmin) return;
    /* v119: BUG — estos 5 botones son las únicas acciones de Mantenimiento (todas requieren
     * rol Administrador en LDU_ACTION_ROLES_, api.gs) y NINGUNO mandaba userId en el payload.
     * _lduCheckPermission_ recibe entonces p.userId === undefined, _lduUserRole_(undefined) no
     * puede resolver ningún rol y responde "No se pudo verificar tu usuario para esta acción.
     * Vuelve a iniciar sesión." — active-fixes-v105-roles.js interpreta ESE mensaje exacto
     * como sesión inválida y fuerza el logout, aunque la sesión sí era válida (por eso el
     * usuario veía su ADMIN/ADMINISTRADOR correctos en las tarjetas de arriba un instante
     * antes de que la alerta lo mandara de vuelta al login). Se agrega userId a los 5. */
    var v36MaintUserId_ = typeof lduUserId === 'function' ? lduUserId() : (currentUser.username || '');
    document.querySelector('#v36-health').onclick = function () { api('health', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Conexión activa'); }).catch(function (e) { alert(e.message); }); };
    document.querySelector('#v36-validate').onclick = function () { api('setup', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Estructura validada'); }).catch(function (e) { alert(e.message); }); };
    document.querySelector('#v36-reconcile').onclick = function () { api('reconcileStock', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Stock sincronizado por grupos.'); }).catch(function (e) { alert(e.message); }); };
    /* v119: pedido del usuario — "toda la información...debe estar en MAYÚSCULAS por
     * defecto...tanto la información existente como los nuevos registros", incluido el
     * spreadsheet. Se suma uppercaseAll a este mismo botón (no se crea uno nuevo) porque ya
     * es, conceptualmente, el botón de "normalizar formato de los datos existentes". */
    /* v129: pedido del usuario — "El servicio Hojas de cálculo falló al acceder al documento"
     * es un error transitorio de Google por abrir el mismo spreadsheet grande 3 veces seguidas
     * sin pausa. El backend ya reintenta (_lduOpenSpreadsheet_, utils.gs); aquí además se deja
     * una pausa breve entre cada llamada y se marca con ✅/❌ cuál de las 3 sí terminó bien, en
     * vez de mezclar los 3 mensajes sin distinguir cuál falló. */
    var v36Pause_ = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    /* v147: pedido del usuario — "El servicio Hojas de cálculo falló al acceder al documento"
     * es contención TRANSITORIA de Google (el backend ya reintenta varias veces por su cuenta,
     * ver _lduOpenSpreadsheet_, utils.gs) que a veces sigue fallando si justo coincide con el
     * paso siguiente de esta misma cadena. En vez de obligar al usuario a volver a presionar
     * TODO el botón (reaplicando pasos que ya salieron bien), si UN paso falla se reintenta
     * ese mismo paso una sola vez más, tras una pausa más larga, antes de darlo por fallido. */
    var v36StepWithRetry_ = async function (action) {
      var r = await api(action, { userId: v36MaintUserId_ });
      if (r.status === 'ok') return r;
      await v36Pause_(6000); r = await api(action, { userId: v36MaintUserId_ }); if (r.status === 'ok') return r; await v36Pause_(10000);
      return api(action, { userId: v36MaintUserId_ });
    };
    document.querySelector('#v36-standardize').onclick = async function () {
      var button = this; button.disabled = true;
      var lines = [];
      try {
        var dates = await v36StepWithRetry_('formatDates');
        lines.push((dates.status === 'ok' ? '✅ ' : '❌ FECHAS: ') + (dates.message || 'Fechas.'));
        await v36Pause_(2500);
        var money = await v36StepWithRetry_('formatMoney');
        lines.push((money.status === 'ok' ? '✅ ' : '❌ MONTOS: ') + (money.message || 'Montos.') + (money.status === 'ok' ? '' : ' (error temporal de Google, no de tus datos: vuelve a pulsar Estandarizar formatos)'));
        await v36Pause_(2500);
        var upper = await v36StepWithRetry_('uppercaseAll');
        lines.push((upper.status === 'ok' ? '✅ ' : '❌ MAYÚSCULAS: ') + (upper.message || 'Mayúsculas.'));
        await v36Pause_(2500);
        /* v143: pedido del usuario — MODELO con espacios sueltos/dobles ("Y29S" / " Y29S")
         * duplicaba filas en los resúmenes por modelo. Se agrega como 4° paso. */
        var modelo = await v36StepWithRetry_('normalizeModelo');
        lines.push((modelo.status === 'ok' ? '✅ ' : '❌ MODELOS: ') + (modelo.message || 'Modelos.'));
        alert(lines.join('\n'));
      } catch (error) { alert((lines.length ? lines.join('\n') + '\n' : '') + '❌ No se pudo continuar: ' + error.message); }
      finally { button.disabled = false; }
    };
    /* v116: pedido del usuario — envía a Inventario/Modelos A/B los IMEI de LDU_IMEI_No_Vivo
     * que ya tienen Stock (corregidos manualmente o con Stock llegado después). */
    document.querySelector('#v36-sync-novivo').onclick = function () { api('syncImeiNoVivo', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'IMEI NO VIVO sincronizado.'); }).catch(function (e) { alert(e.message); }); };
    /* v138: botón complementario de "Sincronizar IMEI NO VIVO" — mueve al módulo IMEI NO VIVO
     * los dispositivos de Inventario/Modelos A/B que nunca tuvieron Stock asociado. */
    document.querySelector('#v36-migrate-novivo').onclick = function () { api('migrateImeiNoVivo', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Migración completada.'); }).catch(function (e) { alert(e.message); }); };
    /* v123: pedido del usuario — completa MARCA (por defecto VIVO), MODELO (desde Stock, por
     * IMEI) y CUENTA (desde el dispositivo asociado, para Stock) donde hoy están en blanco en
     * el spreadsheet — datos que ya existían antes de las correcciones de esta ronda y que
     * esas correcciones, al ser solo hacia adelante, no llegan a arreglar por sí solas. Nunca
     * pisa una celda que ya tenga un valor. */
    document.querySelector('#v36-backfill').onclick = function () { if (!confirm('Esto completará MARCA/MODELO/CUENTA vacíos en Dispositivos, Modelos A/B, Stock y datos de ubicación en Incidencias, usando la información ya cargada en el sistema. No modifica ninguna celda que ya tenga un valor. ¿Continuar?')) return; api('backfillMissingData', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Datos completados.'); }).catch(function (e) { alert(e.message); }); };
    /* v133: pedido del usuario — los documentos adjuntos de Incidencias subidos ANTES de este
     * arreglo quedaron con acceso privado en Drive (link roto, "Error 404" para cualquiera que
     * no fuera la cuenta que subió el archivo). Este botón corre el arreglo retroactivo una
     * vez para todos los adjuntos ya existentes. */
    document.querySelector('#v36-repair-attachments').onclick = function () { if (!confirm('Esto revisará todos los documentos adjuntos de Incidencias y les dará permiso de "cualquiera con el enlace puede ver", para que el botón 📄 VER DOCUMENTO funcione para todo el equipo. ¿Continuar?')) return; api('repairAttachmentSharing', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Enlaces reparados.'); }).catch(function (e) { alert(e.message); }); };
    /* v134: pedido del usuario — lista qué incidencias quedaron con el enlace de documento
     * REALMENTE corrompido (todo en mayúsculas, irrecuperable automáticamente) para poder
     * buscar el archivo real en Drive por nombre/fecha y volver a pegar el enlace a mano. */
    document.querySelector('#v36-diagnose-attachments').onclick = function () { api('diagnoseCorruptedAttachments', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }); };
    /* v135: busca el archivo real en Drive por fecha de creación (no depende de adivinar el
     * ID corrompido) y reescribe el enlace correcto en la fila correspondiente. */
    document.querySelector('#v36-recover-attachments').onclick = function () { if (!confirm('Esto buscará en Google Drive, por fecha de creación, el archivo real de cada documento adjunto corrompido y reescribirá el enlace correcto en la hoja. Puede tardar unos segundos. ¿Continuar?')) return; api('recoverAttachments', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }); };
    /* v140: pedido del usuario — IMEI/DNI/N° Línea importados desde un Excel con esa columna
     * en formato numérico quedaban grabados en notación científica (8.69584E+14). Este botón
     * repara retroactivamente lo ya importado y fija formato de texto en esas columnas para
     * que no vuelva a pasar (la importación nueva ya no lo genera, ver _lduIdText_ en
     * utils.gs). */
    document.querySelector('#v36-repair-sci-imei').onclick = function () { if (!confirm('Esto revisará IMEI/DNI/N° Línea en todas las hojas y convertirá a texto cualquier celda que haya quedado en notación científica. ¿Continuar?')) return; api('repairScientificImei', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }); };
    /* v141: pedido del usuario — el botón ahora detecta automáticamente TODAS las columnas de
     * TODAS las hojas que no están en el esquema real del backend (LDU.HEADERS, config.gs),
     * no solo entity_type/entity_id. Primero diagnostica y muestra la lista exacta por hoja;
     * solo si el usuario confirma ESA lista específica se borra — nunca borra a ciegas. */
    document.querySelector('#v36-cleanup-columns').onclick = function () {
      api('diagnoseUnusedColumns', { userId: v36MaintUserId_ }).then(function (r) {
        var hallazgos = r.data || {}, sheets = Object.keys(hallazgos);
        if (!sheets.length) { alert('No se encontraron columnas sin uso en ninguna hoja.'); return; }
        var detalle = sheets.map(function (s) { return '• ' + s + ': ' + hallazgos[s].join(', '); }).join('\n');
        if (!confirm('Se encontraron estas columnas sin uso:\n\n' + detalle + '\n\n¿Eliminarlas de las hojas? Esta acción no se puede deshacer.')) return;
        api('cleanupLegacyColumns', { userId: v36MaintUserId_ }).then(function (r2) { alert(r2.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); });
      }).catch(function (e) { alert(e.message); });
    };
    /* v140: pedido del usuario — alerta diaria por correo de IMEI sin Stock asociado e IMEI sin
     * modificación en 30+ días. Un botón instala el disparador diario (una sola vez basta); el
     * otro permite probarla/forzarla de inmediato sin esperar a la próxima corrida automática. */
    document.querySelector('#v36-install-stale-alert').onclick = function () { if (!confirm('Esto programa un correo diario (~7:00 a.m.) a todos los Administradores con los IMEI sin Stock asociado y los IMEI sin modificación en 30+ días. Solo hace falta activarlo una vez. ¿Continuar?')) return; api('installStaleAlert', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }); };
    /* v157: agrega la observación de la incidencia a los registros del mismo IMEI (Inventario,
     * Modelos A/B, IMEI NO VIVO, Stock) que no tengan observación. No pisa ni borra nada. */
    document.querySelector('#v36-sync-observations').onclick = function () { if (!confirm('Esto copiará la observación de cada IMEI que tenga incidencia a sus registros en Inventario LDU, Modelos A, Modelos B, IMEI NO VIVO y Stock que NO tengan observación.\n\n• No pisa observaciones ya escritas.\n• No modifica las observaciones de las incidencias.\n• Si el IMEI tiene varias incidencias, usa la más reciente.\n\n¿Continuar?')) return; var button = this; button.disabled = true; api('syncObservations', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }).then(function () { button.disabled = false; }); };
    document.querySelector('#v36-run-stale-alert').onclick = function () { api('runStaleAlertNow', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }); };
/* v166: respaldo completo del Google Sheet en la carpeta "Respaldos LDU" de Drive. */    document.querySelector('#v36-backup-drive').onclick = function () { if (!confirm('Se creará una copia completa de toda la información (todas las hojas) en tu Google Drive, carpeta "Respaldos LDU". ¿Continuar?')) return; api('backupToDrive', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }); };
    /* v198: carpeta general "Sistema LDU" en Drive con subcarpetas (Base de datos, Incidencias/<IMEI>, Respaldos); mueve lo que ya estaba disperso sin romper los enlaces. */
    document.querySelector('#v36-organize-drive').onclick = function () { if (!confirm('Crea (si no existe) la carpeta "Sistema LDU" en tu Drive con las subcarpetas Base de datos, Incidencias (una por IMEI) y Respaldos, y MUEVE ahí el Google Sheet, los respaldos y los adjuntos de incidencias que hoy están dispersos. Mover no copia ni cambia los enlaces. ¿Continuar?')) return; var b = this; b.disabled = true; api('organizeDrive', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }).then(function () { b.disabled = false; }); };
/* v171: instala los disparadores que registran en el Historial las ediciones hechas directo en el spreadsheet y refrescan el sistema al borrar filas a mano. */    document.querySelector('#v36-install-sheet-audit').onclick = function () { if (!confirm('Esto instala (una sola vez) dos disparadores en el spreadsheet: registrar en el Historial las ediciones que hagas directamente en la hoja y refrescar el sistema cuando borres filas a mano. Google puede pedir autorización. ¿Continuar?')) return; api('installSheetAudit', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }); };
document.querySelector('#v36-diagnose-stock').onclick = function () { api('diagnoseStock', { userId: v36MaintUserId_ }).then(function (r) { window.lduShowReport('🔍 Diagnóstico de Stock', r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }); };
document.querySelector('#v36-repair-headers').onclick = function () { if (!confirm('Revisa todas las hojas y, si a alguna le falta la fila de encabezados (la fila 1 es un dato), la restaura. No toca hojas que ya tienen encabezado. ¿Continuar?')) return; api('repairHeaders', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }); };
document.querySelector('#v36-relocate-devices').onclick = function () { if (!confirm('Pasa cada equipo a la hoja que le corresponde por su modelo (Inventario LDU, Modelos A o Modelos B). No toca IMEI NO VIVO ni borra datos. Recomendado: hacer antes un respaldo. ¿Continuar?')) return; api('relocateDevices', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }); };
document.querySelector('#v36-apply-stock-monto').onclick = function () { if (!confirm('Primero completa los Stock sin monto (S/ 0.00) con el monto del equipo del mismo IMEI. Luego copia el MONTO y el MODELO de cada IMEI en Stock al mismo IMEI en Inventario y Modelos A/B (Incidencias no se modifica) y reubica el equipo si su modelo pertenece a otra hoja. Si el IMEI no está en Stock o ese dato está vacío, el equipo conserva el suyo. ¿Continuar?')) return; api('applyStockMonto', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }); };
    /* v189: pedido del usuario — poder COPIAR el resultado de la auditoría (y de los diagnósticos largos). El alert() del
     * navegador no deja seleccionar el texto: ahora se muestra en una ventana con el texto seleccionable y un botón Copiar. */
    window.lduShowReport = function (title, text) {
      var drawer = document.createElement('div'); drawer.className = 'drawer';
      drawer.innerHTML = '<aside class="drawer-card" style="width:min(760px,100%)"><div class="section-head"><h2>' + safe(title || 'Resultado') + '</h2><button class="btn secondary" id="ldu-rep-x">✕</button></div>'
        + '<textarea id="ldu-rep-text" class="input" readonly spellcheck="false" style="width:100%;box-sizing:border-box;height:calc(100vh - 190px);font-family:Consolas,monospace;font-size:12px;line-height:1.5;white-space:pre-wrap"></textarea>'
        + '<div class="form-actions"><span id="ldu-rep-msg" class="muted" style="margin-right:auto"></span><button class="btn secondary" id="ldu-rep-close">Cerrar</button><button class="btn" id="ldu-rep-copy">📋 Copiar</button></div></aside>';
      document.body.appendChild(drawer);
      var ta = drawer.querySelector('#ldu-rep-text'), msg = drawer.querySelector('#ldu-rep-msg'); ta.value = String(text == null ? '' : text);
      var close = function () { drawer.remove(); };
      drawer.querySelector('#ldu-rep-x').onclick = close; drawer.querySelector('#ldu-rep-close').onclick = close;
      drawer.querySelector('#ldu-rep-copy').onclick = function () {
        var done = function (ok) { msg.textContent = ok ? '✅ Copiado al portapapeles' : 'No se pudo copiar: selecciona el texto (Ctrl+A) y copia con Ctrl+C'; };
        ta.focus(); ta.select();
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(function () { done(true); }, function () { try { done(document.execCommand('copy')); } catch (e) { done(false); } });
        else { try { done(document.execCommand('copy')); } catch (e) { done(false); } }
      };
    };
    /* v190: pedido del usuario — los resultados de TODOS los botones de Configuración deben poder copiarse. Dentro de esta
     * pantalla alert() se redirige a la ventana de resultado con botón Copiar cuando el mensaje es largo o tiene varias
     * líneas; los avisos cortos siguen siendo un alert normal. */
    var alert = function (msg) { var m = String(msg == null ? '' : msg); if (m.length < 140 && m.indexOf('\n') < 0) window.alert(m); else window.lduShowReport('Resultado', m); };
/* v187: compara las hojas del spreadsheet (leídas sin caché) con lo que muestra el sistema y entre sí; solo lee, no modifica nada. */    document.querySelector('#v36-consistency').onclick = function () { var b = this; b.disabled = true; api('consistencyCheck', { userId: v36MaintUserId_ }).then(function (r) { window.lduShowReport('🔎 Auditoría de consistencia', r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }).then(function () { b.disabled = false; }); };
    /* v209: pone en orden DNI · NOMBRE COMPLETO · CARGO en todas las hojas (vista previa + aplicar con respaldo). */
    document.querySelector('#v36-sync-personal').onclick = function () { if (window.lduSyncPersonalOpen) window.lduSyncPersonalOpen(v36MaintUserId_, this); else alert('Falta cargar js/sincronizar-personal-v209.js.'); };
    /* v193: mide dónde se va el tiempo: red + servidor (ms que reporta Apps Script) por cada llamada típica, y cuánto
     * tarda la pantalla en dibujar. Resultado copiable. */
    /* v197: agrega la columna IMEI 2 (después de IMEI) a las hojas que no la tienen, completa IMEI 2 desde el registro de pares / Stock / equipos y reorganiza los IMEI 2 escritos en la columna IMEI. */
    document.querySelector('#v36-sync-imei2').onclick = function () { if (!confirm('Agrega la columna IMEI 2 (justo después de IMEI) en Inventario, Modelos A/B, IMEI NO VIVO, Stock e Incidencias; completa el IMEI 2 de cada fila con los pares conocidos y reorganiza los equipos cuyo IMEI 2 está escrito en la columna IMEI. Recomendado: hacer antes un respaldo. ¿Continuar?')) return; var b = this; b.disabled = true; api('syncImei2', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }).then(function () { b.disabled = false; }); };
    document.querySelector('#v36-speedtest').onclick = async function () {
      var b = this; b.disabled = true; var lines = ['⏱️ MEDICIÓN DE VELOCIDAD — ' + new Date().toLocaleString('es-PE')];
      var nav = performance.getEntriesByType('navigation')[0]; if (nav) lines.push('Carga de la página (HTML+scripts): ' + Math.round(nav.loadEventEnd) + ' ms');
      var calls = [['health', {}], ['getDataVersion', {}], ['listImeiNoVivo', {}], ['getSnapshot', { packed: '1' }], ['getSnapshot', { packed: '1' }]];
      for (var i = 0; i < calls.length; i++) {
        var t = performance.now();
        try {
          var r = await apiJsonp(calls[i][0], calls[i][1]), total = Math.round(performance.now() - t), kb = Math.round(JSON.stringify(r).length / 1024);
          lines.push((i === 4 ? 'getSnapshot (2.ª vez, con caché del servidor)' : calls[i][0]) + ': total ' + total + ' ms · servidor ' + (r && r.ms != null ? r.ms + ' ms' : 's/d') + ' · red ' + (r && r.ms != null ? Math.max(0, total - r.ms) + ' ms' : 's/d') + ' · ' + kb + ' KB' + (r && r.status !== 'ok' ? ' · ⚠️ ' + (r.message || r.status) : ''));
        } catch (e) { lines.push(calls[i][0] + ': error — ' + e.message); }
      }
      try {
        var t2 = performance.now(); var s = await window.getLduSnapshot(true); lines.push('Lectura + armado de datos en el navegador: ' + Math.round(performance.now() - t2) + ' ms (' + (s.devices || []).length + ' equipos, ' + (s.stock || []).length + ' stock)');
        var t3 = performance.now(); if (typeof totals === 'function') totals(); lines.push('Cálculo de totales del Dashboard: ' + Math.round(performance.now() - t3) + ' ms');
      } catch (e) { lines.push('Datos del navegador: error — ' + e.message); }
      try { var ex = performance.getEntriesByType('resource').filter(function (e) { return /script.google/.test(e.name) && /getSnapshot/.test(e.name); }).pop(); if (ex) lines.push('Tamaño del snapshot: ' + Math.round((ex.decodedBodySize || 0) / 1024) + ' KB descomprimido · ' + (ex.encodedBodySize ? Math.round(ex.encodedBodySize / 1024) + ' KB transferido (' + (ex.encodedBodySize < ex.decodedBodySize ? 'comprimido' : 'SIN comprimir') + ')' : 'transferido: no disponible')); } catch (e) {}
      lines.push('', 'Cómo leerlo: "servidor" = lo que tarda Apps Script en armar la respuesta (si es alto, falta precalentar o la hoja es grande); "red" = viaje de ida y vuelta (normalmente 1–2 s por llamada con Apps Script).');
      window.lduShowReport('⏱️ Medición de velocidad', lines.join('\n')); b.disabled = false;
    };
    document.querySelector('#v36-prewarm').onclick = function () { if (!confirm('Instala un disparador que cada 5 minutos deja los datos listos en la caché del servidor, para que nadie espere la relectura de las hojas después de un cambio. Google puede pedir autorización. ¿Continuar?')) return; api('installPrewarm', { userId: v36MaintUserId_ }).then(function (r) { alert(r.message || 'Sin resultado.'); }).catch(function (e) { alert(e.message); }); };
    /* v124: pedido del usuario — un botón que fuerce a todo el sistema a releer las hojas de
     * Google Sheets desde cero, por si algo se editó directamente en el spreadsheet (fuera de
     * la app) y el sistema todavía muestra la copia cacheada. Solo invalida caché — no mueve
     * ni reescribe ningún dato — y recarga la pantalla actual al terminar para que se note el
     * efecto de inmediato. */
    document.querySelector('#v36-sync-all').onclick = function () { var button = this; button.disabled = true; button.textContent = '🔄 Sincronizando...'; api('syncAllFromSheets', { userId: v36MaintUserId_ }).then(function (r) { if (r.status !== 'ok') throw new Error(r.message || 'No se pudo sincronizar.'); button.textContent = '✅ Sincronizado'; setTimeout(function () { location.reload(); }, 500); }).catch(function (e) { alert(e.message); button.disabled = false; button.textContent = '🔄🗂️ Sincronizar Todo el Sistema'; }); };
    /* v41: antes de habilitar la limpieza, mostrar cuántos registros se van a borrar
     * realmente en esa hoja — para Stock/Stock A/Stock B se cuenta por hoja de origen
     * (igual que hace el backend, clearSheet en admin-service.gs), no por clasificación de
     * modelo, porque son cosas distintas y el backend borra por hoja física. */
    const cleanupCount_ = async function (key) {
      const groupOf = row => typeof groupFor === 'function' ? groupFor(row.modelo) : 'INVENTARIO';
      const stockSheetOf = row => { const s = normalize(row.hoja_origen || row.source_sheet || ''); return s.includes('STOCK_A') ? 'A' : s.includes('STOCK_B') ? 'B' : 'STOCK'; };
      if (key === 'INVENTORY') return (state.devices || []).filter(r => groupOf(r) === 'INVENTARIO').length;
      if (key === 'MODEL_A') return (state.devices || []).filter(r => groupOf(r) === 'A').length;
      if (key === 'MODEL_B') return (state.devices || []).filter(r => groupOf(r) === 'B').length;
      if (key === 'STOCK') return (state.stock || []).filter(r => stockSheetOf(r) === 'STOCK').length;
      if (key === 'STOCK_A') return (state.stock || []).filter(r => stockSheetOf(r) === 'A').length;
      if (key === 'STOCK_B') return (state.stock || []).filter(r => stockSheetOf(r) === 'B').length;
      if (key === 'INCIDENTS') return (state.incidents || []).length;
      if (key === 'HISTORY') { const r = await api('listHistory'); return (r.data || []).length; }
      if (key === 'NOTIFICATIONS') { const r = await api('listNotifications'); return (r.data || []).length; }
      return null;
    };
    document.querySelectorAll('[data-v36-clean]').forEach(button => button.onclick = async function () {
      const key = button.dataset.v36Clean, label = cleanup.find(x => x[0] === key)?.[1] || key;
      button.disabled = true;
      let count;
      try { count = await cleanupCount_(key); } catch (error) { count = null; }
      button.disabled = false;
      const countText = count == null ? 'una cantidad de registros que no se pudo verificar antes de continuar' : (count === 0 ? 'ningún registro (la hoja ya está vacía)' : count + ' registro' + (count === 1 ? '' : 's'));
      if (!confirm('Vas a limpiar "' + label + '". Esto eliminará ' + countText + '. Los encabezados se conservan; esta acción NO se puede deshacer.\n\n¿Continuar?')) return;
      const confirmation = prompt('Para continuar escribe exactamente: LIMPIAR ' + key);
      if (confirmation !== 'LIMPIAR ' + key) return;
      button.disabled = true;
      try { const result = await api('clearSheet', { sheetKey: key, confirmation, userId: currentUser.username }); alert(result.message || 'Limpieza completada.'); } catch (error) { alert('No se pudo limpiar la hoja: ' + error.message); } finally { button.disabled = false; }
    });
  };

  window.exportLduAnalysis = function () {
    const selected = document.querySelector('.v32-account.selected')?.dataset.v32Account || '';
    const rows = (state.devices || []).filter(row => !selected || normalize(row.cuenta) === normalize(selected));
    exportRows(rows, 'analisis-ldu-' + (selected || 'todos'), LDU_DEVICE_EXPORT_FIELDS);
  };
  const baseMapSection = window.mapSection;
  if (typeof baseMapSection === 'function') window.mapSection = mapSection = function () {
    return baseMapSection().replace('<span>Datos calculados desde Inventario, Modelos A y Modelos B</span>', '<span>Datos calculados desde Inventario, Modelos A y Modelos B</span><button type="button" class="btn secondary" onclick="exportLduAnalysis()">📤 Exportar</button>');
  };

  /* v162: pedido del usuario — Historial IMEI debe verse como UNA sola tabla dividida en dos
   * bloques por filas-separador de color: primero "REGISTROS ANTERIORES" (rosado) con las
   * actualizaciones pasadas de más antigua a más reciente, y debajo "REGISTRO ACTUAL" (verde) con
   * la última. (La versión anterior solo ponía una leyenda suelta arriba y teñía las filas en el
   * mismo orden de la hoja, lo que no separaba nada.) Las filas conservan un tinte suave del mismo
   * color y los badges de ESTADO / TIPO / TIPO USO mantienen los suyos. La fila "actual" es la más
   * reciente por fecha del evento (empate → la insertada después). Si la búsqueda trae varios
   * IMEI (búsqueda parcial), cada IMEI lleva sus propios dos bloques, con el IMEI en el separador.
   * Se reordena el DOM ya renderizado por table(); el orden de window.__historyRows (lo que
   * exporta el botón Exportar) no cambia. */
  function paintHistoryRows_(out) {
    const tbody = document.querySelector('#v36-hresults tbody');
    if (!tbody) return;
    const trs = Array.from(tbody.children).filter(function (tr) { return tr.tagName === 'TR'; });
    if (!trs.length || trs.length !== out.length) return;
    const cols = document.querySelectorAll('#v36-hresults thead th').length || 1, groups = {}, order = [];
    out.forEach(function (row, i) {
      const key = String(row.imei || '').replace(/\D/g, '');
      if (!groups[key]) { groups[key] = []; order.push(key); }
      groups[key].push({ i: i, t: Date.parse(row.fecha) || 0 });
    });
    const multi = order.length > 1, frag = document.createDocumentFragment();
    const band = function (cls, text) { const tr = document.createElement('tr'); tr.className = 'hist-band ' + cls; tr.innerHTML = '<td colspan="' + cols + '"><span>' + text + '</span></td>'; return tr; };
    order.forEach(function (key) {
      const items = groups[key].slice().sort(function (a, b) { return a.t - b.t || a.i - b.i; }), current = items[items.length - 1], past = items.slice(0, -1), suffix = multi ? ' — IMEI ' + key : '';
      if (past.length) {
        frag.appendChild(band('hist-band-past', 'REGISTROS ANTERIORES' + suffix));
        past.forEach(function (p) { trs[p.i].classList.add('hist-row-past'); frag.appendChild(trs[p.i]); });
      }
      frag.appendChild(band('hist-band-current', 'REGISTRO ACTUAL' + suffix));
      trs[current.i].classList.add('hist-row-current'); frag.appendChild(trs[current.i]);
    });
    tbody.appendChild(frag);
  }
  window.renderHistory = renderHistory = async function () {
    loading('Cargando Historial IMEI...');
    try {
      const response = await api('listHistory'); if (response.status === 'error') throw Error(response.message);
      const raw = response.data || [], rows = raw.map(function (entry) { let snapshot = {}; try { snapshot = typeof entry.json_despues === 'string' ? JSON.parse(entry.json_despues || '{}') : (entry.json_despues || {}); } catch (_) {} return Object.assign({}, snapshot, entry); });
      const fields = ['fecha','accion','usuario','imei','imei_2','marca','modelo','n_linea','responsable','dni','cargo','tipo','modalidad','supervisor','zona','cuenta','departamento','ciudad','canal','tienda','tipo_uso','fecha_asignacion','monto','estado','doc_autorizacion','documentos_adjuntos','justificacion','observaciones'];
      /* v132: pedido del usuario — botón de exportar en Historial IMEI, igual patrón que ya
       * usan Buscador/Inventario/Incidencias. Exporta lo que esté cargado en window.__historyRows
       * (el resultado de la búsqueda actual), no toda la hoja completa — es el IMEI consultado. */
      document.querySelector('#app').innerHTML = '<section class="section v36-history"><div class="section-head"><h2>📋 Historial IMEI</h2><div><button class="btn secondary" id="v36-hrefresh">🔄 Actualizar</button><button class="btn secondary" id="v36-hexport">📤 Exportar</button></div></div><div id="v36-hcards"></div><div class="section-body"><input id="v36-hq" class="input search-field" placeholder="🔍 Buscar IMEI completo o parcial..."></div><div id="v36-hresults"></div></section>';
      document.querySelector('#v36-hexport').onclick = function () {
        var out = window.__historyRows || [];
        if (!out.length) { alert('No hay historial para exportar — escribe un IMEI primero.'); return; }
        exportRows(out, 'historial-imei', fields.map(function (f) { return [f, f.replaceAll('_', ' ').toUpperCase()]; }));
      };
      /* v102: esta tarjeta de resumen (la que realmente se redibuja en cada tecleo, vía
       * oninput más abajo) no traía una tarjeta de IMEI — el usuario buscaba un IMEI y no lo
       * veía reflejado en ninguna tarjeta arriba de la tabla — ni los campos propios de un
       * evento de Incidencia (modalidad/doc_autorizacion; estado ya caía a estado_proceso
       * porque cardValue() ya lo hacía, pero no había tarjeta para modalidad/doc_autorizacion). */
      const draw = function () { const query = normalize(document.querySelector('#v36-hq').value); const out = query ? rows.filter(row => normalize(row.imei).includes(query) || normalize(row.imei_2).includes(query)) : []; const first = out[0] || {}; const total = out.reduce((sum, row) => sum + Number(row.monto || row.valor || 0), 0); document.querySelector('#v36-hcards').innerHTML = out.length ? '<div class="cards compact v36-history-cards">' + [['📱 IMEI','imei'],['📱 MODELO','modelo'],['👤 RESPONSABLE','responsable'],['📊 ESTADO','estado'],['👤 SUPERVISOR','supervisor'],['📍 ZONA','zona'],['🏢 CUENTA','cuenta'],['📋 MODALIDAD','modalidad'],['📄 DOC. AUTORIZACIÓN','doc_autorizacion'],['📅 FECHA','fecha'],['💰 MONTO TOTAL',null]].map(function (item) { return '<div class="metric"><strong>' + (item[1] ? cardValue(first, item[1]) : cardValue({ monto: total }, 'monto')) + '</strong><span>' + item[0] + '</span></div>'; }).join('') + '</div>' : ''; window.__historyRows = out; document.querySelector('#v36-hresults').innerHTML = query ? (out.length ? table(out, fields) : '<div class="empty">No hay historial para ese IMEI.</div>') : '<div class="empty">Escribe un IMEI para consultar el historial.</div>'; paintHistoryRows_(out); };
      document.querySelector('#v36-hq').oninput = draw; document.querySelector('#v36-hrefresh').onclick = renderHistory; draw();
    } catch (error) { errorView('No se pudo cargar Historial IMEI', error, 'renderHistory'); }
  };

  const baseImport = window.renderImport;
  window.renderImport = renderImport = function () { baseImport(); const head = document.querySelector('#app .section-head'); if (!head) return; head.style.display = 'flex'; head.style.alignItems = 'center'; const description = [...head.children].find(child => child.tagName === 'SPAN'); const refresh = [...head.children].find(child => child.tagName === 'BUTTON'); if (description) { description.style.marginLeft = 'auto'; description.style.order = '2'; } if (refresh) { refresh.style.order = '3'; refresh.style.marginLeft = '0'; } };

  /* Formato único para tablas, tarjetas, historial y fichas de notificaciones. */
  function formatMoney(value) {
    const n = Number(String(value == null ? '' : value).replace(/[^0-9.-]/g, ''));
    return 'S/ ' + (Number.isFinite(n) ? new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) : '0.00');
  }
  function formatDateTime(value) {
    if (value == null || value === '') return '';
    const d = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    const dd = String(d.getDate()).padStart(2, '0'), mm = String(d.getMonth() + 1).padStart(2, '0');
    return dd + '-' + mm + '-' + d.getFullYear() + ' / ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function formatVisibleValue(value, key) {
    const name = String(key || '').toLowerCase();
    if (value == null || value === '') return '';
    if (/(monto|amount|valor|total)/.test(name) && !/(cantidad|registros|equipos)/.test(name)) return formatMoney(value);
    if (/(timestamp|created_at|updated_at|fecha_hora|datetime)/.test(name)) return formatDateTime(value);
    if (/^(fecha|date|fecha_asignacion|fecha_ingreso|fecha_incidente)$/.test(name)) { const parsed = formatDateTime(value); return parsed ? parsed.split(' / ')[0] : String(value); }
    return value;
  }
  window.formatLduMoney = formatMoney;
  window.formatLduDateTime = formatDateTime;
  window.displayImportValue = displayImportValue = formatVisibleValue;
  window.money = money = formatMoney;
  window.amount = amount = formatMoney;

  /* Garantiza que la primera apertura de Vista previa espere al cargador XLSX. */
  const basePreviewImport = window.previewImport;
  if (typeof basePreviewImport === 'function') window.previewImport = previewImport = async function (file, module, card) {
    if (!window.XLSX && typeof window.ensureXlsx === 'function') await window.ensureXlsx();
    if (!window.XLSX) throw new Error('No se pudo cargar el lector XLSX.');
    return basePreviewImport(file, module, card);
  };

  /* Unifica el encabezado de los módulos del Dashboard y conserva sus tarjetas. */
  const baseStateSection = window.stateSection;
  if (typeof baseStateSection === 'function') window.stateSection = stateSection = function (title, rows, group) {
    let html = baseStateSection(title, rows, group);
    if (html.indexOf('📤 Exportar') < 0 && html.indexOf('📄 Excel') < 0) html = html.replace(/(<div class="section-head">[\s\S]*?<h2>[\s\S]*?<\/h2>)/, '$1<div class="dashboard-actions"><button type="button" class="btn secondary" data-export-group="' + safe(group) + '">📤 Exportar</button>');
    return html;
  };

  const baseDashboard = window.renderDashboard;
  if (typeof baseDashboard === 'function') window.renderDashboard = renderDashboard = async function () {
    await baseDashboard();
    document.querySelectorAll('.dashboard-module .section-head').forEach(function (head) {
      head.style.display = 'flex'; head.style.alignItems = 'center'; head.style.justifyContent = 'space-between';
      const actions = head.querySelector('.dashboard-actions, .section-head > div');
      if (actions) { actions.style.display = 'flex'; actions.style.gap = '8px'; actions.querySelectorAll('.btn').forEach(function (button) { button.classList.add('secondary'); }); }
    });
    document.querySelectorAll('[data-export-group]').forEach(function (button) { button.onclick = function () { const group = button.dataset.exportGroup; const rows = (state.devices || []).filter(function (row) { return groupFor(row.modelo) === group; }); exportRows(rows, 'dashboard-' + group.toLowerCase()); }; });
  };

  const baseDevices = window.renderDevices;
  if (typeof baseDevices === 'function') window.renderDevices = renderDevices = async function (group) {
    await baseDevices(group);
    const host = document.querySelector('#app');
    if (!host) return;
    host.querySelectorAll('.module-filters,.v26-search-only,.v26-module-filters').forEach(function (node) { node.classList.add('v37-module-filters'); });
    [...host.querySelectorAll('.section')].find(function (section) { return /Inventario|Modelos Antiguos/.test(section.textContent || '') && section.querySelector('table'); })?.classList.add('v37-module-screen');
  };

  /* v42: reconstrucción del módulo de Notificaciones.
   * Bugs encontrados en la versión anterior:
   *  - El filtro de módulo comparaba contra loadUnified() (app.js), que etiqueta TODOS los
   *    dispositivos como "Inventario" sin separar Modelos A/B; las opciones del <select>
   *    ("Inventario LDU"/"Modelos Ant. A"/"Modelos Ant. B") nunca podían matchear esa etiqueta,
   *    de ahí el "Sin coincidencias" con registros que sí existían. canonicalRows() (línea 44,
   *    ya usada por el Buscador) sí etiqueta por grupo real — se reutiliza aquí.
   *  - Al hacer clic en una fila intentaba escribir en '[name="message"]', pero el textarea del
   *    formulario se llama "mensaje"; ese selector nunca existía y la asignación lanzaba un
   *    TypeError no capturado, así que el autocompletado del mensaje nunca funcionaba.
   *  - Solo permitía seleccionar UN registro (clic en fila) y enviaba el volcado crudo de esa
   *    fila como cuerpo del correo, no una tabla real ni un mensaje personalizado por tipo.
   * Ahora: selección múltiple por checkbox, tipos alineados a los 6 de la referencia, y una
   * plantilla HTML con el mismo formato (encabezado, tarjeta de destinatario, tabla, nota,
   * pie) que ya usa este sistema para las notificaciones automáticas de incidencias.
   */
  const NOTIFICATION_TYPES = [
    ['incidencia', '⚠️ Incidencia registrada', 'Se ha registrado una incidencia en el/los dispositivo(s) indicado(s). A continuación el detalle para tu conocimiento.'],
    ['asignacion', '📱 Nueva asignación de dispositivo', 'Se te ha asignado el/los siguiente(s) dispositivo(s). A continuación el detalle del equipo asignado.'],
    ['devolucion', '📦 Pendiente devolución', 'El/los siguiente(s) dispositivo(s) se encuentra(n) pendiente(s) de devolución. Por favor coordina su entrega a la brevedad.'],
    ['recordatorio', '🔔 Recordatorio a supervisor', 'Este es un recordatorio sobre los siguientes registros a tu cargo que requieren tu atención.'],
    ['personalizado', '✍️ Mensaje personalizado', ''],
    ['descuento', '💸 Descuento aplicado', 'Se ha aplicado un descuento por el/los siguiente(s) concepto(s). A continuación el detalle.']
  ];
  /* v161: pedido del usuario — la tabla del correo debe llevar los MISMOS encabezados (y orden) que
   * el sistema: IMEI, Marca, Modelo, N° Línea, Responsable, DNI, Cargo, Tipo, Supervisor, Zona,
   * Cuenta, Departamento, Ciudad, Canal, Tienda, Tipo Uso, F. Asignación, Monto S/, Estado,
   * Observaciones. (Antes traía Módulo con el nombre interno de la hoja, "LDU_Dispositivos", y un
   * subconjunto distinto.) Las columnas que ningún registro seleccionado tiene se omiten para no
   * mandar columnas vacías. */
  const EMAIL_TABLE_FIELDS = [['imei', 'IMEI'], ['imei_2', 'IMEI 2'], ['marca', 'Marca'], ['modelo', 'Modelo'], ['n_linea', 'N° Línea'], ['responsable', 'Responsable'], ['dni', 'DNI'], ['cargo', 'Cargo'], ['tipo', 'Tipo'], ['supervisor', 'Supervisor'], ['zona', 'Zona'], ['cuenta', 'Cuenta'], ['departamento', 'Departamento'], ['ciudad', 'Ciudad'], ['canal', 'Canal'], ['tienda', 'Tienda'], ['tipo_uso', 'Tipo Uso'], ['fecha_asignacion', 'F. Asignación'], ['__monto', 'Monto S/'], ['estado', 'Estado'], ['observaciones', 'Observaciones']];
  /* v161: pedido del usuario — la fecha salía cruda ("2026-10-15T05:00:00.000Z"). Todo valor pasa
   * ahora por displayImportValue (fechas con el formato del sistema, mayúsculas, IMEI completo),
   * igual que las tablas de pantalla. */
  function notificationEmailValue_(row, key) {
    if (key === '__monto') return row.monto != null && row.monto !== '' ? formatMoney(row.monto) : (row.valor != null && row.valor !== '' ? formatMoney(row.valor) : '');
    let raw;
    if (key === 'estado') raw = row.estado || row.estado_proceso || '';
    else if (key === 'n_linea') raw = row.n_linea || row.imei_nuevo || '';
    else if (key === 'fecha_asignacion') raw = row.fecha_asignacion || row.fecha_incidente || row.fecha_ingreso || '';
    else raw = row[key] != null ? row[key] : '';
    if (raw === '' || raw == null) return '';
    const shown = typeof displayImportValue === 'function' ? displayImportValue(raw, key) : raw;
    return shown == null ? '' : shown;
  }
  /* v45: la tarjeta de destinatario usaba SIEMPRE first.responsable, es decir "quién tiene
   * el equipo asignado" — pero si buscas/seleccionas por SUPERVISOR (p. ej. "Henry Rubio"),
   * ese nombre está en row.supervisor, no en row.responsable (que es otra persona: quien
   * tiene el dispositivo). Por eso el correo mostraba datos de un tercero ajeno al
   * destinatario buscado. Ahora se guarda, junto con cada fila seleccionada, qué campo fue
   * el que realmente coincidió con el texto buscado (detectMatchField_ más abajo), y la
   * tarjeta de destinatario se arma desde ESE campo. */
  function buildNotificationEmailHtml_(typeLabel, messageText, entries) {
    const rows = entries.map(function (e) { return e.row; });
    const columns = EMAIL_TABLE_FIELDS.filter(function (col) { return rows.some(function (row) { return String(notificationEmailValue_(row, col[0]) || '').trim() !== ''; }); });
    const first = entries[0] || null, multi = entries.length > 1;
    const recipientField = first ? (first.matchField || 'responsable') : 'responsable';
    /* v161: la tarjeta del destinatario también va en mayúsculas como el resto del sistema. */
    const upText_ = function (v) { return typeof displayImportValue === 'function' && v ? String(displayImportValue(v, 'responsable')) : v; };
    const recipientName = !first ? '' : multi ? entries.length + ' registros seleccionados' : upText_(first.row[recipientField] || first.row.responsable || first.row.imei || '');
    const recipientRole = multi ? '' : !first ? '' : (recipientField === 'supervisor' ? 'SUPERVISOR' : upText_(first.row.cargo || ''));
    const recipientZone = multi ? '' : !first ? '' : upText_(first.row.zona || '');
    const tableHtml = !rows.length ? '' : '<table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:4px"><thead><tr>' + columns.map(function (c) { return '<th style="text-align:left;padding:8px 10px;background:#eef2ff;color:#0c1657;border-bottom:2px solid #c7d2fe">' + safe(c[1]) + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.map(function (row, i) { return '<tr style="background:' + (i % 2 ? '#f8fafc' : '#fff') + '">' + columns.map(function (c) { return '<td style="padding:7px 10px;border-bottom:1px solid #e2e8f0">' + safe(notificationEmailValue_(row, c[0])) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>';
    /* v139: pedido del usuario — mismo problema y misma solución que _lduEmailTemplate_
     * (admin-service.gs): un <div> con "linear-gradient" y "margin:0 auto" no se ve igual en
     * los clientes de correo reales (Gmail sobre todo en móvil lo mostraba sin encabezado de
     * color y con las filas pegadas). Se pasa a <table> con colores sólidos de css/tokens.css
     * para que el correo se vea consistente con el resto del sistema en cualquier bandeja. */
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f6fb;padding:28px 16px;font-family:Segoe UI,Arial,sans-serif">' +
      '<tr><td align="center">' +
      '<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#ffffff;border:1px solid #dbe4f0;border-radius:12px;overflow:hidden">' +
      '<tr><td style="background:#0c1657;padding:22px 26px">' +
      '<table role="presentation" cellpadding="0" cellspacing="0"><tr>' +
      '<td style="width:38px;height:38px;background:#415fff;border-radius:9px;text-align:center;vertical-align:middle;font-size:18px">⚠️</td>' +
      '<td style="padding-left:12px;vertical-align:middle">' +
      '<div style="font:800 16px/1.2 Segoe UI,Arial,sans-serif;color:#ffffff">Sistema de Gestión LDU</div>' +
      '<div style="font:600 11px/1.4 Segoe UI,Arial,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#c7d2fe;margin-top:2px">' + safe(typeLabel) + '</div>' +
      '</td></tr></table></td></tr>' +
      '<tr><td style="height:4px;background:#415fff;font-size:0;line-height:0">&nbsp;</td></tr>' +
      (recipientName ? '<tr><td style="background:#eef2ff;padding:14px 26px;border-bottom:1px solid #dbe4f0"><div style="font:800 14px/1.4 Segoe UI,Arial,sans-serif;color:#0c1657">' + safe(recipientName) + '</div>' + (recipientRole ? '<div style="font:400 12px/1.5 Segoe UI,Arial,sans-serif;color:#475569">' + safe(recipientRole) + '</div>' : '') + (recipientZone ? '<div style="font:400 12px/1.5 Segoe UI,Arial,sans-serif;color:#475569">Zona: ' + safe(recipientZone) + '</div>' : '') + '</td></tr>' : '') +
      '<tr><td style="padding:18px 26px 6px;font:400 13px/1.6 Segoe UI,Arial,sans-serif;color:#172554">' + safe(messageText).replace(/\n/g, '<br>') + '</td></tr>' +
      (tableHtml ? '<tr><td style="padding:10px 26px 16px"><div style="border:1px solid #dbe4f0;border-radius:8px;overflow:hidden">' + tableHtml + '</div></td></tr>' : '') +
      '<tr><td style="background:#fef3c7;padding:14px 26px;font:400 12px/1.6 Segoe UI,Arial,sans-serif;color:#92400e;border-top:1px solid #fde68a"><b>NOTA:</b> Todo bien, herramienta, material o equipo asignado al personal es de responsabilidad directa del colaborador mientras se encuentre bajo su custodia, siendo obligatorio su cuidado, uso adecuado y correcta conservación.</td></tr>' +
      '<tr><td style="padding:18px 26px 6px;font:400 13px/1.5 Segoe UI,Arial,sans-serif;color:#172554">Saludos,<br>Sistema de Gestión LDU</td></tr>' +
      '<tr><td style="padding:14px 26px;font:400 10px/1.6 Segoe UI,Arial,sans-serif;color:#94a3b8;text-align:center;border-top:1px solid #e2e8f0">Este correo fue enviado por el Sistema de Gestión LDU.<br>Por favor, no responda a este correo.</td></tr>' +
      '</table></td></tr></table>';
  }
  window.renderNotifications = renderNotifications = async function () {
    document.querySelector('#app').innerHTML = '<section class="section v37-notifications"><div class="section-head"><h2>🔔 Notificaciones</h2><button class="btn secondary" id="v37-nrefresh">🔄 Actualizar</button></div><div class="section-body"><div class="toolbar"><input id="v37-nq" class="input search-field" placeholder="🔍 Buscar IMEI, responsable, supervisor o modelo..."><select id="v37-nmodule" class="select"><option value="">Todos los módulos</option><option>Inventario LDU</option><option>Modelos Ant. A</option><option>Modelos Ant. B</option><option>Stock</option><option>Incidencias</option></select></div><div id="v37-ncards"></div><div id="v37-nresults"><div class="empty">Escribe un término para buscar.</div></div><div id="v37-nselected-summary" class="notification-selected empty">Ningún registro seleccionado.</div></div></section><section class="section v37-notification-compose"><div class="section-head"><h3>📤 Redactar y enviar</h3></div><form id="v37-nform" class="device-form"><div class="form-grid"><label class="full-field"><span>Tipo de notificación</span><select class="select" name="tipo" id="v37-ntipo">' + NOTIFICATION_TYPES.map(function (t) { return '<option value="' + safe(t[0]) + '">' + safe(t[1]) + '</option>'; }).join('') + '</select></label><label class="full-field"><span>Destinatarios (1 a 4 correos) *</span><input class="input" name="destinatario" required></label><label><span>CC</span><input class="input" name="cc"></label><label><span>Asunto</span><input class="input" name="asunto" required></label><label class="full-field"><span>Mensaje</span><textarea class="input" name="mensaje" rows="4"></textarea></label></div><div id="v37-nmsg"></div><div class="form-actions"><button type="button" class="btn secondary" id="v37-npreview" data-v37-mail-preview="1">👁️ Vista previa</button><button class="btn" type="submit">📤 Enviar correo</button><button class="btn secondary" type="reset">🗑️ Limpiar</button></div></form></section>';
    let rows = null, sequence = 0; const selected = new Map();
    const fields = ['modulo', 'imei', 'marca', 'modelo', 'responsable', 'dni', 'supervisor', 'zona', 'cuenta', 'departamento', 'tienda', 'monto', 'estado'];
    /* Misma prioridad conceptual que Buscador: si el texto buscado matchea el campo
     * "supervisor" de la fila, quien te interesa notificar es ese supervisor, no el
     * responsable/tenedor del equipo (aunque ambos existan en la misma fila). */
    const detectMatchField_ = function (row, q) { if (!q) return 'responsable'; const priority = ['supervisor', 'responsable', 'nombre']; for (let i = 0; i < priority.length; i++) { const field = priority[i]; if (row[field] && normalize(row[field]).includes(q)) return field; } return 'responsable'; };
    const NOTIFICATION_CARD_FIELDS = [['📱 IMEI', 'imei'], ['📱 MODELO', 'modelo'], ['📦 MÓDULO', 'modulo'], ['📊 ESTADO', 'estado'], ['👤 RESPONSABLE', 'responsable'], ['🪪 DNI', 'dni'], ['👤 SUPERVISOR', 'supervisor'], ['📍 ZONA', 'zona'], ['🏢 CUENTA', 'cuenta'], ['🗺️ DEPARTAMENTO', 'departamento'], ['🏙️ CIUDAD', 'ciudad'], ['🏪 TIENDA', 'tienda'], ['📅 FECHA ASIGNACIÓN', 'fecha_asignacion'], ['📋 MODALIDAD', 'modalidad'], ['📄 DOC. AUTORIZACIÓN', 'doc_autorizacion'], ['💰 MONTO S/', 'monto']];
    const applyType = function () { const type = NOTIFICATION_TYPES.find(function (t) { return t[0] === document.querySelector('#v37-ntipo').value; }) || NOTIFICATION_TYPES[0]; document.querySelector('#v37-nform [name="asunto"]').value = type[1].replace(/^[^\s]+\s/, '') + ' — Sistema LDU'; const msgField = document.querySelector('#v37-nform [name="mensaje"]'); if (!msgField.dataset.touched) msgField.value = type[2]; };
    document.querySelector('#v37-ntipo').onchange = applyType; applyType();
    document.querySelector('#v37-nform [name="mensaje"]').addEventListener('input', function () { this.dataset.touched = '1'; });
    /* El historial (tabla con Fecha/Tipo/Asunto/Destinatario/Zona/Rol/Correo/CC/Remitente/
     * Estado) lo arma installNotificationHistory()/loadNotificationHistory() más abajo en
     * este mismo archivo — se auto-inserta la primera vez que detecta '.v37-notifications'
     * en el DOM, así que no hace falta duplicar esa carga aquí. */
    /* v45: antes esta zona era una línea de texto plano con la lista de IMEI seleccionados;
     * ahora muestra, para cada registro elegido, una tarjeta detallada con el mismo formato
     * que usa Buscador para el detalle de un IMEI (misma lista de campos, mismas clases
     * .cards.compact/.metric). */
    const renderSelectedSummary = function () {
      const host = document.querySelector('#v37-nselected-summary'); const list = Array.from(selected.values());
      if (!list.length) { host.className = 'notification-selected empty'; host.textContent = 'Ningún registro seleccionado.'; return; }
      host.className = 'notification-selected';
      host.innerHTML = '<h4>' + list.length + ' registro' + (list.length === 1 ? '' : 's') + ' seleccionado' + (list.length === 1 ? '' : 's') + '</h4>' + list.map(function (entry) {
        const label = entry.matchField === 'supervisor' ? '👤 Coincide como supervisor' : entry.matchField === 'nombre' ? '👤 Coincide como nombre' : '👤 Coincide como responsable';
        return '<div class="v37-selected-card"><div class="v37-selected-card-label">' + label + '</div><div class="cards compact v36-card-grid">' + NOTIFICATION_CARD_FIELDS.map(function (field) { return '<div class="metric"><strong>' + cardValue(entry.row, field[1]) + '</strong><span>' + field[0] + '</span></div>'; }).join('') + '</div></div>';
      }).join('');
    };
    const draw = async function () {
      const q = normalize(document.querySelector('#v37-nq').value), module = document.querySelector('#v37-nmodule').value, token = ++sequence;
      if (!q) { document.querySelector('#v37-ncards').innerHTML = ''; document.querySelector('#v37-nresults').innerHTML = '<div class="empty">Escribe un término para buscar.</div>'; return; }
      document.querySelector('#v37-nresults').innerHTML = '<div class="loading">Buscando...</div>';
      try {
        if (!rows) { const r = await Promise.all([api('listDevices'), api('listStock'), api('listIncidents')]); rows = canonicalRows(r[0].data, r[1].data, r[2].data); }
        if (token !== sequence) return;
        const out = rows.filter(function (row) { return (!module || row.modulo === module) && Object.keys(row).some(function (key) { return key.charAt(0) !== '_' && normalize(row[key]).includes(q); }); });
        /* v102: antes esta zona SIEMPRE mostraba solo el resumen agregado (conteo/monto/
         * criterio), incluso buscando un IMEI exacto — a diferencia de Buscador, que en ese
         * caso muestra una tarjeta detallada del propio registro. Mismo criterio aquí: si el
         * texto buscado es un IMEI (10+ dígitos) y hay una coincidencia exacta, se muestra el
         * detalle completo de esa fila (por módulo — un IMEI con Stock + Incidencia ahora
         * aparece como dos bloques de tarjetas, uno por cada uno). */
        const digits = q.replace(/\D/g, ''), imeiMatches = digits.length >= 10 ? out.filter(function (row) { return String(row.imei || '').replace(/\D/g, '') === digits; }) : [];
        document.querySelector('#v37-ncards').innerHTML = imeiMatches.length ? imeiMatches.map(function (row) { return '<div class="v37-selected-card"><div class="v37-selected-card-label">📦 ' + safe(row.modulo || '—') + '</div><div class="cards compact v36-card-grid">' + NOTIFICATION_CARD_FIELDS.map(function (field) { return '<div class="metric"><strong>' + cardValue(row, field[1]) + '</strong><span>' + field[0] + '</span></div>'; }).join('') + '</div></div>'; }).join('') : (out.length ? '<div class="cards compact v37-notification-cards"><div class="metric"><strong>' + out.length + '</strong><span>📊 REGISTROS ENCONTRADOS</span></div><div class="metric"><strong>' + formatMoney(out.reduce(function (sum, row) { return sum + Number(row.monto || row.valor || 0); }, 0)) + '</strong><span>💰 MONTO TOTAL</span></div><div class="metric"><strong>' + safe(q) + '</strong><span>🔎 CRITERIO</span></div></div>' : '');
        document.querySelector('#v37-nresults').innerHTML = out.length ? '<div class="table-wrap"><table><thead><tr><th></th>' + fields.map(function (f) { return '<th>' + safe(f.replace(/_/g, ' ')) + '</th>'; }).join('') + '</tr></thead><tbody>' + out.map(function (row, i) { return '<tr><td><input type="checkbox" data-v37-select="' + i + '" ' + (selected.has(imei(row) || 'row' + i) ? 'checked' : '') + '></td>' + fields.map(function (f) { return '<td>' + safe(displayImportValue(row[f], f)) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty">Sin coincidencias.</div>';
        document.querySelectorAll('[data-v37-select]').forEach(function (box) { box.onchange = function () { const row = out[Number(box.dataset.v37Select)], key = imei(row) || ('row' + box.dataset.v37Select); if (box.checked) selected.set(key, { row: row, matchField: detectMatchField_(row, q) }); else selected.delete(key); renderSelectedSummary(); }; });
      } catch (error) { errorView('No se pudo cargar Notificaciones', error, 'renderNotifications'); }
    };
    document.querySelector('#v37-nq').oninput = draw; document.querySelector('#v37-nmodule').onchange = draw; document.querySelector('#v37-nrefresh').onclick = renderNotifications;
    const currentTypeLabel = function () { return (NOTIFICATION_TYPES.find(function (t) { return t[0] === document.querySelector('#v37-ntipo').value; }) || NOTIFICATION_TYPES[0])[1]; };
    document.querySelector('#v37-npreview').onclick = function () { const html = buildNotificationEmailHtml_(currentTypeLabel(), document.querySelector('#v37-nform [name="mensaje"]').value, Array.from(selected.values())); const drawer = document.createElement('div'); drawer.className = 'drawer'; drawer.innerHTML = '<aside class="drawer-card v37-mail-preview"><div class="section-head"><h2>👁️ Vista previa del correo</h2><button class="btn secondary" data-v37-mail-close>✕</button></div><div class="v37-mail-body">' + html + '</div></aside>'; document.body.appendChild(drawer); drawer.querySelector('[data-v37-mail-close]').onclick = function () { drawer.remove(); }; };
    document.querySelector('#v37-nform').onsubmit = async function (event) {
      event.preventDefault();
      const form = new FormData(event.target), recipients = String(form.get('destinatario') || '').split(',').map(function (value) { return value.trim(); }).filter(Boolean), msg = document.querySelector('#v37-nmsg'), selectedEntries = Array.from(selected.values());
      if (recipients.length < 1 || recipients.length > 4) { msg.textContent = 'Ingresa entre 1 y 4 destinatarios.'; return; }
      msg.textContent = 'Enviando...';
      const html = buildNotificationEmailHtml_(currentTypeLabel(), form.get('mensaje') || '', selectedEntries);
      const first = selectedEntries[0] ? selectedEntries[0].row : {};
      const result = await api('sendNotification', { notification: { tipo: currentTypeLabel(), asunto: form.get('asunto'), destinatario: recipients.join(','), zona: first.zona || '', rol: first.cargo || '', cc: form.get('cc'), mensaje: html, imeis: selectedEntries.map(function (e) { return e.row.imei; }).filter(Boolean) }, userId:lduUserId()});
      msg.textContent = result && result.status === 'ok' ? '✅ Notificación enviada y registrada.' : (result && result.message || 'No se pudo enviar.');
      if (result && result.status === 'ok' && typeof loadNotificationHistory === 'function') loadNotificationHistory();
    };
  };

  const stablePreview = window.previewImport;
  if (typeof stablePreview === 'function') window.previewImport = previewImport = async function (file, module, card) {
    if (!window.XLSX && typeof window.ensureXlsx === 'function') await window.ensureXlsx();
    const msg = card && card.querySelector('[data-message]');
    try { const book = XLSX.read(await file.arrayBuffer(), { type: 'array' }), raw = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { defval: '' }), rows = canonicalizeImportRows(raw, module); if (!rows.length) throw Error('El archivo no contiene registros.'); const drawer = document.createElement('div'); drawer.className = 'drawer'; drawer.innerHTML = '<aside class="drawer-card import-preview-card"><div class="section-head"><h2>📋 Vista previa — ' + safe(file.name) + '</h2><button class="btn secondary" data-v37-close>✕</button></div><p>Registros detectados: <strong>' + rows.length + '</strong></p>' + table(rows.slice(0, 10), Object.keys(rows[0])) + '<progress data-v37-progress max="100" value="0" style="width:100%"></progress><div data-v37-progress-text>Listo para importar.</div><div data-v37-result></div><div class="form-actions"><button class="btn secondary" data-v37-cancel>Cancelar</button><button class="btn" data-v37-confirm>📥 Importar</button></div></aside>'; document.body.appendChild(drawer); const close = function () { drawer.remove(); }; drawer.querySelector('[data-v37-close]').onclick = close; drawer.querySelector('[data-v37-cancel]').onclick = close;
      drawer.querySelector('[data-v37-confirm]').onclick = async function () { const button = this, progress = drawer.querySelector('[data-v37-progress]'), status = drawer.querySelector('[data-v37-progress-text]'), result = drawer.querySelector('[data-v37-result]'), rejected = []; let nuevos = 0, actualizados = 0, errores = 0; button.disabled = true; for (let start = 0, batchNo = 1; start < rows.length; start += 50, batchNo++) { const batch = rows.slice(start, start + 50), ids = batch.map(function (row) { return row.imei || row.imei_original || 'IMEI no identificado'; }); status.textContent = 'Procesando lote ' + batchNo + ' · ' + Math.min(start + batch.length, rows.length) + ' de ' + rows.length + ' registros'; try { const response = await api('importRows', { module, rows: batch, userId:lduUserId()}), data = response && response.data || {}, details = data.rejectedRows || []; nuevos += Number(data.imported || data.inserted || data.nuevos || 0); actualizados += Number(data.updated || data.actualizados || 0); if (details.length) details.forEach(function (item) { rejected.push({ imei: item.imei || item.IMEI || item.imei_original || 'IMEI no identificado', reason: item.reason || item.motivo || item.message || 'Motivo no informado' }); }); if (response.status !== 'ok' && !details.length) errores += ids.length; errores += Number(data.errorCount || data.errorsCount || 0); } catch (error) { ids.forEach(function (imei) { rejected.push({ imei: imei, reason: error.message || 'Error de comunicación' }); }); errores += batch.length; } progress.value = Math.round(Math.min(start + batch.length, rows.length) * 100 / rows.length); result.textContent = 'Procesados: ' + Math.min(start + batch.length, rows.length) + ' · Nuevos: ' + nuevos + ' · Actualizados: ' + actualizados + ' · Rechazados: ' + rejected.length + ' · Errores: ' + errores; } progress.value = 100; status.textContent = '✅ Finalizado'; result.innerHTML = '<strong>Resumen:</strong> Procesados: ' + rows.length + ' · Nuevos: ' + nuevos + ' · Actualizados: ' + actualizados + ' · Rechazados: ' + rejected.length + ' · Errores: ' + errores + (rejected.length ? '<div class="v37-rejected-list"><strong>IMEI rechazados:</strong><ul>' + rejected.map(function (item) { return '<li>' + safe(item.imei) + ' — ' + safe(item.reason) + '</li>'; }).join('') + '</ul></div>' : ''); button.disabled = false; };
    } catch (error) { if (msg) msg.textContent = 'Error: ' + error.message; else throw error; }
  };

  const dashboardWithRules = window.renderDashboard;
  if (typeof dashboardWithRules === 'function') window.renderDashboard = renderDashboard = async function () { await dashboardWithRules(); const incidentHead = document.querySelector('.dashboard-incidents .section-head'); if (incidentHead) { [...incidentHead.querySelectorAll('button')].filter(function (b) { return /Ver todo/i.test(b.textContent); }).forEach(function (b) { b.remove(); }); let actions = incidentHead.querySelector('.v37-dashboard-actions'); if (!actions) { actions = document.createElement('div'); actions.className = 'v37-dashboard-actions'; incidentHead.appendChild(actions); } if (!actions.querySelector('[data-v37-inc-export]')) { const b = document.createElement('button'); b.className = 'btn secondary'; b.textContent = '📤 Exportar'; b.dataset.v37IncExport = '1'; b.onclick = function () { exportRows(state.incidents || [], 'incidencias-dashboard'); }; actions.appendChild(b); } if (!actions.querySelector('[data-v37-inc-module]')) { const b = document.createElement('button'); b.className = 'btn secondary'; b.textContent = '📋 Ver módulo'; b.dataset.v37IncModule = '1'; b.onclick = function () { navigate('incidents'); }; actions.appendChild(b); } } document.querySelectorAll('.stock-summary .stock-group table').forEach(function (node) { const heads = [...node.querySelectorAll('thead th')].map(function (x) { return normalize(x.textContent); }), si = heads.indexOf('STOCK'), ri = heads.findIndex(function (x) { return x.includes('EN INV') || x.includes('REGISTR') || x.includes('SISTEMA'); }); if (si < 0 || ri < 0) return; node.querySelectorAll('tbody tr').forEach(function (row) { const cells = row.querySelectorAll('td'), stock = Number(String(cells[si].textContent).replace(/[^0-9.-]/g, '')), registered = Number(String(cells[ri].textContent).replace(/[^0-9.-]/g, '')), difference = registered - stock, target = cells[cells.length - 1]; if (!target) return; if (difference === 0) target.textContent = '✅'; else if (difference > 0) target.textContent = difference + '+'; else target.textContent = String(Math.abs(difference)); target.classList.toggle('v37-surplus', difference > 0); target.classList.toggle('v37-missing', difference < 0); target.classList.toggle('v37-complete', difference === 0); }); }); };

  const baseSearch = window.renderSearch;
  if (typeof baseSearch === 'function') window.renderSearch = renderSearch = async function () { await baseSearch(); const host = document.querySelector('#v36-results'); if (!host) return; const addActions = function () { const tableNode = host.querySelector('table'); if (!tableNode || tableNode.querySelector('[data-v37-actions-head]')) return; const head = tableNode.querySelector('thead tr'); if (!head) return; const th = document.createElement('th'); th.textContent = 'ACCIONES'; th.dataset.v37ActionsHead = '1'; head.appendChild(th); const rows = window.__searchRows || []; tableNode.querySelectorAll('tbody tr').forEach(function (tr, index) { const cell = document.createElement('td'); cell.className = 'row-actions'; const row = rows[index]; cell.innerHTML = '<button type="button" class="btn secondary" data-v37-search-view>👁️</button><button type="button" class="btn secondary" data-v37-search-history>📋</button><button type="button" class="btn secondary" data-v37-search-edit>✏️</button>'; tr.appendChild(cell); cell.querySelector('[data-v37-search-view]').onclick = function () { showDetail(row); }; cell.querySelector('[data-v37-search-history]').onclick = function () { state.historyImei = row.imei || row.imei_original; navigate('history'); }; cell.querySelector('[data-v37-search-edit]').onclick = function () { if ((row.id_incidencia || row.incident_id) && typeof openIncidentForm === 'function') openIncidentForm(row); else if (typeof openDeviceForm === 'function') openDeviceForm(row); }; }); }; addActions(); const observer = new MutationObserver(addActions); observer.observe(host, { childList: true, subtree: true }); };

  const baseStock = window.renderStock;
  if (typeof baseStock === 'function') window.renderStock = renderStock = async function () { await baseStock(); const unique = new Set((state.devices || []).map(function (row) { return imei(row); }).filter(Boolean)); const stock = new Set((state.stock || []).map(function (row) { return imei(row); }).filter(Boolean)); const noVivo = [...unique].filter(function (id) { return !stock.has(id); }).length; document.querySelectorAll('.metric').forEach(function (metric) { if (/IMEI NO VIVO/i.test(metric.textContent || '')) { const value = metric.querySelector('strong'); if (value) value.textContent = noVivo; } }); };

  async function validateImeiForm(form, fieldName) { const input = form && form.querySelector('[name="' + fieldName + '"]'); if (!input) return true; const raw = String(input.value || '').replace(/\D/g, ''); if (!raw) return true; const note = form.querySelector('[data-v38-imei-note]') || Object.assign(document.createElement('div'), { dataset: { v38ImeiNote: '1' }, className: 'form-note' }); if (!note.parentNode) input.closest('label')?.after(note); const result = await api('lookupImei', { imei: raw }), data = result && result.data || {}, found = data.device || data.stock, submit = form.querySelector('button[type="submit"]'); if (!found) { form.dataset.imeiDuplicate = '0'; if (submit) submit.disabled = false; note.textContent = '✅ IMEI disponible para registrar.'; return true; } const group = found.grupo || (typeof groupFor === 'function' ? groupFor(found.modelo) : '—'), moduleName = found.modulo || found.hoja_origen || found.source_sheet || (data.device ? 'Inventario LDU' : 'Stock'), fields = { marca: found.marca, modelo: found.modelo, n_linea: found.n_linea, responsable: found.responsable || found.nombre, dni: found.dni, cargo: found.cargo, tipo: found.tipo, supervisor: found.supervisor, zona: found.zona, cuenta: found.cuenta, departamento: found.departamento, ciudad: found.ciudad, canal: found.canal, tienda: found.tienda, tipo_uso: found.tipo_uso, monto: found.monto || found.valor, valor: found.monto || found.valor, estado: found.estado, estado_proceso: found.estado_proceso, fecha_asignacion: found.fecha_asignacion, fecha_incidente: found.fecha_incidente }; Object.keys(fields).forEach(function (key) { const control = form.querySelector('[name="' + key + '"]'); if (control && fields[key] != null && fields[key] !== '') { if (control.tagName === 'SELECT' && ![...control.options].some(function (option) { return String(option.value) === String(fields[key]); })) { const option = document.createElement('option'); option.value = fields[key]; option.textContent = fields[key]; control.appendChild(option); } control.value = fields[key]; } }); form.dataset.imeiDuplicate = '1'; if (submit) submit.disabled = true; note.textContent = '⚠️ IMEI ya registrado. Se cargó la información disponible y no se permite crear un duplicado.'; alert('⚠️ IMEI ya se encuentra registrado\n\n📱 IMEI: ' + raw + '\n📦 Grupo: ' + group + '\n📱 Modelo: ' + (found.modelo || '—') + '\n💰 Monto: ' + formatMoney(found.monto || found.valor || 0) + '\n📊 Estado: ' + (found.estado || found.estado_proceso || '—') + '\n📦 Módulo: ' + moduleName); return false; }
  /* v110: BUG DE RAÍZ del punto "no puedo crear/editar un IMEI que solo está en Stock" —
   * este wrapper de openDeviceForm agregaba un SEGUNDO manejador de blur sobre el mismo campo
   * IMEI (además del que ya trae openDeviceForm en app.js) que llamaba a validateImeiForm().
   * validateImeiForm trataba found = data.device || data.stock como "duplicado" en TODOS los
   * casos, deshabilitaba el guardado (form.dataset.imeiDuplicate='1') y SOBRESCRIBÍA
   * form.onsubmit para bloquear el envío con un alert — sin importar que app.js ya hubiera
   * resuelto correctamente la situación (autocompletar y, si es un dispositivo real, cambiar
   * a modo "Editar"). Resultado: cualquier IMEI que ya existiera en Stock (o incluso como
   * dispositivo real, al abrir "+ Dispositivo" y tipear su IMEI) quedaba con el botón Guardar
   * bloqueado permanentemente, sin ninguna forma de completar su ficha de Inventario. app.js
   * ya cubre este caso de forma correcta por sí solo (ver el comentario de openDeviceForm ahí),
   * así que este wrapper duplicado y conflictivo se elimina en vez de parchearlo. */
  const baseIncidentForm = window.openIncidentForm;
  if (typeof baseIncidentForm === 'function') window.openIncidentForm = openIncidentForm = function (existing) { baseIncidentForm(existing); if (existing && (existing.id_incidencia || existing.incident_id || existing.id)) return; const form = document.querySelector('#incident-form'); if (!form) return; const input = form.querySelector('[name="imei_original"]'); input.addEventListener('blur', function () { validateImeiForm(form, 'imei_original'); }); const originalSubmit = form.onsubmit; form.onsubmit = function (event) { if (form.dataset.imeiDuplicate === '1') { event.preventDefault(); alert('⚠️ No se puede registrar una incidencia con un IMEI ya registrado.'); return; } return originalSubmit ? originalSubmit.call(this, event) : undefined; }; };
  const baseHistory = window.renderHistory;
  if (typeof baseHistory === 'function') window.renderHistory = renderHistory = async function () { await baseHistory(); const updateAmount = function () { const rows = window.__historyRows || [], record = rows.find(function (row) { return (row.monto != null && row.monto !== '') || (row.valor != null && row.valor !== ''); }), metric = [...document.querySelectorAll('#v36-hcards .metric')].find(function (node) { return /MONTO TOTAL/i.test(node.textContent || ''); }); if (metric && record) metric.querySelector('strong').textContent = formatMoney(record.monto || record.valor); }; const input = document.querySelector('#v36-hq'); if (input) input.addEventListener('input', function () { setTimeout(updateAmount, 0); }); setTimeout(updateAmount, 0); };

  const installNotificationPreview = function () { const form = document.querySelector('#v37-nform'), actions = form && form.querySelector('.form-actions'); if (!actions || actions.querySelector('[data-v37-mail-preview]')) return; const button = document.createElement('button'); button.type = 'button'; button.className = 'btn secondary'; button.dataset.v37MailPreview = '1'; button.textContent = '👁️ Vista previa'; actions.insertBefore(button, actions.firstChild); button.onclick = function () { const data = new FormData(form), drawer = document.createElement('div'); drawer.className = 'drawer'; drawer.innerHTML = '<aside class="drawer-card v37-mail-preview"><div class="section-head"><h2>👁️ Vista previa del correo</h2><button class="btn secondary" data-v37-mail-close>✕</button></div><div class="form-note"><b>Tipo:</b> ' + safe(data.get('tipo')) + '<br><b>Para:</b> ' + safe(data.get('destinatario')) + '<br><b>Asunto:</b> ' + safe(data.get('asunto')) + '</div><div class="v37-mail-body">' + safe(data.get('mensaje')).replace(/\n/g, '<br>') + '</div></aside>'; document.body.appendChild(drawer); drawer.querySelector('[data-v37-mail-close]').onclick = function () { drawer.remove(); }; }; };
  /* v42: desactivada — auto-seleccionaba la primera fila de resultados haciéndole click,
   * pensada para el flujo anterior de "una fila = un registro"; con selección múltiple por
   * checkbox (ver renderNotifications más arriba) ya no aplica y además ya no hay ningún
   * onclick en las filas de esa tabla al que enganchar el click simulado. */
  const autoSelectNotification = function () {};
  /* v38: installStockTotals quedó deshabilitada — matcheaba CUALQUIER <section> cuyo texto
   * contuviera "RESUMEN DE STOCK POR MODELO" (incluido #app completo, que envuelve TODO el
   * Dashboard), así que le agregaba una fila TOTAL a TODAS las tablas de la página (incluidas
   * "Últimos dispositivos" / "Incidencias recientes", donde no correspondía) y además borraba
   * la fila TOTAL ya construida y bien estilizada (clase total-row, ver components.css) que
   * arma stockSummary(), reemplazándola por un tfoot sin ese estilo. stockSummary() ya entrega
   * su propia fila TOTAL correctamente clasificada; no hace falta reconstruirla aquí. */
  const installStockTotals = function () {};
  const v37DataObserver = new MutationObserver(function () { v37DataObserver.disconnect(); autoSelectNotification(); installStockTotals(); v37DataObserver.observe(document.querySelector('#app'), { childList: true, subtree: true }); }); v37DataObserver.observe(document.querySelector('#app'), { childList: true, subtree: true });
  const notificationHistoryColumns = [['timestamp', '📅 FECHA'], ['type', '🔔 TIPO'], ['subject', '📄 ASUNTO'], ['recipient', '👤 DESTINATARIO'], ['zona', '📍 ZONA'], ['role', '💼 ROL'], ['email', '📧 CORREO'], ['cc', '📨 CC'], ['sender', '✉️ REMITENTE'], ['status', '✅ ESTADO']];
  const notificationAliases = { timestamp: ['timestamp', 'fecha'], type: ['type', 'tipo'], subject: ['subject', 'asunto'], recipient: ['recipient', 'destinatario'], zona: ['zona'], role: ['role', 'rol'], email: ['email', 'correo'], cc: ['cc'], sender: ['sender', 'remitente'], status: ['status', 'estado'] };
  const renderNotificationHistory = function (target, rows) { rows = Array.isArray(rows) ? rows : []; target.innerHTML = rows.length ? '<div class="table-wrap v37-notification-history-table"><table><thead><tr>' + notificationHistoryColumns.map(function (col) { return '<th>' + col[1] + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.map(function (row) { return '<tr>' + notificationHistoryColumns.map(function (col) { const aliases = notificationAliases[col[0]] || [col[0]], value = aliases.reduce(function (found, key) { return found !== '' && found != null ? found : (row[key] == null ? '' : row[key]); }, ''); return '<td>' + safe(displayImportValue(value, col[0])) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty">No hay notificaciones enviadas.</div>'; };
  const loadNotificationHistory = async function () { const target = document.querySelector('#v37-nhistory'); if (!target) return; const button = document.querySelector('#v37-nhistory-refresh'); if (button) button.disabled = true; target.innerHTML = '<div class="loading">Cargando historial de notificaciones...</div>'; try { const response = await api('listNotifications'); renderNotificationHistory(target, response && response.data || []); } catch (error) { target.innerHTML = '<div class="empty error">No se pudo cargar el historial de notificaciones: ' + safe(error.message) + '</div>'; } finally { if (button) button.disabled = false; } };
  const installNotificationHistory = function () { const app = document.querySelector('#app'); if (!app || !document.querySelector('.v37-notifications') || document.querySelector('#v37-notification-history')) return; const section = document.createElement('section'); section.className = 'section v37-notification-history'; section.id = 'v37-notification-history'; section.innerHTML = '<div class="section-head"><h2>📋 Historial de Notificaciones Enviadas</h2><button type="button" class="btn secondary" id="v37-nhistory-refresh">🔄 Actualizar</button></div><div class="section-body"><div id="v37-nhistory"></div></div>'; app.appendChild(section); document.querySelector('#v37-nhistory-refresh').onclick = loadNotificationHistory; loadNotificationHistory(); };
  const appObserver = new MutationObserver(function () { installNotificationPreview(); installNotificationHistory(); }); appObserver.observe(document.querySelector('#app'), { childList: true, subtree: true }); installNotificationPreview(); installNotificationHistory();

  /* v53: oculta del menú lo que el rol actual no puede usar, según la tabla de permisos real
   * del backend (LDU_ACTION_ROLES_ en api.gs) — esto es solo para no confundir con botones
   * que de todas formas el servidor va a rechazar; quien realmente decide es el backend, no
   * este oscurecimiento visual. No se usa un MutationObserver sobre <body> a propósito (sería
   * caro, se dispararía en cada re-render de cualquier tabla grande) — basta con reaplicar al
   * arrancar y cuando cambia la sesión, igual que ya hace profile() en este mismo archivo. */
  /* v128: mismo arreglo que _lduCheckPermission_ (api.gs) y lduCan_ (active-fixes-v105-roles.js)
   * — antes NAV_HIDDEN_BY_ROLE_[role] y role==='Administrador' eran comparaciones EXACTAS; con
   * 'rol' guardado en mayúsculas (bug ya corregido en repository.gs/UPPERCASE_ALL_SHEETS_V119_,
   * pero ya aplicado a datos existentes) esto hacía que un Administrador real cayera al
   * fallback de Consulta y se le ocultaran Eliminar/Importar/Usuarios. Se normaliza el rol a
   * Título antes de buscarlo en la tabla, sin importar cómo haya quedado guardado. */
  const NAV_HIDDEN_BY_ROLE_ = { Administrador: [], Supervisor: ['delete', 'import', 'users'], Operador: ['delete', 'users'], Consulta: ['delete', 'import', 'users'] };
  const lduNormalizeRole_ = function (role) {
    const key = String(role || '').trim().toLowerCase();
    const found = Object.keys(NAV_HIDDEN_BY_ROLE_).find(function (r) { return r.toLowerCase() === key; });
    return found || 'Consulta';
  };
  const applyRolePermissions_ = function () {
    const role = lduNormalizeRole_(_v36CurrentUser_().role);
    const hidden = NAV_HIDDEN_BY_ROLE_[role] || NAV_HIDDEN_BY_ROLE_.Consulta;
    document.querySelectorAll('.nav-item').forEach(function (btn) { btn.style.display = hidden.indexOf(btn.dataset.view) >= 0 ? 'none' : ''; });
    const addDevice = document.querySelector('.top-action.primary');
    if (addDevice) addDevice.style.display = (role === 'Administrador' || role === 'Operador') ? '' : 'none';
    document.body.dataset.lduRole = role;
  };
  document.addEventListener('DOMContentLoaded', applyRolePermissions_);
  document.addEventListener('ldu:session-changed', applyRolePermissions_);
  setTimeout(applyRolePermissions_, 300); setTimeout(applyRolePermissions_, 1200); setTimeout(applyRolePermissions_, 2500);
})();

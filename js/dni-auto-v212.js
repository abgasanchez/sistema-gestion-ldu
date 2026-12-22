/* v212: pedido del usuario — al escribir el DNI en "Nuevo Dispositivo", "Editar Dispositivo" y "Nueva Incidencia" se llenan solos
 * los datos del colaborador y su ubicación con lo último registrado para ese DNI. Todo queda editable y hay un botón "Deshacer".
 * Solo actúa cuando el usuario escribe el DNI (abrir un registro no cambia nada). En Incidencias no se toca "tipo" (es el tipo de
 * incidencia) y los datos vacíos en el sistema no borran lo que ya está en el formulario. */
(function () {
  'use strict';
  var FIELDS = ['responsable', 'cargo', 'tipo', 'supervisor', 'n_linea', 'zona', 'cuenta', 'departamento', 'ciudad', 'canal', 'tienda'];
  var str = function (v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); };
  var tokens = function (v) { return str(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean); };
  var dniOf = function (v) { var d = str(v).replace(/\D/g, ''); return d.length === 7 ? '0' + d : (d.length === 8 ? d : ''); };
  var stamp = function (v) { var t = new Date(v || 0).getTime(); return isFinite(t) ? t : 0; };

  function sources() {
    var snap = typeof window.getLduSnapshot === 'function' ? window.getLduSnapshot(false) : Promise.resolve({});
    var noVivo = state.imeiNoVivo ? Promise.resolve(state.imeiNoVivo)
      : (typeof window.api === 'function' ? window.api('listImeiNoVivo').then(function (r) { return (r && r.data) || []; }) : Promise.resolve([]));
    return Promise.all([snap.catch(function () { return {}; }), noVivo.catch(function () { return []; })]).then(function (res) {
      var s = res[0] || {};
      /* orden de preferencia: equipos, IMEI NO VIVO y por último incidencias (su "tipo" no es el de la persona) */
      return [].concat((s.devices || []).map(function (r) { return { r: r }; }), (res[1] || []).map(function (r) { return { r: r }; }),
        (s.incidents || []).map(function (r) { return { r: r, incident: true }; }));
    });
  }

  function personOf(rows, dni) {
    var mine = rows.filter(function (x) { return dniOf(x.r.dni) === dni; });
    if (!mine.length) return null;
    mine.sort(function (a, b) { return stamp(b.r.actualizado_en || b.r.creado_en) - stamp(a.r.actualizado_en || a.r.creado_en); });
    var person = {};
    FIELDS.forEach(function (f) {
      for (var i = 0; i < mine.length; i++) {
        var x = mine[i], v = f === 'responsable' ? str(x.r.responsable || x.r.nombre_completo || x.r.nombre) : (f === 'tipo' && x.incident ? '' : str(x.r[f]));
        if (v) { person[f] = v; break; }
      }
    });
    /* nombre: el más reciente, salvo que otro registro tenga su versión completa */
    mine.forEach(function (x) {
      var n = str(x.r.responsable || x.r.nombre_completo || x.r.nombre), a = tokens(person.responsable), b = tokens(n);
      if (a.length && b.length > a.length && a.every(function (w) { return b.indexOf(w) >= 0; })) person.responsable = n;
    });
    return person;
  }

  function setValue(el, v) {
    if (el.tagName === 'SELECT') {
      var opt = Array.prototype.filter.call(el.options, function (o) { return tokens(o.value).join(' ') === tokens(v).join(' '); })[0];
      if (!opt) return false;
      v = opt.value;
    }
    if (el.value === v) return false;
    el.value = v;
    return true;
  }

  function attach(form, isIncident) {
    if (!form || form.dataset.dniAuto === '1') return;
    var dni = form.querySelector('[name="dni"]');
    if (!dni) return;
    form.dataset.dniAuto = '1';
    var note = document.createElement('small'); note.className = 'muted'; note.setAttribute('data-dni-hint', '1'); note.style.cssText = 'display:block;margin-top:4px';
    (dni.closest('label') || dni.parentElement).appendChild(note);
    var last = '', undo = [];
    function restore() { undo.forEach(function (u) { if (u.el.value === u.to) u.el.value = u.from; }); undo = []; }
    function apply() {
      var d = dniOf(dni.value);
      if (!d || d === last) { if (!d) { last = ''; note.textContent = ''; } return; }
      last = d;
      note.textContent = 'Buscando datos del DNI…';
      sources().then(function (rows) {
        if (!form.isConnected || dniOf(dni.value) !== d) return;
        /* los datos traídos por el DNI anterior (y no editados) se retiran antes de cargar los del nuevo */
        restore();
        var person = personOf(rows, d);
        if (!person) { note.textContent = 'ℹ️ Ese DNI no tiene datos registrados: complétalos a mano.'; return; }
        FIELDS.forEach(function (f) {
          if (isIncident && f === 'tipo') return;
          var el = form.querySelector('[name="' + f + '"]');
          if (!el || el.readOnly || el.disabled || !person[f]) return;
          var from = el.value;
          if (setValue(el, person[f])) undo.push({ el: el, from: from, to: el.value });
        });
        if (!undo.length) { note.textContent = '✅ Los datos ya coinciden con los registrados para este DNI.'; return; }
        note.innerHTML = '👤 ' + safe(person.responsable || d) + ': ' + undo.length + ' campo(s) llenado(s). Puedes cambiarlos. <button type="button" class="btn secondary" data-dni-undo style="padding:2px 8px;margin-left:6px">↩️ Deshacer</button>';
        note.querySelector('[data-dni-undo]').onclick = function (ev) { ev.preventDefault(); restore(); note.textContent = 'Se restauraron los datos anteriores.'; };
      });
    }
    dni.addEventListener('input', function () { if (str(dni.value).replace(/\D/g, '').length === 8) apply(); });
    dni.addEventListener('change', apply);
  }

  function lastForm(id) { var all = document.querySelectorAll('.drawer ' + id); return all[all.length - 1]; }
  if (typeof openDeviceForm === 'function') {
    var baseDevice = openDeviceForm;
    window.openDeviceForm = openDeviceForm = function (existing) { var r = baseDevice.apply(this, arguments); attach(lastForm('#device-form'), false); return r; };
  }
  if (typeof openIncidentForm === 'function') {
    var baseIncident = openIncidentForm;
    window.openIncidentForm = openIncidentForm = function (existing) { var r = baseIncident.apply(this, arguments); attach(lastForm('#incident-form'), true); return r; };
  }
}());

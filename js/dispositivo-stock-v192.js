/* v192 / v204: el MONTO y el MODELO de un dispositivo salen SIEMPRE del Stock del mismo IMEI, tanto en "Nuevo Dispositivo" como en
 * "Editar Dispositivo" (pedido del usuario: "muchas veces me pide el monto"). Apenas el IMEI tiene 15+ dígitos (o al abrir un equipo
 * existente) el formulario toma el monto y el modelo registrados en Stock, buscándolos primero en los datos ya cargados (instantáneo) y,
 * si no están, en el backend. Cuando el Stock trae monto, el campo queda de solo lectura: ese monto es el que el backend guarda siempre
 * (validators.gs), y para cambiarlo se edita en Stock. Si el IMEI no está en Stock, o el Stock no tiene monto, el campo se deja libre. */
(function () {
  'use strict';
  var base = (typeof openDeviceForm === 'function') ? openDeviceForm : null;
  if (!base) return;
  var d2 = function (v) { return String(v == null ? '' : v).replace(/\D/g, ''); };
  var remote = {};

  function findStock(digits) {
    if (typeof window.getLduSnapshot !== 'function') return Promise.resolve(null);
    return window.getLduSnapshot(false).then(function (s) {
      var st = (s.stock || []).filter(function (r) { return d2(r.imei) === digits || d2(r.imei_2) === digits; })[0];
      if (st) return st;
      if (remote[digits] !== undefined) return remote[digits];
      if (typeof window.api !== 'function') return null;
      return window.api('lookupImei', { imei: digits }).then(function (r) {
        var x = r && r.status === 'ok' && r.data && r.data.stock ? r.data.stock : null;
        remote[digits] = x; return x;
      }).catch(function () { return null; });
    }).catch(function () { return null; });
  }

  function attach(existing) {
    var isEdit = !!(existing && existing.id_dispositivo);
    var drawers = document.querySelectorAll('.drawer'), drawer = drawers[drawers.length - 1], form = drawer && drawer.querySelector('#device-form');
    if (!form) return;
    var imei = form.querySelector('[name="imei"]'), monto = form.querySelector('[name="monto"]'), modelo = form.querySelector('[name="modelo"]');
    if (!imei || !monto) return;
    var hint = document.createElement('small'); hint.className = 'muted'; hint.setAttribute('data-stock-hint', '1'); hint.style.cssText = 'display:block;margin-top:4px';
    (monto.closest('label') || monto.parentElement).appendChild(hint);
    var timer = null, last = '', auto = false;
    function apply() {
      var digits = d2(imei.value);
      if (digits.length < 15 || digits === last) return;
      last = digits;
      /* un monto puesto antes por el Stock de OTRO IMEI se limpia; uno escrito a mano no se toca */
      if (auto) { monto.value = ''; auto = false; }
      monto.readOnly = false; monto.title = '';
      findStock(digits).then(function (st) {
        if (d2(imei.value) !== digits && d2(imei.value) !== last) return;
        if (!st) { hint.textContent = 'ℹ️ Este IMEI no está en Stock: no hay monto por defecto.'; return; }
        var i2f = form.querySelector('[name="imei_2"]');
        /* v197: si lo escrito era el IMEI 2 de un Stock, se reorganiza (solo en alta): IMEI 1 en IMEI y lo escrito pasa a IMEI 2 */
        if (!isEdit && d2(st.imei_2) === digits && d2(st.imei) !== digits) { if (i2f) i2f.value = digits; imei.value = st.imei; last = d2(st.imei); }
        else if (i2f && !i2f.value && st.imei_2) i2f.value = st.imei_2;
        var m = Number(String(st.monto == null ? '' : st.monto).replace(/[^0-9.\-]/g, ''));
        if (m > 0) {
          monto.value = m; auto = true; monto.readOnly = true; monto.title = 'Monto del Stock. Para cambiarlo, edítalo en Stock.';
          monto.dispatchEvent(new Event('input', { bubbles: true }));
          hint.textContent = '💰 Monto del Stock: S/ ' + m.toFixed(2) + ' (se cambia desde Stock)';
        } else hint.textContent = 'ℹ️ El Stock de este IMEI no tiene monto registrado: escríbelo aquí o complétalo en Stock.';
        if (modelo && st.modelo) { modelo.value = st.modelo; modelo.dispatchEvent(new Event('input', { bubbles: true })); }
      });
    }
    imei.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(apply, 300); });
    imei.addEventListener('blur', apply);
    apply();
  }
  window.openDeviceForm = openDeviceForm = function (existing) {
    var r = base.apply(this, arguments);
    try { attach(existing || {}); } catch (e) {}
    return r;
  };
}());

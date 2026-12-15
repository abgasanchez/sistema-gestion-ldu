/* v200: pedido del usuario — "en Nueva Incidencia no se detecta el IMEI 2 de forma automática; el sistema debe detectarlo por
 * defecto, también en Nuevo Dispositivo y en todo el sistema".
 * Antes cada formulario dependía de una consulta aparte al backend que solo comparaba contra la columna IMEI (no contra el IMEI 2)
 * y que solo rellenaba al salir del campo. Ahora, en TODO formulario que tenga un campo IMEI (imei / imei_original) y un campo
 * IMEI 2 (Nuevo Dispositivo, Nueva Incidencia, Nuevo IMEI NO VIVO), apenas el número tiene 15 dígitos:
 *   1) se busca el par primero en los datos ya cargados (Stock, equipos e incidencias: instantáneo) y, si no está, en el backend
 *      (que también conoce los pares importados en IMEI 1 / IMEI 2);
 *   2) si escribiste el IMEI 1 se completa el IMEI 2;
 *   3) si escribiste el IMEI 2 (en cualquiera de los dos campos) se reorganiza: el IMEI 1 va en IMEI y lo escrito pasa a IMEI 2.
 * Si el IMEI 2 que ya escribiste no coincide con el registrado, no se pisa: se avisa. El backend igualmente reorganiza al guardar. */
(function () {
  'use strict';
  var digits = function (v) { return String(v == null ? '' : v).replace(/\D/g, ''); };
  var snapIndex = null, snapRef = null, remote = {};

  function buildIndex(snap) {
    var map = {};
    function put(k, entry) { if (!k) return; var cur = map[k]; if (!cur || (!cur.imei2 && entry.imei2)) map[k] = entry; }
    function eat(rows, key) {
      (rows || []).forEach(function (r) {
        var a = digits(r[key] || r.imei), b = digits(r.imei_2); if (!a) return;
        var e = { imei1: a, imei2: b && b !== a ? b : '', marca: r.marca || '', modelo: r.modelo || '' };
        put(a, e); if (e.imei2) put(e.imei2, e);
      });
    }
    eat(snap.stock, 'imei'); eat(snap.devices, 'imei'); eat(snap.incidents, 'imei_original');
    return map;
  }
  function getIndex() {
    if (typeof window.getLduSnapshot !== 'function') return Promise.resolve({});
    return window.getLduSnapshot(false).then(function (s) {
      if (s !== snapRef) { snapRef = s; snapIndex = buildIndex(s || {}); }
      return snapIndex;
    }).catch(function () { return snapIndex || {}; });
  }
  function resolvePair(d) {
    return getIndex().then(function (idx) {
      var hit = idx[d];
      if (hit && hit.imei2) return hit;
      if (remote[d] !== undefined) return remote[d] || hit || null;
      if (typeof window.api !== 'function') return hit || null;
      return window.api('lookupImei', { imei: d }).then(function (r) {
        var p = r && r.status === 'ok' && r.data && r.data.pair;
        if (p && digits(p.imei)) {
          var e = { imei1: digits(p.imei), imei2: digits(p.imei_2) && digits(p.imei_2) !== digits(p.imei) ? digits(p.imei_2) : '', marca: p.marca || '', modelo: p.modelo || '' };
          remote[d] = e; return e;
        }
        remote[d] = null; return hit || null;
      }).catch(function () { return hit || null; });
    });
  }
  window.lduImeiPair = resolvePair;

  function fire(el) { try { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {} }

  function wire(form) {
    if (!form || form.dataset.imei2Auto) return;
    var imei = form.querySelector('[name="imei"]') || form.querySelector('[name="imei_original"]'), i2 = form.querySelector('[name="imei_2"]');
    if (!imei || !i2 || imei.readOnly || imei.disabled) return;
    form.dataset.imei2Auto = '1';
    var hint = document.createElement('small'); hint.className = 'muted'; hint.style.cssText = 'display:block;margin-top:4px';
    (i2.closest('label') || i2.parentElement).appendChild(hint);
    var timer = null, last = '';

    function run(sourceEl) {
      var typed = digits(sourceEl.value), other = sourceEl === imei ? i2 : imei;
      if (typed.length < 15) { if (!typed) hint.textContent = ''; return; }
      var key = (sourceEl === imei ? 'a' : 'b') + typed + '|' + digits(other.value);
      if (key === last) return; last = key;
      var cur1 = digits(imei.value), cur2 = digits(i2.value);
      if (cur1 && cur1 === cur2) { hint.textContent = '⚠️ El IMEI 2 no puede ser igual al IMEI 1.'; return; }
      hint.textContent = '🔎 Buscando el IMEI 2…';
      resolvePair(typed).then(function (p) {
        if (!p || !p.imei1) { hint.textContent = 'ℹ️ No hay un IMEI 2 registrado para este IMEI: escríbelo a mano si lo tiene.'; return; }
        var now1 = digits(imei.value), now2 = digits(i2.value);
        if (typed === p.imei2 && p.imei2 !== p.imei1) {
          /* lo escrito es el IMEI 2: se reorganiza (el IMEI 1 va en IMEI) */
          if (now1 && now1 !== p.imei1 && now1 !== typed) { hint.textContent = '⚠️ Ese número es el IMEI 2 del equipo ' + p.imei1 + ', pero el campo IMEI tiene otro valor.'; return; }
          imei.value = p.imei1; i2.value = p.imei2; fire(imei); fire(i2); last = 'a' + p.imei1 + '|' + p.imei2;
          hint.textContent = '🔄 Ese número es el IMEI 2: se colocó el IMEI 1 (' + p.imei1 + ') en el campo IMEI.';
        } else if (typed === p.imei1) {
          if (!p.imei2) { hint.textContent = 'ℹ️ Este equipo no tiene un IMEI 2 registrado.'; return; }
          if (!now2) { i2.value = p.imei2; fire(i2); hint.textContent = '🔗 IMEI 2 detectado automáticamente: ' + p.imei2; }
          else if (now2 !== p.imei2) hint.textContent = '⚠️ El IMEI 2 registrado para este equipo es ' + p.imei2 + ' (el escrito es distinto).';
          else hint.textContent = '🔗 IMEI 2 verificado: ' + p.imei2;
        }
        if (p.modelo) { var mo = form.querySelector('[name="modelo"]'); if (mo && !mo.value) { mo.value = p.modelo; fire(mo); } }
        if (p.marca) { var ma = form.querySelector('[name="marca"]'); if (ma && !ma.value) { ma.value = p.marca; fire(ma); } }
      });
    }
    [imei, i2].forEach(function (el) {
      el.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(function () { run(el); }, 250); });
      el.addEventListener('blur', function () { run(el); });
    });
    if (digits(imei.value).length >= 15) run(imei);
  }

  function scan(root) {
    try { (root.querySelectorAll ? root.querySelectorAll('form') : []).forEach(wire); if (root.tagName === 'FORM') wire(root); } catch (e) {}
  }
  new MutationObserver(function (list) {
    list.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.nodeType === 1) scan(n); }); });
  }).observe(document.body || document.documentElement, { childList: true, subtree: true });
  scan(document);

  /* El lookup() de app.js (al salir del campo IMEI) ahora también entiende el IMEI 2: si lo escrito era el IMEI 2 de un equipo
   * existente, lo reorganiza para que el formulario pase a "Editar" con el IMEI 1 y no intente crear un duplicado. */
  var baseLookup = window.lookup;
  if (typeof baseLookup === 'function') {
    window.lookup = lookup = async function (form, field) {
      var d = await baseLookup.apply(this, arguments);
      try {
        var el = form && form.querySelector('[name="' + field + '"]');
        if (d && d.imei && el && digits(d.imei_2) && digits(el.value) === digits(d.imei_2) && digits(el.value) !== digits(d.imei)) {
          var i2 = form.querySelector('[name="imei_2"]'); if (i2) { i2.value = el.value; fire(i2); }
          el.value = d.imei; fire(el);
        }
      } catch (e) {}
      return d;
    };
  }
}());

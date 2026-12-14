/* v197: IMEI 2 — Importar Masivo.
 * (1) Nueva tarjeta "IMEI 1 / IMEI 2" (módulo 5): carga el registro de pares (columnas IMEI 1, IMEI 2, MARCA, MONTO S/) para que un equipo
 *     se encuentre por cualquiera de sus dos IMEI y no caiga en IMEI NO VIVO (backend: imei2-service.gs).
 * (2) Las tarjetas de Stock muestran las columnas esperadas, ahora con IMEI 2:
 *     CUENTA, IMEI, IMEI 2, MARCA, MODELO, MONTO S/, FECHA DE INGRESO, INVENTARIO, ESTADO, GUÍA, OBSERVACIONES. */
(function () {
  'use strict';
  var STOCK_COLUMNS = 'Columnas: CUENTA · IMEI · IMEI 2 · MARCA · MODELO · MONTO S/ · FECHA DE INGRESO · INVENTARIO · ESTADO · GUÍA · OBSERVACIONES';
  var PAIR_COLUMNS = 'Columnas: IMEI 1 · IMEI 2 · MARCA · MONTO S/';
  var prev = window.renderImport;
  if (typeof prev !== 'function') return;
  window.renderImport = renderImport = function () {
    var out = prev.apply(this, arguments);
    try {
      var grid = document.querySelector('#app .import-grid');
      if (!grid) return out;
      Array.prototype.forEach.call(grid.querySelectorAll('.import-card'), function (card) {
        var inp = card.querySelector('input[type=file]'), n = inp ? Number(inp.getAttribute('data-file')) : -1;
        if ((n === 2 || n === 3 || n === 4) && !card.querySelector('.ldu-cols-hint')) {
          var p = document.createElement('p'); p.className = 'muted ldu-cols-hint'; p.style.cssText = 'font-size:11px;margin:4px 0 8px'; p.textContent = STOCK_COLUMNS;
          card.querySelector('h3').insertAdjacentElement('afterend', p);
        }
      });
      if (!grid.querySelector('[data-file="5"]')) {
        var card5 = document.createElement('article'); card5.className = 'import-card';
        card5.innerHTML = '<h3>IMEI 1 / IMEI 2</h3><p class="muted ldu-cols-hint" style="font-size:11px;margin:4px 0 8px">' + PAIR_COLUMNS + '</p><input type="file" accept=".csv,.xlsx,.xls" data-file="5"><button class="btn" data-preview="5" disabled>👁️ Revisar vista previa</button><div class="import-message" data-message="5"></div>';
        grid.appendChild(card5);
        var input = card5.querySelector('input'), btn = card5.querySelector('[data-preview]');
        input.onchange = function () { btn.disabled = !input.files.length; btn.onclick = function () { previewImport(input.files[0], 5, card5); }; };
      }
    } catch (e) {}
    return out;
  };
}());

/* v209: Mantenimiento → "👤 Sincronizar DNI · Nombre · Cargo". Abre una vista previa (no guarda nada) con lo que se corregiría en todas las hojas
 * y, si estás de acuerdo, "Aplicar" lo guarda (con respaldo previo en Drive, casilla marcada por defecto). El resultado se puede copiar. */
(function () {
  'use strict';
  var esc = function (v) { return typeof safe === 'function' ? safe(v) : String(v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  window.lduSyncPersonalOpen = async function (userId, btn) {
    if (btn) btn.disabled = true;
    try {
      var r = await api('previewSyncPersonal', { userId: userId || '' });
      if (!r || r.status !== 'ok') throw new Error((r && r.message) || 'No se pudo calcular la vista previa.');
      openReport(userId, r.data || {});
    } catch (e) { alert('No se pudo revisar: ' + (e.message || e)); }
    finally { if (btn) btn.disabled = false; }
  };
  function openReport(userId, res) {
    var drawer = document.createElement('div'); drawer.className = 'drawer';
    drawer.innerHTML = '<aside class="drawer-card" style="width:min(820px,100%)"><div class="section-head"><h2>👤 Sincronizar DNI · Nombre · Cargo</h2><button class="btn secondary" data-x>✕</button></div>'
      + '<textarea class="input" readonly spellcheck="false" data-text style="width:100%;box-sizing:border-box;height:calc(100vh - 250px);font-family:Consolas,monospace;font-size:12px;line-height:1.5;white-space:pre-wrap"></textarea>'
      + '<label style="display:flex;gap:8px;align-items:center;margin:10px 0 0"><input type="checkbox" data-backup checked> 💾 Respaldar en Google Drive antes de aplicar (recomendado)</label>'
      + '<div class="form-actions"><span class="muted" data-msg style="margin-right:auto"></span><button class="btn secondary" data-close>Cerrar</button><button class="btn secondary" data-copy>📋 Copiar</button><button class="btn" data-apply>✅ Aplicar cambios</button></div></aside>';
    document.body.appendChild(drawer);
    var ta = drawer.querySelector('[data-text]'), msg = drawer.querySelector('[data-msg]'), apply = drawer.querySelector('[data-apply]');
    ta.value = res.report || '';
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
        var r = await api('applySyncPersonal', { backup: backup, userId: userId || '' });
        if (!r || r.status !== 'ok') throw new Error((r && r.message) || 'No se pudo aplicar.');
        ta.value = (r.data && r.data.report) || '';
        apply.style.display = 'none'; msg.textContent = '✅ Listo. Se refrescan las pantallas.';
        try { if (typeof state !== 'undefined') { state.devices = null; state.stock = null; } if (window.lduInvalidateSnapshot) window.lduInvalidateSnapshot(); document.dispatchEvent(new Event('ldu-data-changed')); } catch (e) {}
        try { if (window.getLduSnapshot) await window.getLduSnapshot(true); } catch (e) {}
      } catch (e) { apply.disabled = false; msg.textContent = '❌ ' + (e.message || e); alert('No se pudo aplicar: ' + (e.message || e)); }
    };
  }
}());

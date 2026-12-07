/* v97: fuente única para las lecturas de los módulos y presentación final. */
(function(){
  'use strict';
  var baseApi=typeof api==='function'?api:window.api,snapshotPromise=null,snapshotAt=0,TTL=300000;
  /* v145: pedido del usuario — "Y11"/"Y21"/"V25E" son el mismo modelo que "Y11 5G"/"Y21 5G"/
   * "V25 E" escrito distinto, no modelos aparte. El backend ya corrige esto al escribir
   * (normalizeModel_, normalizers.gs); esta misma tabla se replica aquí SOLO para la
   * agrupación de este resumen, para que no dependa de que ya se haya reparado el Spreadsheet. */
  var LDU_MODEL_ALIASES_145_={'Y11':'Y11 5G','Y21':'Y21 5G','V25E':'V25 E'};
  var modelKey145_=function(v){var k=n(v||'');return LDU_MODEL_ALIASES_145_[k]||k;};
  function n(v){return String(v==null?'':v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,' ').trim();}
  function id(v){if(typeof v==='string'&&v.length>=14&&v.length<=17&&/^[0-9]+$/.test(v))return v;var s=String(v==null?'':v).trim();if(typeof v==='number'||/^[0-9.]+e[+-]?\d+$/i.test(s)){var x=Number(v);if(isFinite(x))return x.toLocaleString('fullwide',{useGrouping:false,maximumFractionDigits:0});}return s.replace(/\D/g,'');}
  function amount(v){if(typeof v==='number')return isFinite(v)?v:0;var s=String(v==null?'':v).replace(/[^0-9,.-]/g,'');if(s.lastIndexOf(',')>s.lastIndexOf('.'))s=s.replace(/\./g,'').replace(',','.');else s=s.replace(/,/g,'');var x=Number(s);return isFinite(x)?x:0;}
  function stateName(r){return r&&String(r.estado||r.estado_inventario||r.estado_proceso||'').trim();}
  function updateIncidentsBadge_(){var btn=document.querySelector('.nav-item[data-view="incidents"]');if(!btn)return;var pending=(state.incidents||[]).filter(function(r){return n(r.estado_proceso)==='PENDIENTE';}).length;var badge=btn.querySelector('.nav-badge');if(!pending){if(badge)badge.remove();return;}if(!badge){badge=document.createElement('span');badge.className='nav-badge';btn.appendChild(badge);}badge.textContent=pending>99?'99+':String(pending);}
  function unique(rows){var out=[],seen={};(rows||[]).forEach(function(r){var k=id(r.imei||r.imei_original);if(!k||seen[k])return;seen[k]=1;out.push(Object.assign({},r,{imei:k}));});return out;}
  function timeout(p,ms){return Promise.race([p,new Promise(function(_,reject){setTimeout(function(){reject(new Error('Apps Script no respondió en '+(ms/1000)+' segundos. Verifica la implementación publicada.'));},ms);})]);}
  /* v111: BUG — 8 segundos es mucho más agresivo que el timeout real del cliente (45s,
   * api-client.js). En un arranque "frío" de Apps Script (la hoja lleva un rato sin usarse)
   * la primera consulta puede tardar más de 8s sin haber fallado de verdad — con ese límite
   * tan corto, primarySnapshot() se rendía antes de tiempo y caía al respaldo
   * (fallbackSnapshot, 3 llamadas separadas) que TAMBIÉN podía llegar tarde/parcial en un
   * backend frío, dejando el primer render de Dashboard/Stock con datos incompletos (cifras
   * en 0, IMEI mostrando "IMEI NO VIVO" por falta de match) hasta que el usuario presionaba
   * Actualizar (que si le daba tiempo, porque para entonces el backend ya estaba "caliente").
   * Ahora da hasta 25s antes de caer al respaldo — sigue habiendo un respaldo, solo que ya no
   * se dispara antes de que el backend haya tenido una oportunidad real de responder. */
  function fallbackSnapshot(){return Promise.allSettled([baseApi('listDevices'),baseApi('listStock'),baseApi('listIncidents')]).then(function(r){if(r.every(function(x){return x.status==='rejected';}))throw new Error('No se pudo conectar con Apps Script.');if(r.every(function(x){return x.status!=='fulfilled'||!x.value||x.value.status!=='ok';})){var bad=r.filter(function(x){return x.status==='fulfilled'&&x.value;})[0];throw new Error(bad&&bad.value.message||'No se pudieron leer los datos.');}var pick=function(x){return x.status==='fulfilled'&&x.value&&x.value.data||[];};return{devices:pick(r[0]),stock:pick(r[1]),incidents:pick(r[2])};});}
  /* v183: pedido del usuario — velocidad y sincronización inmediata.
   * (1) FORMATO COMPACTO: el backend ya puede enviar el snapshot por columnas ({c:[columnas], r:[[valores]]})
   *     en vez de repetir el nombre de cada columna en cada fila (~65% menos datos). unpackRows_ lo
   *     reconstruye con EXACTAMENTE los mismos objetos de antes (un valor null = campo ausente).
   * (2) COPIA LOCAL (IndexedDB, por usuario): al abrir el sistema se muestra de inmediato lo último guardado
   *     y se descarga lo nuevo en segundo plano; si cambió, se avisa con 'ldu:data-changed'. Se borra al
   *     cerrar sesión o al vencer la sesión.
   * (3) lduRefreshSnapshot / lduInvalidateSnapshot: usados por js/sincronizacion-v183.js para refrescar al
   *     detectar cambios hechos desde otra ventana, otro usuario o directamente en el spreadsheet. */
function unpackRows_(p){if(!p||!p.c||!p.r)return Array.isArray(p)?p:[];var cols=p.c,d=p.d||{};return p.r.map(function(row){var o={};for(var i=0;i<cols.length;i++){var v=row[i];if(v===null||v===undefined)continue;var dd=d[i];o[cols[i]]=dd?dd[v]:v;}return o;});}
  function primarySnapshot(){return timeout(baseApi('getSnapshot',{packed:'1'}),25000).then(function(r){if(r&&r.status==='ok'&&r.data&&r.data.packed){return{devices:unpackRows_(r.data.devices),stock:unpackRows_(r.data.stock),incidents:unpackRows_(r.data.incidents)};}if(r&&r.status==='ok'&&r.data&&Array.isArray(r.data.devices))return r.data;throw new Error(r&&r.message||'Snapshot no disponible');});}
  var LDU_IDB_NAME='ldu-local',LDU_IDB_MAX_AGE=12*3600*1000,idbChecked=false,lastSig=null;
  function localUser_(){try{var s=JSON.parse(sessionStorage.getItem('ldu-session')||'{}');return s&&s.usuario?String(s.usuario):'';}catch(e){return '';}}
  function idbOpen_(){return new Promise(function(resolve,reject){if(!window.indexedDB)return reject(new Error('sin IndexedDB'));var rq=indexedDB.open(LDU_IDB_NAME,1);rq.onupgradeneeded=function(){rq.result.createObjectStore('kv');};rq.onsuccess=function(){resolve(rq.result);};rq.onerror=function(){reject(rq.error);};});}
  function localLoad_(){var u=localUser_();if(!u)return Promise.resolve(null);return Promise.race([localLoadRaw_(u),new Promise(function(r){setTimeout(function(){r(null);},1500);})]);}
  function localLoadRaw_(u){return idbOpen_().then(function(db){return new Promise(function(resolve){var rq=db.transaction('kv','readonly').objectStore('kv').get('snap:'+u);rq.onsuccess=function(){var v=rq.result;db.close();resolve(v&&v.t&&Date.now()-v.t<LDU_IDB_MAX_AGE&&v.data&&Array.isArray(v.data.devices)?v.data:null);};rq.onerror=function(){db.close();resolve(null);};});}).catch(function(){return null;});}
  function localSave_(s){var u=localUser_();if(!u)return;idbOpen_().then(function(db){var tx=db.transaction('kv','readwrite');tx.objectStore('kv').put({t:Date.now(),data:{devices:s.devices,stock:s.stock,incidents:s.incidents}},'snap:'+u);tx.oncomplete=function(){db.close();};tx.onerror=function(){db.close();};}).catch(function(){});}
  window.lduClearLocalData=function(){return new Promise(function(resolve){try{var rq=indexedDB.deleteDatabase(LDU_IDB_NAME);rq.onsuccess=rq.onerror=rq.onblocked=function(){resolve();};}catch(e){resolve();}});};
  /* v194: copia local genérica (la usa el Dashboard para IMEI NO VIVO): se guarda por usuario en la misma base. */
  window.lduKvGet=function(key){var u=localUser_();if(!u)return Promise.resolve(null);return Promise.race([idbOpen_().then(function(db){return new Promise(function(res){var rq=db.transaction('kv','readonly').objectStore('kv').get(key+':'+u);rq.onsuccess=function(){var v=rq.result;db.close();res(v&&v.t&&Date.now()-v.t<LDU_IDB_MAX_AGE?v.data:null);};rq.onerror=function(){db.close();res(null);};});}).catch(function(){return null;}),new Promise(function(r){setTimeout(function(){r(null);},1500);})]);};
  window.lduKvPut=function(key,data){var u=localUser_();if(!u)return;idbOpen_().then(function(db){var tx=db.transaction('kv','readwrite');tx.objectStore('kv').put({t:Date.now(),data:data},key+':'+u);tx.oncomplete=function(){db.close();};tx.onerror=function(){db.close();};}).catch(function(){});};
  function sigOf_(s){var t=JSON.stringify([s.devices,s.stock,s.incidents]),h=5381;for(var i=0;i<t.length;i++){h=((h<<5)+h+t.charCodeAt(i))|0;}return t.length+':'+h;}
  function applySnapshot_(s){s.devices=unique(s.devices);s.stock=unique(s.stock);s.incidents=s.incidents||[];state.devices=s.devices;state.stock=s.stock;state.incidents=s.incidents;updateIncidentsBadge_();return s;}
  function fetchFresh_(){return primarySnapshot().catch(fallbackSnapshot).then(function(s){applySnapshot_(s);localSave_(s);return s;});}
  function notifyChanged_(){try{document.dispatchEvent(new Event('ldu:data-changed'));}catch(e){}}
  function refreshSnapshot_(){snapshotAt=Date.now();var p=fetchFresh_().then(function(s){var sig=sigOf_(s),changed=lastSig!==null&&sig!==lastSig;lastSig=sig;snapshotAt=Date.now();snapshotPromise=Promise.resolve(s);if(changed)notifyChanged_();return s;});p.catch(function(){});return p;}
  window.lduRefreshSnapshot=refreshSnapshot_;
  window.lduInvalidateSnapshot=function(){snapshotPromise=null;snapshotAt=0;};
  function getSnapshot(force){if(!baseApi)return Promise.reject(new Error('API no disponible'));if(!force&&snapshotPromise&&Date.now()-snapshotAt<TTL)return snapshotPromise;snapshotAt=Date.now();var p;if(force){p=fetchFresh_();}else if(!idbChecked){idbChecked=true;p=localLoad_().then(function(cached){if(!cached)return fetchFresh_();applySnapshot_(cached);lastSig=sigOf_(cached);setTimeout(function(){refreshSnapshot_();},0);return cached;});}else{p=fetchFresh_();}snapshotPromise=p.then(function(s){lastSig=sigOf_(s);return s;}).catch(function(e){snapshotPromise=null;throw e;});return snapshotPromise;}
  function syncedTotals(rows,group){
    var scoped=rows!==undefined&&rows!==null,devices=unique(scoped?rows:(state.devices||[])),stockAll=unique(state.stock||[]);
    /* v107: BUG — cuando se pedía un grupo sin pasarlo explícitamente, el Stock se acotaba a
     * los MODELOS que ese grupo tenía en Inventario EN ESE MOMENTO (modelIds, deducido de
     * "devices"). Si un modelo se quedó sin ningún dispositivo vivo pero todavía tiene filas
     * de Stock (equipos que llegaron y nunca se asignaron, o se dio de baja el último
     * dispositivo de ese modelo), esas filas de Stock quedaban fuera del conteo — por eso
     * "TOTAL STOCK" del Dashboard/los módulos no coincidía con "RESUMEN DE STOCK POR MODELO"
     * (que sí clasifica cada fila de Stock por su propio modelo con groupFor(), sin exigir
     * que exista un dispositivo). Ahora, si el llamador indica el grupo explícitamente
     * (stateSection/renderDevices ya lo hacen), se usa el mismo criterio que el resumen —
     * groupFor(modelo) — así ambas cifras siempre coinciden. Sin "group" se mantiene el
     * criterio anterior, por compatibilidad con cualquier otro llamador que no lo pase. */
    var stock;
    if (group) {
      stock = stockAll.filter(function(r){ return (typeof groupFor==='function'?groupFor(r.modelo):'INVENTARIO')===group; });
    } else if (scoped) {
      var modelIds=new Set(devices.map(function(r){return n(r.modelo);}).filter(Boolean));
      stock = stockAll.filter(function(r){return modelIds.has(n(r.modelo));});
    } else {
      stock = stockAll;
    }
    var reconciled=window.lduReconcile?window.lduReconcile(devices,stock):null,deviceBy=reconciled?reconciled.deviceBy:{};
    if(!reconciled)devices.forEach(function(r){deviceBy[id(r.imei)]=r;});
    var stockIdSet={};stock.forEach(function(s){stockIdSet[id(s.imei)]=1;});
    var matched=stock.filter(function(r){return !!deviceBy[id(r.imei)];}),missing=stock.filter(function(r){return !deviceBy[id(r.imei)];}).length,live=devices.filter(function(r){return !stockIdSet[id(r.imei)];}).length;
    var sincronizados=reconciled?devices.filter(function(r){return reconciled.isInStock(r.imei);}).length:matched.length;
    /* v108: BUG — los conteos por estado (Activos/Dañados/Devueltos/etc.) se calculaban sobre
     * TODOS los dispositivos del grupo, sin exigir que tuvieran una fila de Stock. El "RESUMEN
     * DE STOCK POR MODELO" sí exige eso ("matched" = filas de Stock con dispositivo asociado,
     * ver window.stockSummary), así que un dispositivo con estado="Devuelto" pero SIN fila de
     * Stock contaba en la tarjeta "TOTAL DEVUELTOS" pero no en la columna "DEVUELTOS" del
     * Resumen — de ahí que las cifras nunca cuadraran (p. ej. Modelos A: Resumen 346
     * devueltos, tarjeta 352). Pedido explícito del usuario: un IMEI que no está en Stock
     * cuenta como "IMEI NO VIVO" sin importar su estado, y el estado NO debe decidir eso —
     * solo debe contarse por estado a los dispositivos que SÍ están en Stock. Ahora
     * lduModuleStats() recibe únicamente los dispositivos con match en Stock (mismo criterio
     * "matched" que el Resumen), y "live"/IMEI NO VIVO sigue siendo todo lo demás. */
    var devicesInStock=devices.filter(function(r){return !!stockIdSet[id(r.imei)];});
    var stats=window.lduModuleStats?window.lduModuleStats(devicesInStock):null;
    var byState=stats?{act:stats.act,alm:stats.alm,dan:stats.dan,rep:stats.rep,per:stats.per,baja:stats.baja,pdev:stats.pdev,dev:stats.dev,valor:stats.valor}:(function(){var count=function(s){return devicesInStock.filter(function(r){return n(r.estado)===n(s);}).length;};return{act:count('Activo'),alm:count('Almacén'),dan:count('Dañado'),rep:count('En Reparación'),per:count('Perdido'),baja:count('Baja'),pdev:count('Pendiente Devolución'),dev:count('Devuelto'),valor:devicesInStock.reduce(function(t,r){return t+amount(r.monto||r.valor);},0)};}());
    return Object.assign({stock:stock.length,enInv:matched.length,falt:missing,noInv:missing,noVivo:live,sincronizados:sincronizados},byState);
  }
  if(baseApi){window.api=api=async function(action,payload){if(action==='listDevices'||action==='listStock'||action==='listIncidents'){var s=await getSnapshot(false),key=action==='listDevices'?'devices':action==='listStock'?'stock':'incidents';return{status:'ok',data:s[key],message:'Datos sincronizados'};}if(action!=='getSnapshot'&&/^(?!list|get|lookup|health|diagnose|login|logout)/i.test(action)){snapshotPromise=null;snapshotAt=0;}return baseApi(action,payload);};}
  window.getLduSnapshot=getSnapshot;
  document.addEventListener('ldu:session-changed',function(){snapshotPromise=null;snapshotAt=0;idbChecked=false;lastSig=null;});
  if(typeof totals==='function'||window.totals)window.totals=totals=syncedTotals;else window.totals=syncedTotals;
  if(typeof loadAll==='function'||window.loadAll)window.loadAll=loadAll=async function(){var s=await getSnapshot(false);document.querySelector('#connection-status')&&(document.querySelector('#connection-status').textContent='API conectada');return s;};
  function profile(){var raw=window.currentUser||window.user||window.sessionUser||{};try{raw=JSON.parse(sessionStorage.getItem('ldu-session')||localStorage.getItem('lduUser')||localStorage.getItem('currentUser')||JSON.stringify(raw));}catch(ignore){}raw=raw&&raw.data?raw.data:(raw&&raw.user?raw.user:raw)||{};var name=String(raw.name||raw.nombre||raw.fullName||raw.nombreCompleto||raw.username||raw.usuario||'').trim(),role=String(raw.role||raw.rol||raw.userRole||raw.user_type||raw.perfil||raw.tipoUsuario||'INVITADO').trim();if(/^ADMIN$/i.test(role))role='Administrador';if(/^ADMINISTRADOR$/i.test(role))role='Administrador';var footer=document.querySelector('.sidebar-footer');if(!footer)return;var initial=String(name||role||'U').trim().charAt(0).toUpperCase()||'U';var html='<div class="sidebar-profile" data-v97-profile="1"><div class="sidebar-profile-row"><span class="sidebar-avatar">'+safe(initial)+'</span><div class="sidebar-profile-text"><b>'+safe(name||role).toUpperCase()+'</b>'+(name?'<small>'+safe(role)+'</small>':'')+'</div></div><button type="button" class="btn secondary sidebar-logout" id="ldu-logout-v97">↪ CERRAR SESIÓN</button></div><div>VERSIÓN MODULAR 1.0</div>';if(footer.innerHTML!==html)footer.innerHTML=html;var button=footer.querySelector('#ldu-logout-v97');if(button&&!button.dataset.bound){button.dataset.bound='1';button.onclick=function(){sessionStorage.removeItem('ldu-session');sessionStorage.removeItem('ldu-authenticated');localStorage.removeItem('lduUser');localStorage.removeItem('currentUser');location.reload();};}}
  function installProfile(){profile();var footer=document.querySelector('.sidebar-footer');if(!footer||footer.dataset.v97Observer)return;footer.dataset.v97Observer='1';new MutationObserver(function(){if(!footer.querySelector('[data-v97-profile]'))profile();}).observe(footer,{childList:true,subtree:true});}
  function incidentValue(r,key){return r[key]!==undefined&&r[key]!==''?r[key]:(key==='nombre'?r.nombre_completo||r.responsable:key==='responsable'?r.responsable||r.nombre||r.nombre_completo:key==='documentos_adjuntos'?r.doc_adjunto||r.documentos||'':key==='valor'?r.monto||'':'');}
  function incidentTable(rows){var fields=['imei_original','tipo','imei_nuevo','nombre','dni','cargo','zona','supervisor','modelo','fecha_incidente','tipo_uso','valor','doc_autorizacion','modalidad','estado_proceso','documentos_adjuntos'];var labels={imei_original:'IMEI ORIGINAL',tipo:'TIPO',imei_nuevo:'IMEI NUEVO',nombre:'NOMBRE COMPLETO',dni:'DNI',cargo:'CARGO',zona:'ZONA',supervisor:'SUPERVISOR',modelo:'MODELO',fecha_incidente:'FECHA DEL INCIDENTE',tipo_uso:'TIPO USO',valor:'VALOR S/',doc_autorizacion:'DOC. AUTORIZACIÓN',modalidad:'MODALIDAD',estado_proceso:'ESTADO PROCESO',documentos_adjuntos:'DOCUMENTOS ADJUNTOS'};return '<div class="table-wrap"><table class="v97-incidents-table"><thead><tr>'+fields.map(function(f){return'<th>'+labels[f]+'</th>';}).join('')+'<th>ACCIONES</th></tr></thead><tbody>'+(rows.length?rows.map(function(r){return'<tr>'+fields.map(function(f){var v=incidentValue(r,f);if(f==='documentos_adjuntos'&&/^https?:\/\//i.test(String(v)))return'<td><a class="doc-link" href="'+safe(v)+'" target="_blank" rel="noopener noreferrer">📄 VER DOCUMENTO</a></td>';return'<td>'+(f==='estado_proceso'?badge(v):safe(f==='valor'?'S/ '+amount(v).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):(v||'—')))+'</td>';}).join('')+'<td class="row-actions"><button type="button" data-v97-view>👁️</button><button type="button" data-v97-edit>✎️</button></td></tr>';}).join(''):'<tr><td colspan="17" class="empty">Sin incidencias.</td></tr>')+'</tbody></table></div>';}
  window.renderIncidents=renderIncidents=async function(){loading('Cargando incidencias...');try{var s=await getSnapshot(false),rows=s.incidents||[],byType=function(k){return rows.filter(function(r){return n(incidentValue(r,'tipo'))===n(k);}).length;},byProcess=function(k){return rows.filter(function(r){return n(incidentValue(r,'estado_proceso'))===n(k);}).length;},value=rows.reduce(function(t,r){return t+amount(incidentValue(r,'valor'));},0);document.querySelector('#app').innerHTML='<section class="section incidents-screen"><div class="section-head"><h2>⚠️ Incidencias</h2><div><button class="btn secondary" id="v97-inc-refresh">🔄 Actualizar</button><button class="btn secondary" onclick="exportRows(state.incidents,\'incidencias\')">📤 Exportar</button><button class="btn" onclick="openIncidentForm()">＋ Nueva incidencia</button></div></div><div class="cards incident-cards">'+card('📊 TOTAL',rows.length)+card('⏳ PENDIENTES',byProcess('Pendiente'))+card('🔄 EN CURSO',byProcess('En Curso'))+card('💥 DAÑOS',byType('Daño'))+card('🔍 PÉRDIDAS',byType('Pérdida'))+card('🕵️ ROBOS',byType('Robo'))+card('📌 OTROS',byType('Otro'))+card('🔁 REPOSICIONES',byType('Reposición'))+card('↩️ DEVOLUCIONES',byType('Devolución'))+card('💰 VALOR TOTAL','S/ '+value.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}))+'</div>'+incidentTable(rows)+'</section>';document.querySelector('#v97-inc-refresh').onclick=renderIncidents;document.querySelectorAll('[data-v97-view]').forEach(function(b,i){b.onclick=function(){showDetail(rows[i]);};});document.querySelectorAll('[data-v97-edit]').forEach(function(b,i){b.onclick=function(){openIncidentForm(rows[i]);};});}catch(e){errorView('No se pudo cargar Incidencias',e,'renderIncidents');}};
  /* v125: BUG — esta era la definición REALMENTE activa de stockSummary (carga después que la
   * de final-corrections-v90.js, así que la sombreaba); su botón llamaba a renderDashboard()
   * y recargaba TODA la pantalla en vez de solo esta tabla. Se cambia a refreshStockSummary()
   * (final-corrections-v90.js), que refresca los datos y reemplaza únicamente .stock-summary. */
  function summary(){var stock=unique(state.stock||[]),devices=unique(state.devices||[]),reconciled=window.lduReconcile?window.lduReconcile(devices,stock):null,by=reconciled?reconciled.deviceBy:{};if(!reconciled)devices.forEach(function(d){by[id(d.imei)]=d;});var groups=[['✅ INVENTARIO LDU','INVENTARIO'],['🟦 MODELOS ANT. A','A'],['🟧 MODELOS ANT. B','B']],fields=['modelo','stock','en_inventario','activos','almacen','danados','reparacion','perdidos','baja','pendiente_devolucion','devueltos','monto','faltante'],labels=['MODELO','STOCK','EN INV.','ACTIVOS','ALMACÉN','DAÑADOS','REPARAC.','PERDIDOS','BAJA','P.DEV','DEVUELTO','MONTO S/','FALTANTE'],colors=['','var(--blue)','#0891b2','#008a3d','#60758f','#e11d2e','#f05a19','#6d28d9','#25344d','#c27a00','#007b83','#f05a19','#e11d2e'],strong={modelo:1,stock:1,monto:1,faltante:1};return '<section class="section stock-summary"><div class="section-head"><h2>📦 RESUMEN DE STOCK POR MODELO</h2><button class="btn secondary" data-stock-summary-refresh onclick="refreshStockSummary()">🔄 ACTUALIZAR</button></div>'+groups.map(function(g){var source=stock.filter(function(r){return(typeof groupFor==='function'?groupFor(r.modelo):'INVENTARIO')===g[1];}),models=Array.from(new Set(source.map(function(r){return modelKey145_(r.modelo);}))).sort(),rows=models.map(function(model){var items=source.filter(function(r){return modelKey145_(r.modelo)===model;}),matched=items.filter(function(r){return by[id(r.imei)];}),count=function(s){return matched.filter(function(r){return n(stateName(by[id(r.imei)]||r))===n(s);}).length;};return{modelo:model||'(Sin modelo)',stock:items.length,en_inventario:matched.length,activos:count('Activo'),almacen:count('Almacén'),danados:count('Dañado'),reparacion:count('En Reparación'),perdidos:count('Perdido'),baja:count('Baja'),pendiente_devolucion:count('Pendiente Devolución'),devueltos:count('Devuelto'),monto:items.reduce(function(t,r){return t+amount(r.monto||r.valor);},0),faltante:items.length-matched.length};}),total=rows.reduce(function(a,r){fields.slice(1).forEach(function(f){a[f]=(a[f]||0)+amount(r[f]);});return a;},{modelo:'TOTAL'});return'<div class="stock-group"><div class="stock-group-head"><h3>'+g[0]+'</h3></div><div class="table-wrap"><table class="v97-stock-summary"><thead><tr>'+fields.map(function(f,i){return'<th class="col-'+f+'" style="color:'+colors[i]+';font-weight:'+(strong[f]?'800':'600')+'">'+labels[i]+'</th>';}).join('')+'</tr></thead><tbody>'+rows.concat(total).map(function(r){var isTotal=n(r.modelo)==='TOTAL';return'<tr class="'+(isTotal?'total-row':'')+'">'+fields.map(function(f,i){var v=f==='monto'?'S/ '+amount(r[f]).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):(r[f]==null||r[f]===''?'0':r[f]);return'<td class="col-'+f+'" style="'+(isTotal?'':'color:'+colors[i]+';')+'font-weight:'+(strong[f]?'800':'500')+'">'+safe(String(v))+'</td>';}).join('')+'</tr>';}).join('')+'</tbody></table></div></div>';}).join('')+'</section>';}
  window.stockSummary=stockSummary=summary;
  function boot(){installProfile();setTimeout(profile,500);setTimeout(profile,1800);}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
  document.addEventListener('ldu:session-changed',function(){profile();updateIncidentsBadge_();});
}());

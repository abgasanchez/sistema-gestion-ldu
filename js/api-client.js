const DEMO_DEVICES=[
  {id_dispositivo:'demo-1',imei:'862902089790913',marca:'VIVO',modelo:'V60 LITE',monto:1430,estado:'Activo',responsable:'FIGUERES SAMMIR',supervisor:'HENRY RUBIO',zona:'CENTRO 1',tienda:'Tienda demo'},
  {id_dispositivo:'demo-2',imei:'869584072141925',amarca:'VIVO',modelo:'Y29S',monto:629,estado:'Dañado',responsable:'LUZ PATRICIA GUARDERAS',supervisor:'FRANK PAIVA',zona:'NORTE 4',tienda:'Tienda demo'},
  {id_dispositivo:'demo-3',imei:'863548069941411',marca:'VIVO',modelo:'Y36',monto:399,estado:'Devuelto',responsable:'FIGUERES SAMMIR',supervisor:'HENRY RUBIO',zona:'KAM',tienda:'Almacén'}
];
const DEMO_INCIDENTS=[{id_incidencia:'inc-1',imei_original:'869584072141925',tipo:'Daño',nombre:'LUZ PATRICIA GUARDERAS',modelo:'Y29S',valor:629,estado_proceso:'Pendiente'},{id_incidencia:'inc-2',imei_original:'862902089790913',tipo:'Pérdida',nombre:'COLABORADOR DEMO',modelo:'V60 LITE',valor:1430,estado_proceso:'Descontado'}];
/* v179: seguridad — toda llamada al backend (salvo login/health) lleva el token de la sesión; el
 * backend (api.gs) lo exige y toma de él la identidad. Se agrega en las dos funciones de transporte
 * (JSONP y POST), así cubre todas las rutas, incluidos los respaldos de importación. */
/* v180: si el backend responde que la sesión no es válida (token vencido, sesión anterior a la
 * corrección de seguridad, etc.) se cierra la sesión local y se muestra el login UNA sola vez. Antes la
 * pantalla se quedaba con todo en 0 porque las lecturas internas (snapshot) no pasaban por el aviso. */
let lduAuthRedirecting_=false,lduAuthGuard_=null;
document.addEventListener('ldu:session-changed',function(){lduAuthRedirecting_=false;if(lduAuthGuard_){lduAuthGuard_.disconnect();lduAuthGuard_=null;}});
/* v181: pedido del usuario — al vencer la sesión salía el aviso pero detrás se quedaba el Dashboard
 * vacío en vez del login: las pantallas que ya estaban cargando terminan DESPUÉS y vuelven a dibujar el
 * Dashboard encima del login. Ahora (1) se dibuja el login primero y el aviso después, y (2) mientras no
 * haya sesión, un vigilante sobre #app vuelve a dibujar el login si otra pantalla lo reemplaza. */
function lduShowLogin_(){
  const app=document.querySelector('#app');
  if(typeof renderLoginScreen!=='function'){location.reload();return;}
  renderLoginScreen();
  if(!app||lduAuthGuard_)return;
  let busy=false;
  lduAuthGuard_=new MutationObserver(function(){
    if(busy||sessionStorage.getItem('ldu-session')||document.querySelector('#login-form'))return;
    busy=true;setTimeout(function(){busy=false;if(!sessionStorage.getItem('ldu-session')&&!document.querySelector('#login-form'))renderLoginScreen();},60);
  });
  lduAuthGuard_.observe(app,{childList:true});
}
function lduCheckAuthFailure_(data,sentToken){
  try{
    if(!data||data.status!=='error'||data.code!=='AUTH_REQUIRED'||lduAuthRedirecting_)return;
    /* v184: una respuesta tardía de una llamada hecha con el token ANTERIOR (ya vencido) no debe cerrar la sesión nueva recién iniciada. */
    if(sentToken){let cur='';try{cur=(JSON.parse(sessionStorage.getItem('ldu-session')||'{}')||{}).token||'';}catch(e){}if(cur&&cur!==sentToken)return;}
    lduAuthRedirecting_=true;
    try{if(window.lduClearLocalData)window.lduClearLocalData();}catch(e){}
    sessionStorage.removeItem('ldu-session');
    lduShowLogin_();
    setTimeout(function(){alert('Tu sesión venció o no es válida. Vuelve a iniciar sesión.');},120);
  }catch(e){}
}
/* v190: pedido del usuario — "La API no respondió en 45 segundos" al pulsar Estandarizar formatos: esos pasos de
 * Mantenimiento leen y reescriben hojas completas y pueden tardar más de 45 s (Apps Script permite hasta 6 min).
 * Las acciones de mantenimiento esperan hasta 5 minutos; el resto de acciones conserva sus tiempos. */
const LDU_LONG_ACTIONS=new Set(['formatDates','formatMoney','uppercaseAll','normalizeModelo','backfillMissingData','syncAllFromSheets','repairScientificImei','cleanupLegacyColumns','syncObservations','relocateDevices','applyStockMonto','consistencyCheck','organizeDrive','syncImei2','installPrewarm','backupToDrive','reconcileStock','syncImeiNoVivo','migrateImeiNoVivo','repairHeaders','repairAttachmentSharing','recoverAttachments','diagnoseCorruptedAttachments','diagnoseUnusedColumns','diagnoseStock','runStaleAlertNow','installStaleAlert','installSheetAudit','previewPersonal','applyPersonal','previewSyncPersonal','applySyncPersonal','setup']);
function lduTimeoutFor_(action){return LDU_LONG_ACTIONS.has(action)?300000:(action==='importRows'?90000:45000);}
function lduWithToken_(action,payload){
  if(action==='login'||action==='health')return payload||{};
  try{const s=JSON.parse(sessionStorage.getItem('ldu-session')||'{}');if(s&&s.token)return Object.assign({},payload||{},{token:s.token});}catch(e){}
  return payload||{};
}
async function api(action,payload={}){
  if(window.LDU_CONFIG.DEMO_MODE||!window.LDU_CONFIG.API_BASE_URL)return demoApi(action,payload);
  if(action==='listDevices'||action==='listIncidents')return apiJsonp(action,payload);
  const params=new URLSearchParams({action,...payload});
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),45000);
  try{
    const response=await fetch(`${window.LDU_CONFIG.API_BASE_URL}?${params.toString()}`,{method:'GET',redirect:'follow',signal:controller.signal,cache:'no-store'});
    if(!response.ok)throw new Error(`API HTTP ${response.status}`);
    const json=await response.json();lduCheckAuthFailure_(json);return json;
  }catch(error){
    if(error.name==='AbortError')throw new Error('La API no respondió en 45 segundos.');
    throw new Error(`No se pudo conectar con Apps Script: ${error.message}`);
  }finally{clearTimeout(timer)}
}

function apiJsonp(action,payload={}){
  payload=lduWithToken_(action,payload);const sentToken=payload.token||'';
  return new Promise((resolve,reject)=>{
    const callbackName=`lduCallback_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const script=document.createElement('script');
    const serialized={action,callback:callbackName};
    Object.keys(payload||{}).forEach(key=>{const value=payload[key];serialized[key]=value&&typeof value==='object'?JSON.stringify(value):String(value??'')});
    const params=new URLSearchParams(serialized);
    const jsonpTimeoutMs=lduTimeoutFor_(action);
    const timer=setTimeout(()=>{cleanup();reject(new Error(`Apps Script no respondió en ${jsonpTimeoutMs/1000} segundos.`))},jsonpTimeoutMs);
    function cleanup(){clearTimeout(timer);delete window[callbackName];script.remove()}
    window[callbackName]=data=>{cleanup();lduCheckAuthFailure_(data,sentToken);resolve(data)};
    script.onerror=()=>{cleanup();reject(new Error('No se pudo cargar la respuesta de Apps Script.'))};
    script.src=`${window.LDU_CONFIG.API_BASE_URL}?${params.toString()}`;
    document.head.appendChild(script);
  });
}

function demoApi(action,payload){if(action==='listDevices'){const q=(payload.query||'').toLowerCase(),e=payload.estado||'';return Promise.resolve({status:'ok',data:DEMO_DEVICES.filter(d=>(!q||Object.values(d).join(' ').toLowerCase().includes(q))&&(!e||d.estado===e))})}if(action==='listIncidents')return Promise.resolve({status:'ok',data:DEMO_INCIDENTS});if(action==='createIncident'){const incident={...payload.incident,id_incidencia:'demo-'+Date.now(),estado_proceso:payload.incident.estado_proceso||'Pendiente'};DEMO_INCIDENTS.unshift(incident);return Promise.resolve({status:'ok',data:incident})}return Promise.resolve({status:'ok',data:null})}

// Cliente estable para GitHub Pages + Apps Script.
// Las lecturas usan JSONP para evitar el bloqueo CORS del redireccionamiento de Apps Script.
const LDU_JSONP_ACTIONS = new Set(['health','login','logout','getSnapshot','listDevices','listIncidents','listStock','listImeiNoVivo','listHistory','lookupImei','getGrupo','setup','deleteDevice','listDeleted','listNotifications','sendNotification','listUsers','createUser','updateUser','deleteUser','clearSheet','createDevice','createImeiNoVivo','updateDevice','importDeviceRow','importStockRow','importIncidentRow','importDevices','importStock','importIncidents','importarInventarioAuto','importarIncidencias','importarStock']);
const lduApiLegacy = api;
api = async function(action,payload={}){
  if(window.LDU_CONFIG.DEMO_MODE||!window.LDU_CONFIG.API_BASE_URL)return demoApi(action,payload);
  if(action==='importRows'){
    const safePayload=Object.assign({batchId:'import-'+Date.now()+'-'+Math.random().toString(36).slice(2)},payload);
    try{return await apiPostRequest(action,safePayload)}catch(postError){
      try{return await apiJsonp(action,safePayload)}catch(jsonpError){throw new Error('No se pudo completar la importación: '+jsonpError.message)}
    }
  }
  /* v106: createIncident/updateIncident/uploadIncidentAttachment pueden llevar un adjunto
   * en base64 (hasta ~2MB de texto por archivo). Antes createIncident estaba en
   * LDU_JSONP_ACTIONS, así que ese payload se armaba como querystring de un <script src="...">
   * — muy por encima del límite de longitud de URL de cualquier navegador, así que el script
   * fallaba en cargar (script.onerror) y el usuario veía "No se pudo cargar la respuesta de
   * Apps Script." sin ninguna pista de que el problema era el tamaño del adjunto. POST no
   * tiene ese límite (va en el cuerpo de la solicitud), así que estas acciones van por POST
   * primero, con JSONP solo como respaldo si el POST mismo falla (p. ej. por CORS). */
  if(action==='createIncident'||action==='updateIncident'||action==='uploadIncidentAttachment'){
    try{return await apiPostRequest(action,payload)}catch(postError){
      try{return await apiJsonp(action,payload)}catch(jsonpError){throw new Error('No se pudo guardar: '+jsonpError.message)}
    }
  }
  if(LDU_JSONP_ACTIONS.has(action)) return apiJsonp(action,payload);
  return apiPostRequest(action,payload);
};
/* v106: importRows ahora manda lotes más grandes (final-corrections-v90.js, 60 filas en vez
 * de 5) para reducir la cantidad de llamadas HTTP de una importación masiva — un lote más
 * grande tarda más en escribirse en Apps Script (lee y reescribe la hoja completa por lote,
 * ver repository.gs), así que el timeout fijo de 45s que sirve bien para una lectura normal
 * es más ajustado para ese caso puntual. Solo importRows usa un timeout mayor (90s); el resto
 * de las acciones no cambia. */
async function apiPostRequest(action,payload={}){
  payload=lduWithToken_(action,payload);const sentToken=payload.token||'';
  const timeoutMs=lduTimeoutFor_(action);
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    const response=await fetch(window.LDU_CONFIG.API_BASE_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,...payload}),redirect:'follow',signal:controller.signal,cache:'no-store'});
    if(!response.ok)throw new Error(`API HTTP ${response.status}`);
    const json=await response.json();lduCheckAuthFailure_(json,sentToken);return json;
  }catch(error){
    if(error.name==='AbortError')throw new Error(`La API no respondió en ${timeoutMs/1000} segundos.`);
    throw new Error(`No se pudo conectar con Apps Script: ${error.message}`);
  }finally{clearTimeout(timer)}
}
/* v57: fallback de importación para despliegues Apps Script anteriores. */
const lduApiBeforeImportFallback = api;
api = async function (action, payload = {}) {
  if (action !== 'importRows' || window.LDU_CONFIG.DEMO_MODE || !window.LDU_CONFIG.API_BASE_URL) return lduApiBeforeImportFallback(action, payload);
  try {
    const response = await lduApiBeforeImportFallback(action, payload);
    const responseData = response && response.data || {};
    const hasRowFailures = Number(responseData.errorCount || responseData.errorsCount || 0) > 0 || (Array.isArray(responseData.rejectedRows) && responseData.rejectedRows.length > 0);
    if (response && response.status === 'ok' && !hasRowFailures) return response;
    throw new Error(response && response.message || 'Apps Script rechazó importRows.');
  } catch (primaryError) {
    const module = Number(payload.module), legacyAction = module === 1 ? 'importIncidents' : module >= 2 ? 'importStock' : 'importDevices';
    const fallbackPayload = Object.assign({}, payload, { rows: Array.isArray(payload.rows) ? payload.rows : [] });
    try { return await apiPostRequest(legacyAction, fallbackPayload); }
    catch (postError) {
      try { return await apiJsonp(legacyAction, fallbackPayload); }
      catch (jsonpError) { throw new Error('No se pudo importar el lote. Principal: ' + primaryError.message + '. Fallback: ' + jsonpError.message); }
    }
  }
};

/* v64: importación única. No reenviar un lote al importador legado cuando
 * Apps Script devuelve filas rechazadas; ese reintento desalineaba columnas. */
const lduApiStableImportV64 = api;
api = async function (action, payload = {}) {
  if (action !== 'importRows' || window.LDU_CONFIG.DEMO_MODE || !window.LDU_CONFIG.API_BASE_URL) {
    return lduApiStableImportV64(action, payload);
  }
  try {
    return await apiPostRequest(action, payload);
  } catch (postError) {
    try {
      return await apiJsonp(action, payload);
    } catch (jsonpError) {
      throw new Error('No se pudo importar el lote. POST: ' + postError.message + '. JSONP: ' + jsonpError.message);
    }
  }
};

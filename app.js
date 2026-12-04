const DEFAULT_PASSWORD = 'COLIBRI2026';
const DEFAULT_LOGO = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#fff"/><path d="M18 33c8-13 19-16 31-11-8 2-13 7-16 15-5 1-10-1-15-4Z" fill="#3FA622"/><path d="M33 36c-8-7-11-14-8-22 8 5 12 12 12 20Z" fill="#0B224B"/><path d="M47 23l13-8-10 13Z" fill="#F59E0B"/><circle cx="39" cy="27" r="2" fill="#fff"/><path d="M25 36c-3 8-1 13 5 17-9 0-15-4-18-11Z" fill="#84cc16"/></svg>');
const KEYS = { certs:'colibri_certs', password:'colibri_admin_password', scriptUrl:'colibri_script_url', companyName:'colibri_company_name', companyLogo:'colibri_company_logo' };
const SCREEN_IDS = { inicio:'inicio', empresa:'empresa', clases:'clases', certificados:'certificados', admin:'admin-screen' };

let certificates = loadCerts();
let isAdmin = false;
let adminPassword = '';
let workbook = null;
let pendingImports = [];
let gradeSelections = {};

function navigateTo(screen, options={}) {
  if(!Object.prototype.hasOwnProperty.call(SCREEN_IDS,screen)) screen='inicio';
  if(screen==='admin'&&!isAdmin) { openModal('login-modal'); return false; }
  const destination=document.getElementById(SCREEN_IDS[screen]);
  if(!destination) return false;
  document.querySelectorAll('.app-screen').forEach(view=>view.classList.add('hidden'));
  destination.classList.remove('hidden');
  destination.classList.remove('motion-safe:animate-cinematic-enter');
  void destination.offsetWidth;
  destination.classList.add('motion-safe:animate-cinematic-enter');
  document.querySelectorAll('[data-screen-nav]').forEach(link=>{
    const active=link.dataset.screenNav===screen;
    link.classList.toggle('is-active',active);
    if(active) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current');
  });
  const mobileMenu=document.getElementById('mobile-navigation');
  if(mobileMenu) mobileMenu.classList.add('hidden');
  const menuButton=document.getElementById('mobile-menu-button');
  if(menuButton) menuButton.setAttribute('aria-expanded','false');
  if(options.history!==false) window.history.pushState({screen},'',`#${screen}`);
  window.scrollTo({top:0,behavior:'smooth'});
  return true;
}
function screenFromLocation() {
  if(new URLSearchParams(window.location.search).get('cert')) return 'certificados';
  const route=window.location.hash.slice(1);
  return Object.prototype.hasOwnProperty.call(SCREEN_IDS,route)?route:'inicio';
}

function loadCerts() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEYS.certs));
    return Array.isArray(saved) ? saved : [];
  } catch (_) { return []; }
}
function saveCerts() { localStorage.setItem(KEYS.certs, JSON.stringify(certificates)); }
function escapeHtml(value) { const div=document.createElement('div'); div.textContent=String(value ?? ''); return div.innerHTML; }
function escapeAttr(value) { return escapeHtml(value).replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }
function normalizeCert(cert) {
  return {
    codigo:String(cert.codigo||'').trim().toUpperCase(), dni:String(cert.dni||'').trim().toUpperCase(),
    estudiante:String(cert.estudiante||'').trim(), programa:String(cert.programa||'').trim(),
    tipo:String(cert.tipo||'Institucional').trim(), horas:String(cert.horas||'').trim(),
    fecha:String(cert.fecha||'').trim(), promedio:String(cert.promedio??'').trim(),
    estado:String(cert.estado||'').trim().toUpperCase(),
    driveUrl:String(cert.driveUrl||'').trim(), driveFileId:String(cert.driveFileId||'').trim()
  };
}
function getScriptUrl() { return (localStorage.getItem(KEYS.scriptUrl)||'').trim(); }
function localDate() {
  const date=new Date();
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}

function applyBrand() {
  const name=localStorage.getItem(KEYS.companyName)||'Colibrí Dev.';
  const logo=localStorage.getItem(KEYS.companyLogo)||DEFAULT_LOGO;
  document.title=name+' | Tecnología y formación';
  ['company-name','footer-company-name','admin-company-name'].forEach(id=>{ const el=document.getElementById(id); if(el) el.textContent=name; });
  const diplomaName=document.getElementById('diploma-company-name'); if(diplomaName) diplomaName.textContent=name.toUpperCase();
  ['brand-logo','diploma-logo','brand-preview'].forEach(id=>{ const el=document.getElementById(id); if(el) el.src=logo; });
  const nameInput=document.getElementById('company-name-input'); if(nameInput) nameInput.value=name;
}
function setBrandFeedback(message,success) {
  const el=document.getElementById('brand-feedback');
  el.textContent=message;
  el.className='mt-3 block text-sm '+(success?'text-green-700':'text-red-700');
}
function readLogoFile(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });
}

function jsonp(url, action, payload={}) {
  return new Promise((resolve,reject) => {
    const callback='__colibri_'+Date.now()+'_'+Math.floor(Math.random()*100000);
    const script=document.createElement('script');
    const timer=setTimeout(()=>finish(new Error('La conexión tardó demasiado')),20000);
    function finish(error,data) { clearTimeout(timer); delete window[callback]; if(script.parentNode) script.remove(); error ? reject(error) : resolve(data); }
    window[callback]=data=>finish(null,data);
    script.onerror=()=>finish(new Error('Error de conexión con Google Apps Script'));
    const params=new URLSearchParams({action,payload:JSON.stringify(payload),callback});
    script.src=url+(url.includes('?')?'&':'?')+params.toString();
    document.head.appendChild(script);
  });
}
async function api(action,payload={}) {
  const url=getScriptUrl();
  if(!url) return {ok:false,error:'NO_URL'};
  const requestPayload={...payload};
  if(isAdmin&&action!=='verify'&&!requestPayload.adminPassword) requestPayload.adminPassword=adminPassword;
  try {
    const res=await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,...requestPayload})});
    if(res.ok) {
      const raw=await res.text();
      if(!raw.trim().startsWith('<')) { const data=JSON.parse(raw); if(data&&(data.ok||data.error)) return data; }
    }
  } catch (_) {}
  try {
    const params=new URLSearchParams({action,payload:JSON.stringify(requestPayload)});
    const res=await fetch(url+'?'+params.toString());
    if(res.ok) { const data=await res.json(); if(data&&(data.ok||data.error)) return data; }
  } catch (_) {}
  try { return await jsonp(url,action,requestPayload); }
  catch(error) { return {ok:false,error:error.message||'CONNECTION_ERROR'}; }
}

async function verify(query) {
  const clean=String(query||'').trim().toUpperCase();
  if(!clean) return {ok:false,error:'EMPTY'};
  if(getScriptUrl()) {
    const remote=await api('verify',{query:clean});
    if(remote.ok&&remote.certificado) return {ok:true,certificado:normalizeCert(remote.certificado),generacionError:remote.generacionError||''};
    return {ok:false,error:remote.error||'CONNECTION_ERROR'};
  }
  const found=certificates.find(c=>String(c.codigo).toUpperCase()===clean||String(c.dni).toUpperCase()===clean);
  return found?{ok:true,certificado:normalizeCert(found)}:{ok:false,error:'NOT_FOUND'};
}
function showVerifyFeedback(type,message) {
  const box=document.getElementById('verify-feedback');
  box.className='mx-auto mt-5 max-w-2xl rounded-xl border px-4 py-3 text-sm font-semibold '+(type==='success'?'border-green-300 bg-green-50 text-green-800':'border-red-200 bg-red-50 text-red-700');
  box.textContent=message;
  box.classList.remove('hidden');
}
function renderCertificate(cert) {
  document.getElementById('certificate-result').classList.remove('hidden');
  document.getElementById('dip-estudiante').textContent=cert.estudiante;
  document.getElementById('dip-programa').textContent=cert.programa;
  document.getElementById('dip-tipo').textContent=cert.tipo;
  document.getElementById('dip-horas').textContent=cert.horas;
  document.getElementById('dip-fecha').textContent=formatDate(cert.fecha);
  document.getElementById('dip-codigo').textContent=cert.codigo;
  const average=document.getElementById('dip-promedio');
  average.textContent=cert.promedio?`Promedio: ${cert.promedio}`:'';
  average.classList.toggle('hidden',!cert.promedio);
  const driveLink=document.getElementById('open-drive-certificate');
  if(cert.driveUrl) { driveLink.href=cert.driveUrl; driveLink.classList.remove('hidden'); }
  else { driveLink.removeAttribute('href'); driveLink.classList.add('hidden'); }
  const qr=document.getElementById('certificate-qr'); qr.innerHTML='';
  if(window.QRCode) {
    const url=new URL(window.location.href); url.search=''; url.searchParams.set('cert',cert.codigo); url.hash='#certificados';
    new QRCode(qr,{text:url.toString(),width:92,height:92,colorDark:'#0B224B',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.H});
  }
  document.getElementById('certificate-result').scrollIntoView({behavior:'smooth',block:'center'});
}
function formatDate(value) {
  if(!value) return 'Sin fecha';
  const text=String(value);
  let date;
  if(/^\d{4}-\d{2}-\d{2}$/.test(text)) date=new Date(text+'T00:00:00');
  else if(/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(text)) { const [day,month,year]=text.split('/').map(Number); date=new Date(year,month-1,day); }
  else date=new Date(text);
  return isNaN(date)?value:new Intl.DateTimeFormat('es-CO',{day:'2-digit',month:'long',year:'numeric'}).format(date);
}
async function handleVerify(raw) {
  const clean=String(raw||'').trim();
  document.getElementById('certificate-result').classList.add('hidden');
  const result=await verify(clean);
  if(result.ok) {
    showVerifyFeedback('success',result.generacionError?'Certificado válido. No se pudo guardar una copia en Drive; contacte al administrador.':'Certificado válido.');
    renderCertificate(result.certificado);
  } else if(result.error==='NOT_APPROVED') {
    showVerifyFeedback('error','Registro encontrado, pero el promedio es inferior a 10,5. No se emitirá un certificado.');
  } else if(result.error==='AVERAGE_REQUIRED') {
    showVerifyFeedback('error','Registro encontrado, pero todavía no tiene un promedio válido para emitir el certificado.');
  } else if(result.error==='CONNECTION_ERROR'||result.error==='NO_URL') {
    showVerifyFeedback('error','No fue posible consultar Google Sheets. Intente más tarde o contacte al administrador.');
  } else {
    showVerifyFeedback('error',clean?'No se encontró un certificado registrado con ese código o DNI.':'Ingrese un código de certificado o DNI.');
  }
}

function openModal(id) { document.getElementById(id).classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }
function switchTab(name) {
  document.querySelectorAll('.admin-tab').forEach(tab=>tab.classList.toggle('active',tab.dataset.tab===name));
  document.querySelectorAll('.admin-tab-panel').forEach(panel=>panel.classList.add('hidden'));
  document.getElementById('tab-'+name).classList.remove('hidden');
  if(name==='tabla') renderTable();
}
function resetForm() {
  document.getElementById('certificate-form').reset();
  document.getElementById('cert-editing-code').value='';
  document.getElementById('cert-date').value=localDate();
  document.getElementById('save-certificate').textContent='Guardar certificado';
}
function showSyncFeedback(message,success=true) {
  const feedback=document.getElementById('sync-feedback');
  feedback.textContent=message;
  feedback.className='mt-3 block text-sm '+(success?'text-green-700':'text-red-700');
}
async function saveCertificate(event) {
  event.preventDefault();
  const original=document.getElementById('cert-editing-code').value.toUpperCase();
  const cert=normalizeCert({
    codigo:document.getElementById('cert-code').value,dni:document.getElementById('cert-dni').value,
    estudiante:document.getElementById('cert-student').value,programa:document.getElementById('cert-program').value,
    tipo:document.getElementById('cert-type').value,horas:document.getElementById('cert-hours').value,
    promedio:document.getElementById('cert-average').value,fecha:document.getElementById('cert-date').value
  });
  cert.estado=statusForAverage(cert.promedio);
  if(!cert.codigo||!cert.dni||!cert.estudiante||!cert.programa) return;
  const button=document.getElementById('save-certificate');
  button.disabled=true;
  try {
    if(getScriptUrl()) {
      const response=await api('saveCert',cert);
      if(!response.ok) { showSyncFeedback('No se pudo guardar en Google Sheets. Revise la conexión antes de continuar.',false); return; }
      if(Array.isArray(response.certificados)) certificates=response.certificados.map(normalizeCert);
      else await refreshCertificates();
    } else {
      if(original&&original!==cert.codigo) certificates=certificates.filter(c=>c.codigo!==original);
      const index=certificates.findIndex(c=>c.codigo===cert.codigo);
      if(index>=0) certificates[index]=cert; else certificates.unshift(cert);
    }
    saveCerts(); resetForm(); switchTab('tabla');
  } finally { button.disabled=false; }
}
async function deleteCertificate(code) {
  if(!confirm('¿Eliminar el certificado '+code+'?')) return;
  if(getScriptUrl()) {
    const response=await api('deleteCert',{codigo:code});
    if(!response.ok) { showSyncFeedback('No se pudo eliminar el registro de Google Sheets.',false); return; }
  }
  certificates=certificates.filter(c=>c.codigo!==code); saveCerts(); renderTable();
}
function editCertificate(code) {
  const cert=certificates.find(c=>c.codigo===code); if(!cert) return;
  document.getElementById('cert-editing-code').value=cert.codigo;
  document.getElementById('cert-code').value=cert.codigo;
  document.getElementById('cert-dni').value=cert.dni;
  document.getElementById('cert-student').value=cert.estudiante;
  document.getElementById('cert-program').value=cert.programa;
  document.getElementById('cert-type').value=cert.tipo;
  document.getElementById('cert-hours').value=cert.horas;
  document.getElementById('cert-average').value=cert.promedio;
  document.getElementById('cert-date').value=cert.fecha;
  document.getElementById('save-certificate').textContent='Actualizar certificado'; switchTab('emitir');
}
function renderTable(filter='') {
  const term=filter.trim().toUpperCase();
  const rows=certificates.filter(c=>[c.codigo,c.dni,c.estudiante,c.programa,c.tipo,c.promedio].join(' ').toUpperCase().includes(term));
  document.getElementById('certificate-table-body').innerHTML=rows.map(c=>{
    const status=c.estado||statusForAverage(c.promedio);
    return `<tr><td><strong>${escapeHtml(c.codigo)}</strong></td><td>${escapeHtml(c.estudiante)}</td><td>${escapeHtml(c.dni)}</td><td>${escapeHtml(c.programa)}</td><td>${escapeHtml(c.promedio||'—')}</td><td><span class="status-pill status-${status.toLowerCase()}">${escapeHtml(status)}</span></td><td><button class="table-action" data-view="${escapeAttr(c.codigo)}">Ver</button><button class="table-action" data-edit="${escapeAttr(c.codigo)}">Editar</button><button class="table-action danger" data-delete="${escapeAttr(c.codigo)}">Eliminar</button></td></tr>`;
  }).join('')||'<tr><td colspan="7" class="py-8 text-center text-slate-500">No hay certificados registrados.</td></tr>';
}
async function refreshCertificates() {
  if(!getScriptUrl()) return {ok:false,error:'NO_URL'};
  const response=await api('getAll');
  if(response.ok&&Array.isArray(response.certificados)) {
    certificates=response.certificados.map(normalizeCert); saveCerts();
    if(isAdmin) renderTable(document.getElementById('certificate-search').value);
  }
  return response;
}
async function syncFromSheet() {
  const url=document.getElementById('script-url').value.trim();
  const feedback=document.getElementById('sync-feedback');
  if(!url) { showSyncFeedback('Ingrese la URL de implementación de Google Apps Script.',false); return; }
  localStorage.setItem(KEYS.scriptUrl,url);
  feedback.textContent='Sincronizando...'; feedback.className='mt-3 block text-sm text-slate-600';
  const result=await refreshCertificates();
  if(result.ok) {
    showSyncFeedback('Conexión correcta: '+certificates.length+' registros sincronizados.',true);
    if(workbook) renderImportPreview();
  }
  else showSyncFeedback('No se pudo sincronizar. Revise la URL y los permisos del Apps Script.',false);
}

function normalizeHeader(value) {
  return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}
function findColumn(headers,aliases) {
  const normalized=headers.map(header=>({header,key:normalizeHeader(header)}));
  const choices=aliases.map(normalizeHeader);
  const match=normalized.find(item=>choices.includes(item.key));
  return match?match.header:null;
}
function parseNumber(value) {
  if(typeof value==='number'&&Number.isFinite(value)) return value;
  const match=String(value??'').trim().replace(/\s/g,'').match(/-?\d+(?:[.,]\d+)?/);
  if(!match) return null;
  const parsed=Number(match[0].replace(',','.'));
  return Number.isFinite(parsed)?parsed:null;
}
function statusForAverage(value) {
  const average=parseNumber(value);
  if(average===null) return 'PENDIENTE';
  return average>=10.5?'APROBADO':'DESAPROBADO';
}
const COLUMN_ALIASES={
  dni:['dni','documento','numero documento','n documento','identificacion','cedula','cedula de ciudadania','numero de cedula','id estudiante','student id'],
  estudiante:['nombre','estudiante','alumno','nombre completo','nombres y apellidos','nombre del estudiante','nombres','full name','student name'],
  programa:['programa','curso','nombre del curso','capacitacion','formacion','diplomado','course','program'],
  tipo:['tipo','tipo de certificado'],
  horas:['horas','horas academicas','intensidad horaria','duracion horas'],
  fecha:['fecha','fecha de finalizacion','fecha de emision','fecha final'],
  promedio:['promedio','average','nota final','calificacion final','promedio final','final grade']
};
function extractRecords(sheetName) {
  const rows=XLSX.utils.sheet_to_json(workbook.Sheets[sheetName],{defval:'',raw:false});
  if(!rows.length) return {headers:[],records:[],invalid:0,averageDescription:'No se encontraron filas.'};
  const headers=Object.keys(rows[0]);
  const mapped=Object.fromEntries(Object.keys(COLUMN_ALIASES).map(key=>[key,findColumn(headers,COLUMN_ALIASES[key])]));
  const detectedGradeColumns=headers.filter(header=>{
    const key=normalizeHeader(header);
    const gradeName=/^(nota|calificacion|calif|grade|score|puntaje|evaluacion|parcial|examen|quiz|taller|actividad|trabajo)(\s|\d|$)/.test(key);
    return gradeName&&!/(promedio|total|maximo|ponderacion|porcentaje|peso)/.test(key)&&header!==mapped.promedio;
  });
  const nonGradeAliases=new Set(Object.values(mapped).filter(Boolean));
  const gradeCandidates=headers.filter(header=>!nonGradeAliases.has(header)&&rows.some(row=>parseNumber(row[header])!==null));
  const availableDetectedGrades=detectedGradeColumns.filter(header=>gradeCandidates.includes(header));
  const gradeColumns=Object.prototype.hasOwnProperty.call(gradeSelections,sheetName)
    ? gradeSelections[sheetName].filter(header=>gradeCandidates.includes(header))
    : availableDetectedGrades;
  let invalid=0;
  const records=rows.map(row=>{
    const dni=String(mapped.dni?row[mapped.dni]||'':'').trim();
    const estudiante=String(mapped.estudiante?row[mapped.estudiante]||'':'').trim();
    if(!dni||!estudiante) { invalid++; return null; }
    let promedio='';
    if(mapped.promedio) {
      const existing=parseNumber(row[mapped.promedio]);
      if(existing!==null) promedio=String(Math.round(existing*100)/100);
    }
    if(promedio===''&&gradeColumns.length) {
      const grades=gradeColumns.map(header=>parseNumber(row[header])).filter(value=>value!==null);
      if(grades.length) promedio=(grades.reduce((sum,value)=>sum+value,0)/grades.length).toFixed(2).replace(/\.00$/,'');
    }
    const fields={};
    headers.forEach(header=>{ if(header&&String(row[header]??'').trim()!=='') fields[String(header).trim()]=String(row[header]).trim(); });
    return {
      dni,estudiante,programa:String(mapped.programa?row[mapped.programa]||'':'').trim()||'Programa de formación',
      tipo:String(mapped.tipo?row[mapped.tipo]||'':'').trim()||'Institucional',
      horas:String(mapped.horas?row[mapped.horas]||'':'').trim(),fecha:String(mapped.fecha?row[mapped.fecha]||'':'').trim()||localDate(),
      promedio,campos:fields
    };
  }).filter(Boolean);
  const averageDescription=mapped.promedio?'Se usará el promedio incluido en la hoja.':gradeColumns.length?`Promedio simple de ${gradeColumns.length} columna(s) de notas: ${gradeColumns.join(', ')}.`:'No se encontró promedio ni columnas de notas; el promedio quedará vacío.';
  return {headers,records,invalid,averageDescription,mapped,gradeColumns,gradeCandidates};
}
function renderImportPreview() {
  if(!workbook) return;
  const sheetName=document.getElementById('excel-sheet-select').value;
  const result=extractRecords(sheetName);
  pendingImports=result.records;
  const approved=result.records.filter(record=>statusForAverage(record.promedio)==='APROBADO').length;
  const failed=result.records.filter(record=>statusForAverage(record.promedio)==='DESAPROBADO').length;
  const pending=result.records.length-approved-failed;
  const summary=document.getElementById('excel-import-summary');
  const mapText=`Columnas detectadas: estudiante ${result.mapped?.estudiante||'no detectado'}, documento ${result.mapped?.dni||'no detectado'}, programa ${result.mapped?.programa||'no detectado'}.`;
  summary.textContent=`${result.records.length} estudiante(s) listos: ${approved} aprobado(s), ${failed} desaprobado(s), ${pending} pendiente(s); mínimo 10,5. ${result.invalid} fila(s) omitidas por falta de nombre o documento. ${result.averageDescription} ${mapText}`;
  const picker=document.getElementById('excel-grade-picker');
  const options=document.getElementById('excel-grade-options');
  picker.classList.toggle('hidden',!!result.mapped?.promedio||!result.gradeCandidates.length);
  options.innerHTML=result.gradeCandidates.map(header=>`<label class="grade-option"><input type="checkbox" data-grade-column="${escapeAttr(header)}" ${result.gradeColumns.includes(header)?'checked':''}><span>${escapeHtml(header)}</span></label>`).join('');
  const head=document.getElementById('excel-preview-head');
  const body=document.getElementById('excel-preview-body');
  const headers=result.headers.slice(0,6);
  head.innerHTML='<tr>'+headers.map(header=>`<th>${escapeHtml(header)}</th>`).join('')+'</tr>';
  const sample=XLSX.utils.sheet_to_json(workbook.Sheets[sheetName],{defval:'',raw:false}).slice(0,5);
  body.innerHTML=sample.map(row=>'<tr>'+headers.map(header=>`<td>${escapeHtml(row[header])}</td>`).join('')+'</tr>').join('')||'<tr><td class="py-5 text-slate-500">La pestaña no contiene datos.</td></tr>';
  const button=document.getElementById('import-excel-button');
  button.disabled=!result.records.length||!getScriptUrl();
  if(!getScriptUrl()) summary.textContent+=' Configure primero la conexión de Google Sheets en la pestaña Configuración.';
}
function showImportFeedback(message,success=true) {
  const feedback=document.getElementById('excel-import-feedback');
  feedback.textContent=message;
  feedback.className='rounded-lg border px-4 py-3 text-sm '+(success?'border-green-200 bg-green-50 text-green-800':'border-red-200 bg-red-50 text-red-800');
}
function buildImportBatches(records) {
  const batches=[]; let current=[];
  for(const record of records) {
    const candidate=[...current,record];
    const size=encodeURIComponent(JSON.stringify({registros:candidate})).length;
    if(current.length&&(size>2600||candidate.length>=8)) { batches.push(current); current=[record]; }
    else current=candidate;
  }
  if(current.length) batches.push(current);
  return batches;
}
async function importExcelRecords() {
  if(!pendingImports.length||!getScriptUrl()) return;
  const button=document.getElementById('import-excel-button');
  button.disabled=true;
  const batches=buildImportBatches(pendingImports);
  let inserted=0,updated=0,failed=0;
  for(let index=0;index<batches.length;index++) {
    showImportFeedback(`Importando bloque ${index+1} de ${batches.length}…`);
    const response=await api('importBatch',{registros:batches[index]});
    if(response.ok) { inserted+=Number(response.insertados||0); updated+=Number(response.actualizados||0); }
    else failed+=batches[index].length;
  }
  const sync=await refreshCertificates();
  if(sync.ok) {
    renderTable();
    showImportFeedback(`Importación terminada: ${inserted} registro(s) nuevo(s), ${updated} actualizado(s)${failed?`, ${failed} con error`:''}. Los códigos quedaron guardados en Google Sheets.`);
  } else showImportFeedback('Los datos se enviaron, pero no se pudo volver a leer Google Sheets. Verifique la conexión.',false);
  button.disabled=!pendingImports.length||!getScriptUrl();
}
async function loadWorkbook(file) {
  const controls=document.getElementById('excel-workbook-controls');
  controls.classList.remove('hidden');
  if(!window.XLSX) { showImportFeedback('No se pudo cargar el lector de Excel. Recargue la página e inténtelo nuevamente.',false); return; }
  try {
    const data=await file.arrayBuffer();
    workbook=XLSX.read(data,{type:'array',cellDates:true});
    gradeSelections={};
    const select=document.getElementById('excel-sheet-select');
    select.innerHTML=workbook.SheetNames.map(name=>`<option value="${escapeAttr(name)}">${escapeHtml(name)}</option>`).join('');
    controls.classList.remove('hidden');
    renderImportPreview();
    document.getElementById('excel-import-feedback').classList.add('hidden');
  } catch (_) { showImportFeedback('No se pudo leer el archivo. Compruebe que sea un Excel o CSV válido.',false); }
}

window.addEventListener('DOMContentLoaded',()=>{
  applyBrand();
  navigateTo(screenFromLocation(),{history:false});
  window.addEventListener('popstate',()=>navigateTo(screenFromLocation(),{history:false}));
  document.querySelectorAll('[data-screen-nav]').forEach(link=>link.addEventListener('click',e=>{
    e.preventDefault(); navigateTo(link.dataset.screenNav);
  }));
  document.getElementById('mobile-menu-button').addEventListener('click',()=>{
    const menu=document.getElementById('mobile-navigation');
    const opening=menu.classList.contains('hidden');
    menu.classList.toggle('hidden',!opening);
    document.getElementById('mobile-menu-button').setAttribute('aria-expanded',String(opening));
  });
  document.getElementById('cert-date').value=localDate();
  document.getElementById('script-url').value=getScriptUrl();
  document.getElementById('verify-form').addEventListener('submit',e=>{e.preventDefault();handleVerify(document.getElementById('verify-input').value);});
  document.getElementById('admin-access').addEventListener('click',()=>isAdmin?navigateTo('admin'):openModal('login-modal'));
  document.querySelectorAll('[data-close]').forEach(btn=>btn.addEventListener('click',()=>closeModal(btn.dataset.close)));
  document.querySelectorAll('.modal').forEach(modal=>modal.addEventListener('click',e=>{if(e.target===modal) closeModal(modal.id);}));
  document.getElementById('login-form').addEventListener('submit',async e=>{
    e.preventDefault(); const pass=document.getElementById('admin-password').value;
    const saved=localStorage.getItem(KEYS.password)||DEFAULT_PASSWORD;
    let authenticated=pass===saved;
    let authError='';
    if(getScriptUrl()) {
      const result=await api('adminAuth',{adminPassword:pass});
      authenticated=!!result.ok;
      authError=result.error||'';
    }
    if(authenticated) {
      adminPassword=pass;
      isAdmin=true; closeModal('login-modal'); navigateTo('admin');
      if(getScriptUrl()) { const result=await refreshCertificates(); if(!result.ok) showSyncFeedback('No se pudo cargar Google Sheets. Revise la conexión.',false); }
      renderTable();
    } else { const fb=document.getElementById('login-feedback'); fb.textContent=authError==='ADMIN_NOT_INITIALIZED'?'Inicialice la clave desde el editor de Apps Script.':'Contraseña incorrecta o sin conexión con Apps Script.'; fb.classList.remove('hidden'); }
  });
  document.getElementById('admin-exit').addEventListener('click',()=>{
    isAdmin=false; adminPassword=''; navigateTo('inicio');
  });
  document.querySelectorAll('.admin-tab').forEach(tab=>tab.addEventListener('click',()=>switchTab(tab.dataset.tab)));
  document.getElementById('certificate-form').addEventListener('submit',saveCertificate);
  document.getElementById('reset-certificate-form').addEventListener('click',resetForm);
  document.getElementById('certificate-search').addEventListener('input',e=>renderTable(e.target.value));
  document.getElementById('certificate-table-body').addEventListener('click',e=>{
    const btn=e.target.closest('button'); if(!btn) return;
    if(btn.dataset.view) { navigateTo('certificados'); handleVerify(btn.dataset.view); }
    if(btn.dataset.edit) editCertificate(btn.dataset.edit);
    if(btn.dataset.delete) deleteCertificate(btn.dataset.delete);
  });
  document.getElementById('save-script-url').addEventListener('click',syncFromSheet);
  document.getElementById('excel-file').addEventListener('change',e=>{const file=e.target.files[0]; if(file) loadWorkbook(file);});
  document.getElementById('excel-sheet-select').addEventListener('change',renderImportPreview);
  document.getElementById('excel-grade-options').addEventListener('change',e=>{
    const checkbox=e.target.closest('[data-grade-column]'); if(!checkbox||!workbook) return;
    const sheetName=document.getElementById('excel-sheet-select').value;
    gradeSelections[sheetName]=Array.from(document.querySelectorAll('#excel-grade-options [data-grade-column]:checked')).map(input=>input.dataset.gradeColumn);
    renderImportPreview();
  });
  document.getElementById('import-excel-button').addEventListener('click',importExcelRecords);
  document.getElementById('password-form').addEventListener('submit',e=>{
    e.preventDefault(); const one=document.getElementById('new-password').value,two=document.getElementById('confirm-password').value,fb=document.getElementById('password-feedback');
    if(one!==two) { fb.textContent='Las contraseñas no coinciden.'; fb.className='mt-3 block text-sm text-red-700'; return; }
    if(one.length<8) { fb.textContent='La contraseña debe tener al menos 8 caracteres.'; fb.className='mt-3 block text-sm text-red-700'; return; }
    if(getScriptUrl()) {
      api('changeAdminPassword',{currentPassword:adminPassword,newPassword:one}).then(response=>{
        if(!response.ok) { fb.textContent='No se pudo actualizar la clave en Apps Script.'; fb.className='mt-3 block text-sm text-red-700'; return; }
        adminPassword=one; e.target.reset(); fb.textContent='Contraseña actualizada en Google Apps Script.'; fb.className='mt-3 block text-sm text-green-700';
      });
    } else {
      localStorage.setItem(KEYS.password,one); e.target.reset(); fb.textContent='Contraseña actualizada en este navegador.'; fb.className='mt-3 block text-sm text-green-700';
    }
  });
  document.getElementById('company-logo-input').addEventListener('change',async e=>{
    const file=e.target.files[0]; if(!file) return;
    if(!file.type.startsWith('image/')) { setBrandFeedback('Seleccione un archivo de imagen válido.',false); e.target.value=''; return; }
    if(file.size>512*1024) { setBrandFeedback('El logo supera el límite de 512 KB.',false); e.target.value=''; return; }
    try { document.getElementById('brand-preview').src=await readLogoFile(file); setBrandFeedback('Vista previa lista. Pulse Guardar identidad para aplicar el logo.',true); }
    catch(error) { setBrandFeedback(error.message,false); }
  });
  document.getElementById('save-brand').addEventListener('click',async()=>{
    const name=document.getElementById('company-name-input').value.trim();
    const file=document.getElementById('company-logo-input').files[0];
    if(!name) { setBrandFeedback('Ingrese el nombre de la empresa.',false); return; }
    if(file&&file.size>512*1024) { setBrandFeedback('El logo supera el límite de 512 KB.',false); return; }
    try {
      const logo=file?await readLogoFile(file):null;
      localStorage.setItem(KEYS.companyName,name);
      if(logo) localStorage.setItem(KEYS.companyLogo,logo);
      applyBrand(); document.getElementById('company-logo-input').value='';
      setBrandFeedback(logo?'Nombre y logo guardados en este navegador.':'Nombre de la empresa guardado en este navegador.',true);
    } catch (_) { setBrandFeedback('No se pudo guardar la identidad. Pruebe con una imagen más pequeña o libere espacio del navegador.',false); }
  });
  document.getElementById('reset-brand').addEventListener('click',()=>{
    localStorage.removeItem(KEYS.companyName); localStorage.removeItem(KEYS.companyLogo);
    document.getElementById('company-logo-input').value=''; applyBrand(); setBrandFeedback('Se restauraron el nombre y el logo iniciales.',true);
  });
  document.getElementById('print-certificate').addEventListener('click',()=>window.print());
  const cert=new URLSearchParams(window.location.search).get('cert');
  if(cert) { document.getElementById('verify-input').value=cert; handleVerify(cert); }
});

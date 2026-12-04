const DEFAULT_PASSWORD = 'COLIBRI2026';
const KEYS = { certs:'colibri_certs', password:'colibri_admin_password', scriptUrl:'colibri_script_url' };

const demoCert = {
  codigo:'COL-2026-001', dni:'12345678', estudiante:'MARIA GOMEZ',
  programa:'Gestión Práctica de Inteligencia Artificial', tipo:'Institucional',
  horas:'120 horas académicas', fecha:'2026-12-04'
};

let certificates = loadCerts();
let isAdmin = false;

function loadCerts() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEYS.certs));
    return Array.isArray(saved) ? saved : [demoCert];
  } catch (_) { return [demoCert]; }
}
function saveCerts() { localStorage.setItem(KEYS.certs, JSON.stringify(certificates)); }
function escapeHtml(value) { const div=document.createElement('div'); div.textContent=String(value||''); return div.innerHTML; }
function normalizeCert(cert) { return { codigo:String(cert.codigo||'').trim().toUpperCase(), dni:String(cert.dni||'').trim().toUpperCase(), estudiante:String(cert.estudiante||'').trim().toUpperCase(), programa:String(cert.programa||'').trim(), tipo:String(cert.tipo||'Institucional').trim(), horas:String(cert.horas||'').trim(), fecha:String(cert.fecha||'').trim() }; }

function getScriptUrl() { return localStorage.getItem(KEYS.scriptUrl) || ''; }

function jsonp(url, action, payload={}) {
  return new Promise((resolve,reject) => {
    const callback='__colibri_'+Date.now()+'_'+Math.floor(Math.random()*100000);
    const script=document.createElement('script');
    const timer=setTimeout(()=>finish(new Error('La conexión tardó demasiado')),12000);
    function finish(error,data) { clearTimeout(timer); delete window[callback]; if(script.parentNode) script.remove(); error ? reject(error) : resolve(data); }
    window[callback]=data=>finish(null,data);
    script.onerror=()=>finish(new Error('Error de conexión con Google Apps Script'));
    script.src=url+(url.includes('?')?'&':'?')+'action='+encodeURIComponent(action)+'&payload='+encodeURIComponent(JSON.stringify(payload))+'&callback='+encodeURIComponent(callback);
    document.head.appendChild(script);
  });
}

async function api(action,payload={}) {
  const url=getScriptUrl();
  if(!url) return {ok:false,error:'NO_URL'};
  try {
    const res=await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action,...payload})});
    if(res.ok) { const data=await res.json(); if(data && (data.ok||data.error)) return data; }
  } catch (_) {}
  try { const res=await fetch(url+'?action='+encodeURIComponent(action)+'&payload='+encodeURIComponent(JSON.stringify(payload))); if(res.ok) return await res.json(); } catch (_) {}
  return jsonp(url,action,payload);
}

async function verify(query) {
  const clean=String(query||'').trim().toUpperCase();
  if(!clean) return {ok:false,error:'EMPTY'};
  if(getScriptUrl()) {
    const remote=await api('verify',{query:clean});
    if(remote.ok && remote.certificado) return {ok:true,certificado:normalizeCert(remote.certificado)};
  }
  const found=certificates.find(c=>c.codigo.toUpperCase()===clean||c.dni.toUpperCase()===clean);
  return found?{ok:true,certificado:normalizeCert(found)}:{ok:false,error:'NOT_FOUND'};
}

function showVerifyFeedback(type,message) {
  const box=document.getElementById('verify-feedback');
  box.className='mx-auto mt-5 max-w-2xl rounded-lg border px-4 py-3 text-sm font-semibold '+(type==='success'?'border-green-300 bg-green-50 text-green-800':'border-red-200 bg-red-50 text-red-700');
  box.innerHTML=message;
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
  const qr=document.getElementById('certificate-qr'); qr.innerHTML='';
  const url=new URL(window.location.href); url.search=''; url.searchParams.set('cert',cert.codigo);
  new QRCode(qr,{text:url.toString(),width:92,height:92,colorDark:'#0B224B',colorLight:'#ffffff',correctLevel:QRCode.CorrectLevel.H});
  document.getElementById('certificate-result').scrollIntoView({behavior:'smooth',block:'center'});
}
function formatDate(value) { if(!value) return 'Sin fecha'; const date=new Date(value+'T00:00:00'); return isNaN(date)?value:new Intl.DateTimeFormat('es-ES',{day:'2-digit',month:'long',year:'numeric'}).format(date); }

async function handleVerify(raw) { 
  const clean=String(raw||'').trim();
  document.getElementById('certificate-result').classList.add('hidden');
  const result=await verify(clean);
  if(result.ok) { showVerifyFeedback('success','Certificado válido y registrado en el sistema.'); renderCertificate(result.certificado); }
  else showVerifyFeedback('error',clean?'No se encontró un certificado con ese código o DNI.':'Ingrese un código de certificado o DNI.');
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
  document.getElementById('cert-date').value=new Date().toISOString().slice(0,10);
  document.getElementById('save-certificate').textContent='Guardar certificado';
}

async function saveCertificate(event) {
  event.preventDefault();
  const original=document.getElementById('cert-editing-code').value.toUpperCase();
  const cert=normalizeCert({codigo:document.getElementById('cert-code').value,dni:document.getElementById('cert-dni').value,estudiante:document.getElementById('cert-student').value,programa:document.getElementById('cert-program').value,tipo:document.getElementById('cert-type').value,horas:document.getElementById('cert-hours').value||'120 horas académicas',fecha:document.getElementById('cert-date').value});
  if(!cert.codigo||!cert.dni||!cert.estudiante||!cert.programa) return;
  if(original && original!==cert.codigo) certificates=certificates.filter(c=>c.codigo!==original);
  const index=certificates.findIndex(c=>c.codigo===cert.codigo); if(index>=0) certificates[index]=cert; else certificates.unshift(cert);
  saveCerts();
  if(getScriptUrl()) await api('saveCert',cert);
  resetForm(); switchTab('tabla');
}

async function deleteCertificate(code) {
  if(!confirm('¿Eliminar el certificado '+code+'?')) return;
  certificates=certificates.filter(c=>c.codigo!==code); saveCerts();
  if(getScriptUrl()) await api('deleteCert',{codigo:code}); renderTable();
}
function editCertificate(code) {
  const cert=certificates.find(c=>c.codigo===code); if(!cert) return;
  document.getElementById('cert-editing-code').value=cert.codigo;
  document.getElementById('cert-code').value=cert.codigo; document.getElementById('cert-dni').value=cert.dni;
  document.getElementById('cert-student').value=cert.estudiante; document.getElementById('cert-program').value=cert.programa;
  document.getElementById('cert-type').value=cert.tipo; document.getElementById('cert-hours').value=cert.horas; document.getElementById('cert-date').value=cert.fecha;
  document.getElementById('save-certificate').textContent='Actualizar certificado'; switchTab('emitir');
}

function renderTable(filter='') {
  const term=filter.trim().toUpperCase();
  const rows=certificates.filter(c=>[c.codigo,c.dni,c.estudiante,c.programa,c.tipo].join(' ').toUpperCase().includes(term));
  document.getElementById('certificate-table-body').innerHTML=rows.map(c=>`<tr><td><strong>${escapeHtml(c.codigo)}</strong></td><td>${escapeHtml(c.estudiante)}</td><td>${escapeHtml(c.programa)}</td><td>${escapeHtml(c.tipo)}</td><td><button class="table-action" data-view="${escapeHtml(c.codigo)}">Ver</button><button class="table-action" data-edit="${escapeHtml(c.codigo)}">Editar</button><button class="table-action danger" data-delete="${escapeHtml(c.codigo)}">Eliminar</button></td></tr>`).join('')||'<tr><td colspan="5" class="py-8 text-center text-slate-500">No hay certificados.</td></tr>';
}

async function syncFromSheet() {
  const url=document.getElementById('script-url').value.trim();
  localStorage.setItem(KEYS.scriptUrl,url); const feedback=document.getElementById('sync-feedback');
  if(!url) { feedback.textContent='Ingrese una URL válida.'; feedback.className='mt-3 block text-sm text-red-700'; return; }
  feedback.textContent='Sincronizando...'; feedback.className='mt-3 block text-sm text-slate-600';
  const result=await api('getAll');
  if(result.ok&&Array.isArray(result.certificados)) { certificates=result.certificados.map(normalizeCert); saveCerts(); feedback.textContent='Sincronización correcta: '+certificates.length+' certificados.'; feedback.className='mt-3 block text-sm text-green-700'; renderTable(); }
  else { feedback.textContent='No se pudo sincronizar. Verifique permisos y URL.'; feedback.className='mt-3 block text-sm text-red-700'; }
}

window.addEventListener('DOMContentLoaded',()=>{
  document.getElementById('cert-date').value=new Date().toISOString().slice(0,10);
  document.getElementById('script-url').value=getScriptUrl();
  document.getElementById('verify-form').addEventListener('submit',e=>{e.preventDefault();handleVerify(document.getElementById('verify-input').value);});
  document.getElementById('admin-access').addEventListener('click',()=>openModal('login-modal'));
  document.querySelectorAll('[data-close]').forEach(btn=>btn.addEventListener('click',()=>closeModal(btn.dataset.close)));
  document.querySelectorAll('.modal').forEach(modal=>modal.addEventListener('click',e=>{if(e.target===modal) closeModal(modal.id);}));
  document.getElementById('login-form').addEventListener('submit',e=>{e.preventDefault();const pass=document.getElementById('admin-password').value;const saved=localStorage.getItem(KEYS.password)||DEFAULT_PASSWORD;if(pass===saved){isAdmin=true;closeModal('login-modal');openModal('admin-modal');renderTable();}else{const fb=document.getElementById('login-feedback');fb.textContent='Contraseña incorrecta.';fb.classList.remove('hidden');}});
  document.querySelectorAll('.admin-tab').forEach(tab=>tab.addEventListener('click',()=>switchTab(tab.dataset.tab)));
  document.getElementById('certificate-form').addEventListener('submit',saveCertificate);
  document.getElementById('reset-certificate-form').addEventListener('click',resetForm);
  document.getElementById('certificate-search').addEventListener('input',e=>renderTable(e.target.value));
  document.getElementById('certificate-table-body').addEventListener('click',e=>{const btn=e.target.closest('button');if(!btn)return;if(btn.dataset.view)handleVerify(btn.dataset.view);if(btn.dataset.edit)editCertificate(btn.dataset.edit);if(btn.dataset.delete)deleteCertificate(btn.dataset.delete);});
  document.getElementById('save-script-url').addEventListener('click',syncFromSheet);
  document.getElementById('password-form').addEventListener('submit',e=>{e.preventDefault();const one=document.getElementById('new-password').value,two=document.getElementById('confirm-password').value,fb=document.getElementById('password-feedback');if(one!==two){fb.textContent='Las contraseñas no coinciden.';fb.className='mt-3 block text-sm text-red-700';return;}localStorage.setItem(KEYS.password,one);e.target.reset();fb.textContent='Contraseña actualizada.';fb.className='mt-3 block text-sm text-green-700';});
  document.getElementById('print-certificate').addEventListener('click',()=>window.print());
  const cert=new URLSearchParams(window.location.search).get('cert'); if(cert){document.getElementById('verify-input').value=cert;handleVerify(cert);} else if(getScriptUrl()) api('getAll').then(r=>{if(r.ok&&Array.isArray(r.certificados)&&r.certificados.length){certificates=r.certificados.map(normalizeCert);saveCerts();}});
});

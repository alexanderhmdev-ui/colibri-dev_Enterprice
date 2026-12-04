const DEFAULT_PASSWORD = 'COLIBRI2026';
const DEFAULT_LOGO = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#fff"/><path d="M18 33c8-13 19-16 31-11-8 2-13 7-16 15-5 1-10-1-15-4Z" fill="#3FA622"/><path d="M33 36c-8-7-11-14-8-22 8 5 12 12 12 20Z" fill="#0B224B"/><path d="M47 23l13-8-10 13Z" fill="#F59E0B"/><circle cx="39" cy="27" r="2" fill="#fff"/><path d="M25 36c-3 8-1 13 5 17-9 0-15-4-18-11Z" fill="#84cc16"/></svg>');
const KEYS = { certs:'colibri_certs', password:'colibri_admin_password', scriptUrl:'colibri_script_url', companyName:'colibri_company_name', companyLogo:'colibri_company_logo' };

const demoCert = {
  codigo:'COL-2026-001', dni:'12345678', estudiante:'MARIA GOMEZ',
  programa:'Programación de Aplicaciones Android con Android Studio', tipo:'Institucional',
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
function applyBrand() {
  const name=localStorage.getItem(KEYS.companyName)||'Colibrí Dev.';
  const logo=localStorage.getItem(KEYS.companyLogo)||DEFAULT_LOGO;
  document.title=name+' | Tecnología y formación';
  ['company-name','footer-company-name','admin-company-name'].forEach(id=>document.getElementById(id).textContent=name);
  document.getElementById('diploma-company-name').textContent=name.toUpperCase();
  ['brand-logo','diploma-logo','brand-preview'].forEach(id=>document.getElementById(id).src=logo);
  document.getElementById('company-name-input').value=name;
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
  applyBrand();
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
  document.getElementById('company-logo-input').addEventListener('change',async e=>{
    const file=e.target.files[0]; if(!file)return;
    if(!file.type.startsWith('image/')){setBrandFeedback('Seleccione un archivo de imagen válido.',false);e.target.value='';return;}
    if(file.size>512*1024){setBrandFeedback('El logo supera el límite de 512 KB.',false);e.target.value='';return;}
    try { document.getElementById('brand-preview').src=await readLogoFile(file); setBrandFeedback('Vista previa lista. Pulse Guardar identidad para aplicar el logo.',true); }
    catch(error) { setBrandFeedback(error.message,false); }
  });
  document.getElementById('save-brand').addEventListener('click',async()=>{
    const name=document.getElementById('company-name-input').value.trim();
    const file=document.getElementById('company-logo-input').files[0];
    if(!name){setBrandFeedback('Ingrese el nombre de la empresa.',false);return;}
    if(file&&file.size>512*1024){setBrandFeedback('El logo supera el límite de 512 KB.',false);return;}
    try {
      const logo=file?await readLogoFile(file):null;
      localStorage.setItem(KEYS.companyName,name);
      if(logo)localStorage.setItem(KEYS.companyLogo,logo);
      applyBrand();
      document.getElementById('company-logo-input').value='';
      setBrandFeedback(logo?'Nombre y logo guardados en este navegador.':'Nombre de la empresa guardado en este navegador.',true);
    } catch (_) { setBrandFeedback('No se pudo guardar la identidad. Pruebe con una imagen más pequeña o libere espacio del navegador.',false); }
  });
  document.getElementById('reset-brand').addEventListener('click',()=>{
    localStorage.removeItem(KEYS.companyName);localStorage.removeItem(KEYS.companyLogo);
    document.getElementById('company-logo-input').value='';applyBrand();
    setBrandFeedback('Se restauraron el nombre y el logo iniciales.',true);
  });
  document.getElementById('print-certificate').addEventListener('click',()=>window.print());
  const cert=new URLSearchParams(window.location.search).get('cert'); if(cert){document.getElementById('verify-input').value=cert;handleVerify(cert);} else if(getScriptUrl()) api('getAll').then(r=>{if(r.ok&&Array.isArray(r.certificados)&&r.certificados.length){certificates=r.certificados.map(normalizeCert);saveCerts();}});
});

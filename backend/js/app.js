const API_ENDPOINT = "api.php"; // Ruta relativa si está en la misma carpeta que el HTML

// Consultar todos los certificados
async function apiGetAllCertificados() {
  const res = await fetch(`${API_ENDPOINT}?action=getAll&t=${Date.now()}`);
  return await res.json();
}

// Verificar certificado por Código o DNI (también usado cuando el QR abre ?cert=CODIGO)
async function apiVerificarCertificado(codigoODni) {
  const payload = encodeURIComponent(JSON.stringify({ query: codigoODni.trim().toUpperCase() }));
  const res = await fetch(`${API_ENDPOINT}?action=verify&payload=${payload}&t=${Date.now()}`);
  return await res.json();
}

// Guardar o actualizar certificado desde el Panel Admin
async function apiGuardarCertificado(certData) {
  const res = await fetch(API_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "saveCert", ...certData })
  });
  return await res.json();
}

// Eliminar certificado
async function apiEliminarCertificado(codigo) {
  const res = await fetch(API_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "deleteCert", codigo })
  });
  return await res.json();
}
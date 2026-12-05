var SPREADSHEET_ID = '1zClwrOQXAckQtS2ADF8Gko5w3gJUQfawENbc5vHLgK4';
var DRIVE_FOLDER_ID = '1Q-xdAVxOdpwdDbPfMKKz0cLsO9u3Rqxj';
var SHEET_NAME = 'certificados';
var HEADERS = ['codigo', 'dni', 'estudiante', 'programa', 'tipo', 'horas', 'fecha', 'promedio', 'estado', 'driveFileId', 'driveUrl'];
var AUDIT_SHEET_NAME = 'Auditoria';
var AUDIT_HEADERS = ['eventoId', 'usuarioId', 'accion', 'entidad', 'entidadId', 'fecha', 'resultado'];
var ADMIN_SESSION_TTL_SECONDS = 21600;
var DEFAULT_FRONTEND_ORIGINS = ['https://alexanderhmdev-ui.github.io'];

function doGet(e) {
  return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'POST_REQUIRED' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var parameters = e && e.parameter ? e.parameter : {};
  var requestId = String(parameters.requestId || '');
  var origin = String(parameters.frontendOrigin || '');
  var rawBody = e && e.postData && e.postData.contents ? String(e.postData.contents) : '';
  var payloadText = String(parameters.payload || rawBody);
  if (payloadText.length > 100000) {
    return postMessageResponse({ ok: false, error: 'REQUEST_TOO_LARGE' }, requestId, origin);
  }
  var body = {};
  if (parameters.payload) {
    try { body = JSON.parse(parameters.payload); } catch (error) { body = {}; }
  } else if (rawBody) {
    try { body = JSON.parse(rawBody); } catch (error) { body = {}; }
  }
  var action = String(parameters.action || body.action || '');
  if (!requestId) requestId = String(body.requestId || '');
  if (!origin) origin = String(body.frontendOrigin || '');
  var result = processRequest(action, body);
  return postMessageResponse(result, requestId, origin);
}

function processRequest(action, payload) {
  payload = payload || {};
  if (action === 'verify') return verifyPublicCertificate(payload.query);
  if (action === 'adminAuth') return createAdminSession(payload.password);
  var allowedActions = ['getAll', 'saveCert', 'deleteCert', 'importBatch', 'generatePdf'];
  if (allowedActions.indexOf(action) === -1) return { ok: false, error: 'UNKNOWN_ACTION' };

  var identity = verifyAdminSession(payload.adminSessionToken);
  if (!identity.ok) {
    return { ok: false, error: identity.error };
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { ok: false, error: 'LOCK_TIMEOUT' };
  var result;
  var entityId = String(payload.codigo || '');
  try {
    var sheet = ensureCertSheet();
    if (action === 'getAll') {
      result = { ok: true, certificados: getSheetRows(sheet) };
    } else if (action === 'saveCert') {
      var record = normalizeRecord(payload);
      if (!record.dni || !record.estudiante || !record.programa) throw new Error('MISSING_STUDENT');
      var existing = record.codigo ? findCertificateByCode(sheet, record.codigo) : null;
      if (!existing) {
        var existingCode = findCodeByDni(sheet, record.dni);
        existing = existingCode ? findCertificateByCode(sheet, existingCode) : null;
      }
      record.codigo = existing ? String(existing.codigo) : generateCode(sheet);
      var saved = upsertRecord(sheet, record);
      SpreadsheetApp.flush();
      entityId = record.codigo;
      result = { ok: true, insertados: saved.insertados, actualizados: saved.actualizados };
    } else if (action === 'importBatch') {
      var input = Array.isArray(payload.registros) ? payload.registros : [];
      if (!input.length) throw new Error('EMPTY_IMPORT');
      if (input.length > 250) throw new Error('IMPORT_TOO_LARGE');
      var inserted = 0;
      var updated = 0;
      for (var n = 0; n < input.length; n++) {
        var imported = normalizeRecord(input[n]);
        if (!imported.dni || !imported.estudiante) continue;
        if (!imported.fecha) imported.fecha = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
        imported.codigo = findCodeByDni(sheet, imported.dni) || generateCode(sheet);
        var counts = upsertRecord(sheet, imported);
        inserted += counts.insertados;
        updated += counts.actualizados;
      }
      SpreadsheetApp.flush();
      entityId = 'batch:' + input.length;
      result = { ok: true, insertados: inserted, actualizados: updated, omitidos: input.length - inserted - updated };
    } else if (action === 'deleteCert') {
      var code = String(payload.codigo || '').trim().toUpperCase();
      if (!code) throw new Error('MISSING_CODE');
      var values = sheet.getDataRange().getValues();
      var codeIndex = headerIndex(sheet, 'codigo');
      for (var row = values.length - 1; row >= 1; row--) {
        if (String(values[row][codeIndex] || '').trim().toUpperCase() === code) sheet.deleteRow(row + 1);
      }
      SpreadsheetApp.flush();
      entityId = code;
      result = { ok: true };
    } else if (action === 'generatePdf') {
      var certificate = findCertificateByCode(sheet, entityId);
      if (!certificate) throw new Error('NOT_FOUND');
      if (statusForAverage(parseAverage(certificate.promedio)) !== 'APROBADO') throw new Error('NOT_APPROVED');
      if (!certificate.driveFileId || !certificate.driveUrl) {
        var fileInfo = createCertificatePdf(certificate);
        updateCertificateFileLinks(sheet, certificate.codigo, fileInfo);
        SpreadsheetApp.flush();
        certificate.driveFileId = fileInfo.id;
        certificate.driveUrl = fileInfo.url;
      }
      result = { ok: true, driveUrl: certificate.driveUrl };
    }
  } catch (error) {
    var code = String(error && error.message ? error.message : error);
    result = { ok: false, error: /^(MISSING_STUDENT|EMPTY_IMPORT|IMPORT_TOO_LARGE|MISSING_CODE|INVALID_CODE|INVALID_DNI|INVALID_AVERAGE|FIELD_TOO_LONG|INVALID_DATE|NOT_FOUND|NOT_APPROVED)$/.test(code) ? code : 'SERVER_ERROR' };
    Logger.log('API operation failed: ' + action);
  } finally {
    lock.releaseLock();
  }
  recordAudit(identity.email, action, entityId, result && result.ok ? 'OK' : 'ERROR');
  return result || { ok: false, error: 'SERVER_ERROR' };
}

function configureAdminPassword() {
  var html = HtmlService.createHtmlOutput(
    '<!doctype html><meta charset="utf-8"><style>body{font:14px Arial,sans-serif;padding:16px;color:#0B224B}label{display:block;margin:12px 0 5px;font-weight:bold}input{box-sizing:border-box;width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:8px}button{margin-top:16px;padding:10px 14px;border:0;border-radius:8px;background:#3FA622;color:white;font-weight:bold;cursor:pointer}#status{margin-top:12px;color:#475569}</style>' +
    '<h2>Configurar acceso administrativo</h2><p>Elige una contraseña única de al menos 14 caracteres. Se guardará como hash en las propiedades del script.</p>' +
    '<form id="setup"><label for="password">Nueva contraseña</label><input id="password" type="password" minlength="14" autocomplete="new-password" required>' +
    '<label for="confirm">Confirmar contraseña</label><input id="confirm" type="password" minlength="14" autocomplete="new-password" required>' +
    '<button type="submit">Guardar contraseña</button><div id="status" role="status"></div></form>' +
    '<script>document.getElementById("setup").addEventListener("submit",function(e){e.preventDefault();var p=document.getElementById("password").value;var c=document.getElementById("confirm").value;var s=document.getElementById("status");if(p!==c){s.textContent="Las contraseñas no coinciden.";return;}s.textContent="Guardando…";google.script.run.withSuccessHandler(function(m){s.textContent=m;document.getElementById("setup").reset();}).withFailureHandler(function(){s.textContent="No se pudo guardar. Inténtalo de nuevo.";}).saveAdminPassword(p);});</script>'
  ).setWidth(420).setHeight(380);
  SpreadsheetApp.getUi().showModalDialog(html, 'Configurar contraseña');
}

function saveAdminPassword(password) {
  var value = String(password || '');
  if (value.length < 14 || value.length > 256) throw new Error('La contraseña debe tener entre 14 y 256 caracteres.');
  var salt = Utilities.getUuid() + Utilities.getUuid();
  var properties = PropertiesService.getScriptProperties();
  properties.setProperty('COLIBRI_ADMIN_PASSWORD_SALT', salt);
  properties.setProperty('COLIBRI_ADMIN_PASSWORD_HASH', hashAdminPassword(value, salt));
  properties.deleteProperty('COLIBRI_GOOGLE_CLIENT_ID');
  properties.deleteProperty('COLIBRI_ADMIN_EMAILS');
  return 'Contraseña guardada. Puedes cerrar esta ventana.';
}

function hashAdminPassword(password, salt) {
  var digest = String(salt) + ':' + String(password);
  for (var i = 0; i < 10000; i++) {
    digest = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, digest, Utilities.Charset.UTF_8));
  }
  return digest;
}

function createAdminSession(password) {
  var properties = PropertiesService.getScriptProperties();
  var salt = String(properties.getProperty('COLIBRI_ADMIN_PASSWORD_SALT') || '');
  var expected = String(properties.getProperty('COLIBRI_ADMIN_PASSWORD_HASH') || '');
  if (!salt || !expected) return { ok: false, error: 'ADMIN_PASSWORD_NOT_CONFIGURED' };
  var value = String(password || '');
  if (!value || value.length > 256 || hashAdminPassword(value, salt) !== expected) return { ok: false, error: 'INVALID_PASSWORD' };

  var token = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid();
  var tokenHash = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token, Utilities.Charset.UTF_8)).replace(/=+$/, '');
  CacheService.getScriptCache().put('admin_session_' + tokenHash, 'admin', ADMIN_SESSION_TTL_SECONDS);
  recordAudit('admin', 'adminAuth', '', 'OK');
  return { ok: true, sessionToken: token, expiresIn: ADMIN_SESSION_TTL_SECONDS };
}

function verifyAdminSession(token) {
  var value = String(token || '');
  if (!value || value.length > 512) return { ok: false, error: 'AUTH_REQUIRED' };
  var tokenHash = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8)).replace(/=+$/, '');
  if (CacheService.getScriptCache().get('admin_session_' + tokenHash) !== 'admin') return { ok: false, error: 'AUTH_REQUIRED' };
  return { ok: true, email: 'admin' };
}

function verifyPublicCertificate(value) {
  var code = String(value || '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{4,63}$/.test(code)) return { ok: false, error: 'NOT_FOUND' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { ok: false, error: 'TEMPORARILY_UNAVAILABLE' };
  try {
    var sheet = ensureCertSheet();
    var certificate = findCertificateByCode(sheet, code);
    if (!certificate || statusForAverage(parseAverage(certificate.promedio)) !== 'APROBADO') return { ok: false, error: 'NOT_FOUND' };
    return {
      ok: true,
      certificado: {
        codigo: certificate.codigo,
        estudiante: maskStudentName(certificate.estudiante),
        programa: certificate.programa,
        fecha: certificate.fecha,
        estado: 'VÁLIDO'
      }
    };
  } catch (error) {
    Logger.log('Public certificate lookup failed.');
    return { ok: false, error: 'TEMPORARILY_UNAVAILABLE' };
  } finally {
    lock.releaseLock();
  }
}

function maskStudentName(value) {
  var parts = String(value || '').trim().split(/\s+/).filter(String);
  if (!parts.length) return '';
  if (parts.length === 1) return parts[0].charAt(0) + '•••';
  return parts[0] + ' ' + parts.slice(1).map(function (part) { return part.charAt(0).toUpperCase() + '.'; }).join(' ');
}

function findCertificateByCode(sheet, code) {
  if (!code || sheet.getLastRow() < 2) return null;
  var rows = getSheetRows(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].codigo || '').trim().toUpperCase() === String(code).trim().toUpperCase()) return rows[i];
  }
  return null;
}

function recordAudit(email, action, entityId, outcome) {
  var lock = LockService.getScriptLock();
  var acquired = false;
  try {
    acquired = lock.tryLock(5000);
    if (!acquired) return;
    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    var sheet = ss.getSheetByName(AUDIT_SHEET_NAME) || ss.insertSheet(AUDIT_SHEET_NAME);
    ensureHeaders(sheet, AUDIT_HEADERS);
    var safeEntityId = String(entityId || '').slice(0, 100);
    sheet.appendRow([
      Utilities.getUuid(),
      String(email || '').slice(0, 254),
      String(action || '').slice(0, 50),
      action === 'importBatch' ? 'importacion' : action === 'generatePdf' || action.indexOf('Cert') !== -1 ? 'certificado' : 'autenticacion',
      safeCell(safeEntityId),
      new Date(),
      String(outcome || '').slice(0, 40)
    ]);
  } catch (error) {
    Logger.log('Audit write failed.');
  } finally {
    if (acquired) lock.releaseLock();
  }
}

function postMessageResponse(result, requestId, requestedOrigin) {
  var properties = PropertiesService.getScriptProperties();
  var configuredOrigins = String(properties.getProperty('COLIBRI_FRONTEND_ORIGINS') || '').split(',').filter(String);
  var allowedOrigins = DEFAULT_FRONTEND_ORIGINS.concat(configuredOrigins).map(function (origin) { return origin.trim().replace(/\/+$/, '').toLowerCase(); }).filter(String);
  var origin = String(requestedOrigin || '').trim().replace(/\/+$/, '').toLowerCase();
  var validOrigin = /^https:\/\/[a-z0-9.-]+(?::\d+)?$/.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  if (!validOrigin || allowedOrigins.indexOf(origin) === -1) {
    return HtmlService.createHtmlOutput('Origen de aplicación no autorizado.');
  }
  var message = JSON.stringify({ source: 'colibri-apps-script', requestId: String(requestId || ''), result: result || { ok: false, error: 'SERVER_ERROR' } }).replace(/</g, '\\u003c');
  var html = '<!doctype html><meta charset="utf-8"><script>window.top.postMessage(' + message + ',' + JSON.stringify(origin) + ');</script>';
  return HtmlService.createHtmlOutput(html).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function openCertificatesSheet() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  return sheet;
}

function ensureCertSheet() {
  var sheet = openCertificatesSheet();
  ensureHeaders(sheet, HEADERS);
  return sheet;
}

function ensureHeaders(sheet, required) {
  var width = Math.max(sheet.getLastColumn(), required.length);
  if (width > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), width - sheet.getMaxColumns());
  if (sheet.getLastRow() === 0) sheet.getRange(1, 1, 1, required.length).setValues([required]);
  var values = sheet.getRange(1, 1, 1, width).getDisplayValues()[0];
  var known = {};
  values.forEach(function (value, index) {
    var key = String(value || '').trim();
    if (key) {
      var standard = HEADERS.filter(function (header) { return header.toLowerCase() === key.toLowerCase(); })[0];
      if (standard) { values[index] = standard; key = standard; }
      known[key.toLowerCase()] = index;
    }
  });
  required.forEach(function (header) {
    if (known[header.toLowerCase()] === undefined) {
      values.push(header);
      known[header.toLowerCase()] = values.length - 1;
    }
  });
  while (values.length && !values[values.length - 1]) values.pop();
  if (values.length > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), values.length - sheet.getMaxColumns());
  sheet.getRange(1, 1, 1, values.length).setValues([values]);
  return values;
}

function getHeaders(sheet) {
  var width = sheet.getLastColumn();
  if (!width) return [];
  return sheet.getRange(1, 1, 1, width).getDisplayValues()[0].map(function (header) { return String(header || '').trim(); });
}

function headerIndex(sheet, key) {
  var headers = getHeaders(sheet);
  for (var i = 0; i < headers.length; i++) {
    if (headers[i].toLowerCase() === String(key).toLowerCase()) return i;
  }
  throw new Error('Falta la columna ' + key);
}

function getSheetRows(sheet) {
  if (sheet.getLastRow() < 2) return [];
  var headers = getHeaders(sheet);
  var values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
  var list = [];
  values.forEach(function (row) {
    if (row.join('').trim() === '') return;
    var object = {};
    for (var j = 0; j < headers.length; j++) {
      if (!headers[j]) continue;
      var standard = HEADERS.filter(function (header) { return header.toLowerCase() === headers[j].toLowerCase(); })[0];
      object[standard || headers[j]] = row[j];
    }
    list.push(object);
  });
  return list;
}

function normalizeRecord(source) {
  source = source || {};
  var average = parseAverage(source.promedio);
  var code = cleanField(source.codigo, 64).toUpperCase();
  var dni = cleanField(source.dni, 32).toUpperCase();
  var student = cleanField(source.estudiante, 120);
  var program = cleanField(source.programa || 'Programa de formación', 160);
  if (code && !/^[A-Z0-9][A-Z0-9-]{4,63}$/.test(code)) throw new Error('INVALID_CODE');
  if (dni && !/^[A-Z0-9-]{3,32}$/.test(dni)) throw new Error('INVALID_DNI');
  if (average !== null && (average < 0 || average > 100)) throw new Error('INVALID_AVERAGE');
  var record = {
    codigo: code,
    dni: dni,
    estudiante: student,
    programa: program,
    tipo: cleanField(source.tipo || 'Institucional', 50),
    horas: cleanField(source.horas || '', 50),
    fecha: cleanField(source.fecha || '', 30),
    promedio: average === null ? '' : String(Math.round(average * 100) / 100),
    estado: statusForAverage(average),
    driveFileId: String(source.driveFileId || '').trim(),
    driveUrl: String(source.driveUrl || '').trim()
  };
  return record;
}

function cleanField(value, maxLength) {
  var cleaned = String(value === undefined || value === null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim();
  if (cleaned.length > maxLength) throw new Error('FIELD_TOO_LONG');
  return cleaned;
}

function parseAverage(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  var match = String(value).trim().replace(/\s/g, '').match(/-?\d+(?:[.,]\d+)?/);
  if (!match) return null;
  var average = Number(match[0].replace(',', '.'));
  return isFinite(average) ? average : null;
}

function statusForAverage(average) {
  if (average === null || average === undefined || average === '') return 'PENDIENTE';
  return Number(average) >= 10.5 ? 'APROBADO' : 'DESAPROBADO';
}

function findCodeByDni(sheet, dni) {
  var rows = getSheetRows(sheet);
  for (var i = 0; i < rows.length; i++) if (String(rows[i].dni || '').trim().toUpperCase() === dni) return String(rows[i].codigo || '').trim().toUpperCase();
  return '';
}

function generateCode(sheet) {
  var year = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy');
  var prefix = 'COL-' + year + '-';
  var codes = {};
  getSheetRows(sheet).forEach(function (row) {
    codes[String(row.codigo || '').trim().toUpperCase()] = true;
  });
  for (var attempt = 0; attempt < 10; attempt++) {
    var code = prefix + Utilities.getUuid().replace(/-/g, '').substring(0, 16).toUpperCase();
    if (!codes[code]) return code;
  }
  throw new Error('CODE_GENERATION_FAILED');
}

function removeLegacyAdminPassword() {
  PropertiesService.getScriptProperties().deleteProperty('COLIBRI_ADMIN_PASSWORD');
  return 'La propiedad de contraseña administrativa antigua fue eliminada.';
}

function upsertRecord(sheet, record) {
  var headers = ensureHeaders(sheet, HEADERS);
  var codeColumn = headers.indexOf('codigo');
  var dniColumn = headers.indexOf('dni');
  var data = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues() : [];
  var foundRow = -1;
  for (var i = 0; i < data.length; i++) {
    if ((record.dni && String(data[i][dniColumn] || '').trim().toUpperCase() === record.dni) || (record.codigo && String(data[i][codeColumn] || '').trim().toUpperCase() === record.codigo)) {
      foundRow = i + 2;
      break;
    }
  }

  var previous = foundRow > 0 ? data[foundRow - 2] : new Array(headers.length).fill('');
  var updated = foundRow > 0;
  var rowValues = previous.slice();
  while (rowValues.length < headers.length) rowValues.push('');
  var oldCert = {
    dni: String(previous[headers.indexOf('dni')] || ''),
    estudiante: String(previous[headers.indexOf('estudiante')] || ''),
    programa: String(previous[headers.indexOf('programa')] || ''),
    tipo: String(previous[headers.indexOf('tipo')] || ''),
    horas: String(previous[headers.indexOf('horas')] || ''),
    fecha: String(previous[headers.indexOf('fecha')] || ''),
    promedio: String(previous[headers.indexOf('promedio')] || '')
  };
  record.codigo = record.codigo || String(previous[codeColumn] || '').trim().toUpperCase() || generateCode(sheet);
  var changed = !updated || oldCert.dni !== record.dni || oldCert.estudiante !== record.estudiante ||
    oldCert.programa !== record.programa || oldCert.tipo !== record.tipo ||
    oldCert.horas !== record.horas || oldCert.fecha !== record.fecha || oldCert.promedio !== record.promedio;
  if (changed) {
    rowValues[headers.indexOf('driveFileId')] = '';
    rowValues[headers.indexOf('driveUrl')] = '';
  }
  var standard = ['codigo','dni','estudiante','programa','tipo','horas','fecha','promedio','estado','driveFileId','driveUrl'];
  standard.forEach(function (key) {
    if (key === 'driveFileId' || key === 'driveUrl') {
      if (!updated || changed) rowValues[headers.indexOf(key)] = '';
      return;
    }
    rowValues[headers.indexOf(key)] = safeCell(record[key]);
  });
  if (updated) sheet.getRange(foundRow, 1, 1, headers.length).setValues([rowValues]);
  else sheet.appendRow(rowValues);
  return updated ? { insertados: 0, actualizados: 1 } : { insertados: 1, actualizados: 0 };
}

function safeCell(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number') return value;
  var text = String(value);
  return /^[=+@]/.test(text.trim()) ? "'" + text : text;
}

function updateCertificateFileLinks(sheet, code, fileInfo) {
  var codeColumn = headerIndex(sheet, 'codigo');
  var fileIdColumn = headerIndex(sheet, 'driveFileId') + 1;
  var urlColumn = headerIndex(sheet, 'driveUrl') + 1;
  var values = sheet.getRange(2, 1, Math.max(sheet.getLastRow() - 1, 0), sheet.getLastColumn()).getValues();
  for (var i = 0; i < values.length; i++) {
    if (String(values[i][codeColumn] || '').trim().toUpperCase() === String(code).trim().toUpperCase()) {
      sheet.getRange(i + 2, fileIdColumn).setValue(fileInfo.id);
      sheet.getRange(i + 2, urlColumn).setValue(fileInfo.url);
      return;
    }
  }
}

function createCertificatePdf(certificate) {
  var folder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
  var safeName = String(certificate.estudiante || 'Estudiante').replace(/[\\/:*?"<>|]/g, '-');
  var fileName = 'Certificado ' + safeName + ' ' + certificate.codigo + '.pdf';
  var document = DocumentApp.create('Certificado ' + certificate.codigo);
  var body = document.getBody();
  body.setMarginTop(54).setMarginBottom(54).setMarginLeft(58).setMarginRight(58);

  var brand = body.appendParagraph('COLIBRÍ DEV.');
  brand.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  brand.editAsText().setForegroundColor('#0B224B').setBold(true).setFontSize(15);
  var title = body.appendParagraph('CERTIFICADO DE FORMACIÓN');
  title.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  title.editAsText().setForegroundColor('#3FA622').setBold(true).setFontSize(22);
  title.setSpacingBefore(30).setSpacingAfter(24);
  var intro = body.appendParagraph('Se certifica que');
  intro.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  intro.editAsText().setFontSize(12);
  var student = body.appendParagraph(String(certificate.estudiante || '').toUpperCase());
  student.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  student.editAsText().setForegroundColor('#0B224B').setBold(true).setFontSize(20);
  student.setSpacingBefore(8).setSpacingAfter(14);
  var program = body.appendParagraph('ha completado satisfactoriamente el programa de formación:');
  program.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  program.editAsText().setFontSize(12);
  var course = body.appendParagraph(String(certificate.programa || 'Programa de formación'));
  course.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  course.editAsText().setForegroundColor('#0B224B').setBold(true).setFontSize(16);
  course.setSpacingBefore(8).setSpacingAfter(22);
  var details = [
    'Tipo: ' + String(certificate.tipo || 'Institucional'),
    certificate.horas ? 'Intensidad: ' + String(certificate.horas) : '',
    certificate.promedio ? 'Promedio: ' + String(certificate.promedio) : '',
    'Fecha: ' + formatCertificateDate(certificate.fecha),
    'Código de verificación: ' + String(certificate.codigo)
  ].filter(function (value) { return value; });
  details.forEach(function (line) {
    var paragraph = body.appendParagraph(line);
    paragraph.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    paragraph.editAsText().setFontSize(11).setForegroundColor('#334155');
    paragraph.setSpacingAfter(6);
  });
  var footer = body.appendParagraph('Verifique la validez del certificado en el portal de Colibrí Dev.');
  footer.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  footer.editAsText().setFontSize(9).setForegroundColor('#64748B');
  footer.setSpacingBefore(30);
  document.saveAndClose();

  var temporaryDoc = DriveApp.getFileById(document.getId());
  var pdf = folder.createFile(temporaryDoc.getAs(MimeType.PDF).setName(fileName));
  temporaryDoc.setTrashed(true);
  return { id: pdf.getId(), url: pdf.getUrl() };
}

function formatCertificateDate(value) {
  if (!value) return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM/yyyy');
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value)) return Utilities.formatDate(value, Session.getScriptTimeZone(), 'dd/MM/yyyy');
  var text = String(value).trim();
  var isoDate = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDate) return isoDate[3] + '/' + isoDate[2] + '/' + isoDate[1];
  var localDate = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (localDate) return ('0' + localDate[1]).slice(-2) + '/' + ('0' + localDate[2]).slice(-2) + '/' + localDate[3];
  var date = new Date(text);
  return isNaN(date) ? text : Utilities.formatDate(date, Session.getScriptTimeZone(), 'dd/MM/yyyy');
}

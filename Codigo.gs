var SPREADSHEET_ID = '1zClwrOQXAckQtS2ADF8Gko5w3gJUQfawENbc5vHLgK4';
var DRIVE_FOLDER_ID = '1Q-xdAVxOdpwdDbPfMKKz0cLsO9u3Rqxj';
var SHEET_NAME = 'certificados';
var HEADERS = ['codigo', 'dni', 'estudiante', 'programa', 'tipo', 'horas', 'fecha', 'promedio', 'estado', 'driveFileId', 'driveUrl'];

function doGet(e) {
  var callback = e && e.parameter ? String(e.parameter.callback || '') : '';
  var action = e && e.parameter ? String(e.parameter.action || 'getAll') : 'getAll';
  var payload = {};
  if (e && e.parameter && e.parameter.payload) {
    try { payload = JSON.parse(e.parameter.payload); } catch (error) { payload = {}; }
  }
  return processRequest(action, payload, callback);
}

function doPost(e) {
  var body = {};
  try {
    body = e && e.postData && e.postData.contents ? JSON.parse(e.postData.contents) : {};
  } catch (error) {
    body = {};
  }
  var action = String(body.action || 'getAll');
  return processRequest(action, body, '');
}

function processRequest(action, payload, callback) {
  var adminActions = ['getAll', 'saveCert', 'deleteCert', 'importBatch'];
  var writeActions = ['saveCert', 'deleteCert', 'importBatch', 'verify', 'changeAdminPassword'];
  if (callback && !/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(callback)) callback = '';
  if (action === 'adminAuth') {
    return jsonResponse(isAdminPassword(payload.adminPassword) ? { ok: true } : { ok: false, error: adminPasswordConfigured() ? 'INVALID_PASSWORD' : 'ADMIN_NOT_INITIALIZED' }, callback);
  }
  if (adminActions.indexOf(action) !== -1 && !isAdminPassword(payload.adminPassword)) {
    return jsonResponse({ ok: false, error: adminPasswordConfigured() ? 'ADMIN_REQUIRED' : 'ADMIN_NOT_INITIALIZED' }, callback);
  }
  var lock = LockService.getScriptLock();
  if (writeActions.indexOf(action) !== -1 && !lock.tryLock(30000)) {
    return jsonResponse({ ok: false, error: 'LOCK_TIMEOUT' }, callback);
  }

  try {
    var sheet = ensureCertSheet();

    if (action === 'getAll') {
      return jsonResponse({ ok: true, certificados: getSheetRows(sheet) }, callback);
    }

    if (action === 'changeAdminPassword') {
      if (!isAdminPassword(payload.currentPassword)) return jsonResponse({ ok: false, error: 'INVALID_PASSWORD' }, callback);
      var newPassword = String(payload.newPassword || '');
      if (newPassword.length < 8) return jsonResponse({ ok: false, error: 'PASSWORD_TOO_SHORT' }, callback);
      PropertiesService.getScriptProperties().setProperty('COLIBRI_ADMIN_PASSWORD', newPassword);
      return jsonResponse({ ok: true }, callback);
    }

    if (action === 'verify') {
      var query = String(payload.query || '').trim().toUpperCase();
      var records = getSheetRows(sheet);
      var found = null;
      for (var i = 0; i < records.length; i++) {
        if (String(records[i].codigo || '').trim().toUpperCase() === query || String(records[i].dni || '').trim().toUpperCase() === query) {
          found = records[i];
          break;
        }
      }
      if (!found) return jsonResponse({ ok: false, error: 'NOT_FOUND' }, callback);
      var average = parseAverage(found.promedio);
      if (average === null) return jsonResponse({ ok: false, error: 'AVERAGE_REQUIRED' }, callback);
      if (average < 10.5) return jsonResponse({ ok: false, error: 'NOT_APPROVED' }, callback);

      var result = { ok: true, certificado: found };
      if (!found.driveFileId || !found.driveUrl) {
        try {
          var fileInfo = createCertificatePdf(found);
          updateCertificateFileLinks(sheet, found.codigo, fileInfo);
          found.driveFileId = fileInfo.id;
          found.driveUrl = fileInfo.url;
          result.certificado = found;
        } catch (pdfError) {
          result.generacionError = String(pdfError && pdfError.message ? pdfError.message : pdfError);
        }
      }
      return jsonResponse(result, callback);
    }

    if (action === 'saveCert') {
      var record = normalizeRecord(payload);
      if (!record.dni || !record.estudiante) return jsonResponse({ ok: false, error: 'MISSING_STUDENT' }, callback);
      if (!record.codigo) record.codigo = generateCode(sheet);
      var saved = upsertRecord(sheet, record);
      SpreadsheetApp.flush();
      return jsonResponse({ ok: true, insertados: saved.insertados, actualizados: saved.actualizados, certificados: getSheetRows(sheet) }, callback);
    }

    if (action === 'importBatch') {
      var input = Array.isArray(payload.registros) ? payload.registros : [];
      if (!input.length) return jsonResponse({ ok: false, error: 'EMPTY_IMPORT' }, callback);
      var inserted = 0;
      var updated = 0;
      for (var n = 0; n < input.length; n++) {
        var imported = normalizeRecord(input[n]);
        if (!imported.dni || !imported.estudiante) continue;
        if (!imported.fecha) imported.fecha = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
        if (!imported.codigo) imported.codigo = findCodeByDni(sheet, imported.dni) || generateCode(sheet);
        var counts = upsertRecord(sheet, imported);
        inserted += counts.insertados;
        updated += counts.actualizados;
      }
      SpreadsheetApp.flush();
      return jsonResponse({ ok: true, insertados: inserted, actualizados: updated, omitidos: input.length - inserted - updated, certificados: getSheetRows(sheet) }, callback);
    }

    if (action === 'deleteCert') {
      var code = String(payload.codigo || '').trim().toUpperCase();
      var values = sheet.getDataRange().getValues();
      var codeIndex = headerIndex(sheet, 'codigo');
      for (var row = values.length - 1; row >= 1; row--) {
        if (String(values[row][codeIndex] || '').trim().toUpperCase() === code) sheet.deleteRow(row + 1);
      }
      SpreadsheetApp.flush();
      return jsonResponse({ ok: true, certificados: getSheetRows(sheet) }, callback);
    }

    return jsonResponse({ ok: false, error: 'UNKNOWN_ACTION' }, callback);
  } catch (error) {
    return jsonResponse({ ok: false, error: String(error && error.message ? error.message : error) }, callback);
  } finally {
    if (writeActions.indexOf(action) !== -1) lock.releaseLock();
  }
}

function initializeAdminPassword() {
  var properties = PropertiesService.getScriptProperties();
  if (!properties.getProperty('COLIBRI_ADMIN_PASSWORD')) properties.setProperty('COLIBRI_ADMIN_PASSWORD', 'COLIBRI2026');
  return 'Clave inicial configurada. Cambie la clave desde el panel administrador.';
}

function adminPasswordConfigured() {
  return !!PropertiesService.getScriptProperties().getProperty('COLIBRI_ADMIN_PASSWORD');
}

function isAdminPassword(password) {
  var saved = PropertiesService.getScriptProperties().getProperty('COLIBRI_ADMIN_PASSWORD');
  return !!saved && String(password || '') === saved;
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
  if (average === null) average = parseAverage(calculateAverage(source.campos && typeof source.campos === 'object' ? source.campos : {}));
  var record = {
    codigo: String(source.codigo || '').trim().toUpperCase(),
    dni: String(source.dni || '').trim().toUpperCase(),
    estudiante: String(source.estudiante || '').trim(),
    programa: String(source.programa || 'Programa de formación').trim(),
    tipo: String(source.tipo || 'Institucional').trim(),
    horas: String(source.horas || '').trim(),
    fecha: String(source.fecha || '').trim(),
    promedio: average === null ? '' : String(Math.round(average * 100) / 100),
    estado: statusForAverage(average),
    driveFileId: String(source.driveFileId || '').trim(),
    driveUrl: String(source.driveUrl || '').trim(),
    campos: source.campos && typeof source.campos === 'object' ? source.campos : {}
  };
  return record;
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

function calculateAverage(fields) {
  var grades = [];
  Object.keys(fields || {}).forEach(function (name) {
    var key = String(name).toLowerCase();
    if (!/^(nota|calificacion|calif|grade|score|puntaje|evaluacion|parcial|examen|quiz|taller|actividad|trabajo)(\s|\d|$)/.test(key)) return;
    if (/promedio|total|maximo|ponderacion|porcentaje|peso/.test(key)) return;
    var value = parseFloat(String(fields[name]).trim().replace(',', '.'));
    if (isFinite(value)) grades.push(value);
  });
  if (!grades.length) return '';
  return String(Math.round((grades.reduce(function (sum, value) { return sum + value; }, 0) / grades.length) * 100) / 100);
}

function findCodeByDni(sheet, dni) {
  var rows = getSheetRows(sheet);
  for (var i = 0; i < rows.length; i++) if (String(rows[i].dni || '').trim().toUpperCase() === dni) return String(rows[i].codigo || '').trim().toUpperCase();
  return '';
}

function generateCode(sheet) {
  var year = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy');
  var prefix = 'COL-' + year + '-';
  var max = 0;
  getSheetRows(sheet).forEach(function (row) {
    var code = String(row.codigo || '').trim().toUpperCase();
    if (code.indexOf(prefix) === 0) {
      var sequence = parseInt(code.substring(prefix.length), 10);
      if (isFinite(sequence)) max = Math.max(max, sequence);
    }
  });
  return prefix + String(max + 1).padStart(4, '0');
}

function upsertRecord(sheet, record) {
  var extraHeaders = Object.keys(record.campos || {}).map(function (header) { return String(header || '').trim(); }).filter(function (header) { return header; });
  var headers = ensureHeaders(sheet, HEADERS.concat(extraHeaders));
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
    estudiante: String(previous[headers.indexOf('estudiante')] || ''),
    programa: String(previous[headers.indexOf('programa')] || ''),
    horas: String(previous[headers.indexOf('horas')] || ''),
    fecha: String(previous[headers.indexOf('fecha')] || ''),
    promedio: String(previous[headers.indexOf('promedio')] || '')
  };
  record.codigo = record.codigo || String(previous[codeColumn] || '').trim().toUpperCase() || generateCode(sheet);
  var changed = !updated || oldCert.estudiante !== record.estudiante || oldCert.programa !== record.programa || oldCert.horas !== record.horas || oldCert.fecha !== record.fecha || oldCert.promedio !== record.promedio;
  if (changed) {
    rowValues[headers.indexOf('driveFileId')] = '';
    rowValues[headers.indexOf('driveUrl')] = '';
  }
  var standard = ['codigo','dni','estudiante','programa','tipo','horas','fecha','promedio','estado','driveFileId','driveUrl'];
  standard.forEach(function (key) { rowValues[headers.indexOf(key)] = safeCell(record[key]); });
  Object.keys(record.campos || {}).forEach(function (key) {
    var index = headers.indexOf(String(key).trim());
    if (index >= 0 && standard.indexOf(String(key).trim()) === -1) rowValues[index] = safeCell(record.campos[key]);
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

function jsonResponse(data, callback) {
  var json = JSON.stringify(data);
  if (callback) return ContentService.createTextOutput(callback + '(' + json + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

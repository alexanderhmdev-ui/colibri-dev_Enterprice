var SHEET_NAME = 'certificados';
var HEADERS = ['codigo', 'dni', 'estudiante', 'programa', 'tipo', 'horas', 'fecha'];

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
  var writeActions = ['saveCert', 'deleteCert'];
  var lock = LockService.getScriptLock();
  if (writeActions.indexOf(action) !== -1) {
    if (!lock.tryLock(30000)) return jsonResponse({ ok: false, error: 'LOCK_TIMEOUT' }, callback);
  }

  try {
    var sheet = ensureCertSheet();

    if (action === 'getAll') {
      return jsonResponse({ ok: true, certificados: getSheetRows(sheet) }, callback);
    }

    if (action === 'verify') {
      var query = String(payload.query || '').trim().toUpperCase();
      var rows = getSheetRows(sheet);
      var found = null;
      for (var i = 0; i < rows.length; i++) {
        if (String(rows[i].codigo || '').trim().toUpperCase() === query || String(rows[i].dni || '').trim().toUpperCase() === query) {
          found = rows[i];
          break;
        }
      }
      return jsonResponse(found ? { ok: true, certificado: found } : { ok: false, error: 'NOT_FOUND' }, callback);
    }

    if (action === 'saveCert') {
      var codigo = String(payload.codigo || '').trim().toUpperCase();
      if (!codigo) return jsonResponse({ ok: false, error: 'MISSING_CODE' }, callback);
      var values = [codigo, String(payload.dni || '').trim().toUpperCase(), String(payload.estudiante || '').trim().toUpperCase(), String(payload.programa || '').trim(), String(payload.tipo || 'Institucional').trim(), String(payload.horas || '120 horas académicas').trim(), String(payload.fecha || '').trim()];
      var data = sheet.getDataRange().getValues();
      var updated = false;
      for (var r = 1; r < data.length; r++) {
        if (String(data[r][0]).trim().toUpperCase() === codigo) {
          sheet.getRange(r + 1, 1, 1, HEADERS.length).setValues([values]);
          updated = true;
          break;
        }
      }
      if (!updated) sheet.appendRow(values);
      SpreadsheetApp.flush();
      return jsonResponse({ ok: true, certificados: getSheetRows(sheet) }, callback);
    }

    if (action === 'deleteCert') {
      var code = String(payload.codigo || '').trim().toUpperCase();
      var rowsToDelete = sheet.getDataRange().getValues();
      for (var d = rowsToDelete.length - 1; d >= 1; d--) {
        if (String(rowsToDelete[d][0]).trim().toUpperCase() === code) sheet.deleteRow(d + 1);
      }
      SpreadsheetApp.flush();
      return jsonResponse({ ok: true, certificados: getSheetRows(sheet) }, callback);
    }

    return jsonResponse({ ok: false, error: 'UNKNOWN_ACTION' }, callback);
  } catch (error) {
    return jsonResponse({ ok: false, error: String(error) }, callback);
  } finally {
    if (writeActions.indexOf(action) !== -1) lock.releaseLock();
  }
}

function ensureCertSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(HEADERS);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
  }
  return sheet;
}

function getSheetRows(sheet) {
  if (sheet.getLastRow() < 2) return [];
  var values = sheet.getDataRange().getValues();
  var headers = values[0].map(function (header) { return String(header).trim().toLowerCase(); });
  var list = [];
  for (var i = 1; i < values.length; i++) {
    if (!values[i] || values[i].join('').trim() === '') continue;
    var object = {};
    for (var j = 0; j < headers.length; j++) object[headers[j]] = values[i][j];
    list.push(object);
  }
  return list;
}

function jsonResponse(data, callback) {
  var json = JSON.stringify(data);
  if (callback) {
    return ContentService.createTextOutput(String(callback) + '(' + json + ');').setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

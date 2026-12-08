/**
 * ============================================================================
 * TerminalAPI.gs — Endpoint Monitor Database & Log Aktivitas untuk CEKWEB CLI
 * ============================================================================
 * Cara pasang di Google Apps Script (GAS):
 * 1. Paste seluruh isi file ini ke dalam file `TerminalAPI.gs` di editor GAS.
 * 2. Pastikan di `Code.gs` / `Kode.gs` sudah ada baris pemanggil `handleTerminalApi(e)`
 *    (sudah terpasang otomatis di Distribusi/Code.gs).
 * 3. Klik Simpan (Ctrl+S) -> Deploy > Manage deployments > Ikon Pensil (Edit) >
 *    Version: "New version" > Deploy (pastikan Who has access: "Anyone").
 * ============================================================================
 */

// Secret Key WAJIB dikonfigurasi secara eksklusif di Script Properties (key: TERMINAL_SECRET_KEY).
// Tidak ada fallback password hardcoded demi keamanan Zero-Trust.

// Kosongkan ('') jika Apps Script terikat langsung pada Google Sheets atau sudah ada
// variabel SPREADSHEET_ID di Code.gs. Isi dengan ID Spreadsheet hanya jika dibutuhkan.
const TERMINAL_SPREADSHEET_ID = '';

// Batas aman maksimum baris per tabel agar ukuran JSON tetap ringan dan cepat
const TERMINAL_MAX_DB_ROWS = 5000;
const TERMINAL_MAX_LOG_ROWS = 2000;

/**
 * Handler utama untuk request: ?api=terminal&key=...
 * Dipanggil dari doGet(e) / doPost(e) ketika e.parameter.api === 'terminal'
 */
function handleTerminalApi(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var providedKey = params.key ? String(params.key) : '';

    var scriptProps = PropertiesService.getScriptProperties();
    var expectedKey = String(scriptProps.getProperty('TERMINAL_SECRET_KEY') || '').trim();

    if (!expectedKey) {
      return terminalApi_jsonResponse_({
        ok: false,
        error: 'TERMINAL_SECRET_KEY belum dikonfigurasi di Script Properties. Akses ditolak demi keamanan.'
      });
    }

    if (!providedKey || providedKey !== expectedKey) {
      return terminalApi_jsonResponse_({
        ok: false,
        error: 'Secret Key tidak valid atau tidak sesuai. Samakan dengan: cekweb --key <KUNCI_ANDA>'
      });
    }

    var ss = terminalApi_getSpreadsheet_();
    var sheets = ss.getSheets();
    var sheetFilter = params.sheet ? String(params.sheet).trim().toLowerCase() : '';

    var databases = [];
    var logs = [];

    for (var i = 0; i < sheets.length; i++) {
      var sheet = sheets[i];
      var sheetName = sheet.getName();

      if (sheetFilter && sheetName.toLowerCase().indexOf(sheetFilter) === -1) {
        continue;
      }

      var isLog = terminalApi_isLogSheet_(sheetName);
      var parsed = terminalApi_readSheet_(sheet, isLog);

      if (isLog) {
        logs.push(parsed);
      } else {
        databases.push(parsed);
      }
    }

    var tz = Session.getScriptTimeZone() || ss.getSpreadsheetTimeZone() || 'Asia/Jakarta';
    var fetchedAt = Utilities.formatDate(new Date(), tz, 'dd/MM/yyyy HH:mm:ss');

    return terminalApi_jsonResponse_({
      ok: true,
      appName: ss.getName() || 'Google Apps Script Web App',
      spreadsheetId: ss.getId(),
      fetchedAt: fetchedAt,
      databases: databases,
      logs: logs
    });
  } catch (err) {
    return terminalApi_jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

/**
 * Mencari objek Spreadsheet secara otomatis (Container-bound maupun Standalone).
 */
function terminalApi_getSpreadsheet_() {
  // 1. Prioritas ID eksplisit di file ini
  if (typeof TERMINAL_SPREADSHEET_ID === 'string' && TERMINAL_SPREADSHEET_ID.trim() !== '') {
    return SpreadsheetApp.openById(TERMINAL_SPREADSHEET_ID.trim());
  }

  // 2. Jika script terikat langsung ke Google Spreadsheet
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    return active;
  }

  // 3. Cek variabel global ID Spreadsheet yang umum dipakai di Code.gs
  var candidates = [
    typeof SPREADSHEET_ID !== 'undefined' ? SPREADSHEET_ID : null,
    typeof SS_ID !== 'undefined' ? SS_ID : null,
    typeof DB_SPREADSHEET_ID !== 'undefined' ? DB_SPREADSHEET_ID : null,
    typeof DATABASE_ID !== 'undefined' ? DATABASE_ID : null,
    typeof SHEET_ID !== 'undefined' ? SHEET_ID : null,
    typeof ID_SPREADSHEET !== 'undefined' ? ID_SPREADSHEET : null
  ];

  for (var i = 0; i < candidates.length; i++) {
    if (typeof candidates[i] === 'string' && candidates[i].trim().length > 20) {
      return SpreadsheetApp.openById(candidates[i].trim());
    }
  }

  // 4. Cek fungsi helper spreadsheet jika tersedia di project GAS
  if (typeof getSpreadsheet === 'function') {
    var customSs = getSpreadsheet();
    if (customSs && typeof customSs.getSheets === 'function') return customSs;
  }
  if (typeof getDb === 'function') {
    var dbSs = getDb();
    if (dbSs && typeof dbSs.getSheets === 'function') return dbSs;
  }

  // 5. Cek Script Properties
  var props = PropertiesService.getScriptProperties().getProperties();
  var propKeys = ['TERMINAL_SPREADSHEET_ID', 'SPREADSHEET_ID', 'SS_ID', 'DB_ID', 'DATABASE_ID', 'SHEET_ID'];
  for (var k = 0; k < propKeys.length; k++) {
    var val = props[propKeys[k]];
    if (val && String(val).trim().length > 20) {
      return SpreadsheetApp.openById(String(val).trim());
    }
  }

  throw new Error('Spreadsheet tidak ditemukan otomatis. Silakan isi variabel TERMINAL_SPREADSHEET_ID di bagian atas TerminalAPI.gs dengan ID Google Spreadsheet Anda.');
}

/**
 * Mendeteksi apakah nama sheet termasuk kategori Log Aktivitas atau Database utama.
 */
function terminalApi_isLogSheet_(sheetName) {
  var name = String(sheetName || '').trim();
  return /(^|[\s_\-.])(log|logs|logging|audit|syslog|history_log)($|[\s_\-.])|^log[A-Z]|[a-z]Log$|riwayat[\s_-]*aktivitas|catatan[\s_-]*aktivitas|log[\s_-]*aktivitas/i.test(name);
}

/**
 * Membaca isi sheet menjadi array of object rapi sesuai ekspektasi cekweb.js.
 */
function terminalApi_readSheet_(sheet, isLog) {
  var sheetName = sheet.getName();
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();

  if (lastRow === 0 || lastCol === 0) {
    return {
      sheetName: sheetName,
      columns: [],
      totalRows: 0,
      rows: []
    };
  }

  var values = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  var rawHeaders = values[0] || [];

  // Tentukan kolom terakhir yang benar-benar memiliki header atau isi data
  var effectiveColCount = rawHeaders.length;
  while (effectiveColCount > 0) {
    var colIdxCheck = effectiveColCount - 1;
    var hasAnyValue = false;
    for (var rCheck = 0; rCheck < values.length; rCheck++) {
      if (String(values[rCheck][colIdxCheck] || '').trim() !== '') {
        hasAnyValue = true;
        break;
      }
    }
    if (hasAnyValue) break;
    effectiveColCount--;
  }

  if (effectiveColCount === 0) {
    return {
      sheetName: sheetName,
      columns: [],
      totalRows: 0,
      rows: []
    };
  }

  // Bangun daftar nama kolom yang unik dan bersih
  var usedHeaders = {};
  var headers = [];
  for (var c = 0; c < effectiveColCount; c++) {
    var h = String(rawHeaders[c] || '').trim();
    if (!h) {
      h = 'Kolom_' + (c + 1);
    }
    if (usedHeaders[h]) {
      usedHeaders[h] += 1;
      h = h + '_' + usedHeaders[h];
    } else {
      usedHeaders[h] = 1;
    }
    headers.push(h);
  }

  // Konversi baris ke-2 dst. menjadi object { NamaKolom: Nilai }
  var allRows = [];
  for (var r = 1; r < values.length; r++) {
    var rowVals = values[r];
    var isBlankRow = true;
    for (var check = 0; check < effectiveColCount; check++) {
      if (String(rowVals[check] || '').trim() !== '') {
        isBlankRow = false;
        break;
      }
    }
    if (isBlankRow) continue;

    var rowObj = {};
    for (var col = 0; col < effectiveColCount; col++) {
      rowObj[headers[col]] = rowVals[col] !== undefined ? rowVals[col] : '';
    }
    allRows.push(rowObj);
  }

  var totalRows = allRows.length;
  var maxRows = isLog ? TERMINAL_MAX_LOG_ROWS : TERMINAL_MAX_DB_ROWS;
  var returnedRows = totalRows > maxRows ? allRows.slice(-maxRows) : allRows;

  return {
    sheetName: sheetName,
    columns: headers,
    totalRows: totalRows,
    rows: returnedRows
  };
}

/**
 * Helper pembungkus output JSON ContentService.
 */
function terminalApi_jsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

/**
 * Fungsi uji coba manual dari dalam editor Google Apps Script (klik Run pada fungsi ini
 * untuk memastikan izin akses Spreadsheet sudah aktif & melihat ringkasan tabel di Execution Log).
 */
function testTerminalApiSetup() {
  var key = String(PropertiesService.getScriptProperties().getProperty('TERMINAL_SECRET_KEY') || '').trim();
  if (!key) {
    Logger.log('ERROR: TERMINAL_SECRET_KEY belum disetel pada Script Properties.');
    return;
  }
  var res = handleTerminalApi({ parameter: { api: 'terminal', key: key } });
  var parsed = JSON.parse(res.getContent());
  Logger.log('Status OK       : ' + parsed.ok);
  if (!parsed.ok) {
    Logger.log('Pesan Error     : ' + parsed.error);
    return;
  }
  Logger.log('Nama Aplikasi   : ' + parsed.appName);
  Logger.log('Jumlah Tabel DB : ' + parsed.databases.length);
  Logger.log('Jumlah Tabel Log: ' + parsed.logs.length);
}

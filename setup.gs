/**
 * Inisialisasi otomatis struktur sheet database.
 * Idempoten: hanya membuat sheet jika belum ada dan menulis header jika baris masih kosong.
 * Kolom NIM & No_WA diformat sebagai plain text (@) agar angka 0 di depan tidak terhapus.
 */
function setupSheets() {
  var ss = getSpreadsheet_();
  var report = [];

  Object.keys(CONFIG.SCHEMA).forEach(function (sheetName) {
    var headers = CONFIG.SCHEMA[sheetName];
    var sh = ss.getSheetByName(sheetName);
    if (!sh) {
      sh = ss.insertSheet(sheetName);
      report.push('Sheet dibuat: ' + sheetName);
    }

    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      sh.getRange(1, 1, 1, headers.length)
        .setFontWeight('bold')
        .setBackground('#163473')
        .setFontColor('#FFFFFF');
      sh.setFrozenRows(1);
      report.push('Header diisi: ' + sheetName);

      if (sheetName === CONFIG.SHEETS.SLIDER && CONFIG.DEFAULT_SLIDES.length) {
        var defaultRows = CONFIG.DEFAULT_SLIDES.map(function (s) {
          return [s.id, s.judul, s.subjudul, s.imageUrl, s.badge, 'Ya', s.urutan];
        });
        sh.getRange(2, 1, defaultRows.length, headers.length).setValues(defaultRows);
        report.push('Slide default diisi: ' + defaultRows.length);
      }
    }

    // Pastikan kolom teks (NIM & No_WA) berformat plain text '@'
    var maxRows = sh.getMaxRows();
    if (sheetName === CONFIG.SHEETS.MASTER) {
      sh.getRange(1, 1, maxRows, 1).setNumberFormat('@');
      sh.getRange(1, 5, maxRows, 1).setNumberFormat('@');
    } else if (sheetName === CONFIG.SHEETS.LOG) {
      sh.getRange(1, 3, maxRows, 1).setNumberFormat('@');
    }

    if (typeof sh.autoResizeColumns === 'function') {
      sh.autoResizeColumns(1, headers.length);
    }
  });

  var summary = report.length ? report.join(' | ') : 'Semua sheet sudah siap (tidak ada perubahan).';
  Logger.log(summary);
  return { ok: true, data: { message: summary } };
}

/**
 * Alias standar GETUP untuk inisialisasi schema.
 */
function setupAll() {
  return setupSheets();
}

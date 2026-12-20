var CONFIG = {
  APP_NAME: 'Student Learning Space - Pascasarjana',
  TIMEZONE: 'Asia/Jakarta',
  MAX_CAPACITY: 40,
  AUTO_CLOSE_TIME: '22:00:00',
  SHEETS: {
    MASTER: 'Master_Mahasiswa',
    LOG: 'Log_Kunjungan',
    SLIDER: 'Info_Slider'
  },
  SCHEMA: {
    Master_Mahasiswa: [
      'NIM',
      'Nama_Lengkap',
      'Jenjang',
      'Program_Studi',
      'No_WA',
      'Tanggal_Daftar'
    ],
    Log_Kunjungan: [
      'ID_Log',
      'Tanggal',
      'NIM',
      'Nama_Lengkap',
      'Program_Studi',
      'Keperluan',
      'Jam_Masuk',
      'Jam_Keluar',
      'Durasi_Menit',
      'Status'
    ],
    Info_Slider: [
      'ID_Slide',
      'Judul',
      'Subjudul',
      'URL_Gambar',
      'Badge',
      'Aktif',
      'Urutan'
    ]
  },
  DEFAULT_SLIDES: [
    {
      id: 'SLD-001',
      judul: 'Selamat datang di SLSLogbook!',
      subjudul: 'Tempelkan kartu KTM pada scanner atau ketik NIM Anda untuk mencatat kehadiran masuk maupun keluar ruang Student Learning Space.',
      imageUrl: '',
      badge: 'Program Pascasarjana • Student Learning Space',
      urutan: 1
    },
    {
      id: 'SLD-002',
      judul: 'Kapasitas & Kenyamanan Ruang',
      subjudul: 'Ruang berkapasitas 40 pengunjung. Jaga ketenangan bersama dan lakukan scan ulang saat keluar untuk mencatat Check-Out.',
      imageUrl: '',
      badge: 'Tata Tertib Ruang',
      urutan: 2
    },
    {
      id: 'SLD-003',
      judul: 'Layanan Otomatis Akhir Hari',
      subjudul: 'Sesi kunjungan yang masih berstatus Di Dalam hingga malam hari akan ditutup otomatis oleh sistem pada pukul 22:00 WIB.',
      imageUrl: '',
      badge: 'Informasi Layanan',
      urutan: 3
    }
  ],
  KEPERLUAN: [
    'Belajar Mandiri',
    'Diskusi Kelompok',
    'Riset & Tesis',
    'Rapat',
    'Lainnya'
  ],
  JENJANG: ['S2', 'S3'],
  STATUS: {
    IN: 'Di Dalam',
    DONE: 'Selesai',
    AUTO: 'Selesai (Auto)'
  }
};

/**
 * Merender halaman utama Web App Kiosk.
 */
function doGet(e) {
  var output = HtmlService.createTemplateFromFile('index')
    .evaluate()
    .setTitle(CONFIG.APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  if (typeof output.setXFrameOptionsMode === 'function') {
    output.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  return output;
}

/**
 * Menyertakan file partial HTML (css, js) ke template utama.
 */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/**
 * Mengambil statistik dashboard & daftar kunjungan hari ini untuk UI Kiosk.
 */
function getDashboardStats() {
  try {
    ensureSheetsReady_();
    return { ok: true, data: computeTodayStats_() };
  } catch (err) {
    console.error(err);
    return { ok: false, error: userMessage_(err) };
  }
}

/**
 * Memproses scan KTM / input NIM:
 * - NIM belum terdaftar -> status UNREGISTERED
 * - NIM terdaftar & belum masuk / sesi terakhir selesai -> CHECKIN_SUCCESS
 * - NIM terdaftar & sesi terakhir hari ini masih Di Dalam -> CHECKOUT_SUCCESS
 */
function processScan(nim, keperluan) {
  try {
    var cleanNim = sanitizeNim_(nim);
    if (!cleanNim) {
      throw new Error('NIM tidak boleh kosong.');
    }
    var cleanKeperluan = sanitizeKeperluan_(keperluan);

    return withLock_(function () {
      ensureSheetsReady_();
      var student = findStudentByNim_(cleanNim);
      if (!student) {
        return {
          ok: true,
          data: {
            status: 'UNREGISTERED',
            nim: cleanNim
          }
        };
      }

      var now = new Date();
      var todayStr = formatDateOnly_(now);
      var nowTime = formatTimeOnly_(now);

      var openLog = findLatestTodayLogByNim_(cleanNim, todayStr);
      if (openLog && openLog.status === CONFIG.STATUS.IN) {
        var durasi = calcDurationMinutes_(openLog.jamMasuk, nowTime);
        updateLogCheckOut_(openLog.rowNumber, nowTime, durasi, CONFIG.STATUS.DONE);

        return {
          ok: true,
          data: {
            status: 'CHECKOUT_SUCCESS',
            idLog: openLog.idLog,
            nim: student.nim,
            nama: student.nama,
            prodi: student.prodi,
            jam: nowTime,
            durasi: durasi,
            stats: computeTodayStats_()
          }
        };
      }

      var idLog = insertLogCheckIn_(student, cleanKeperluan, todayStr, nowTime, now);
      return {
        ok: true,
        data: {
          status: 'CHECKIN_SUCCESS',
          idLog: idLog,
          nim: student.nim,
          nama: student.nama,
          prodi: student.prodi,
          keperluan: cleanKeperluan,
          jam: nowTime,
          stats: computeTodayStats_()
        }
      };
    });
  } catch (err) {
    console.error(err);
    return { ok: false, error: userMessage_(err) };
  }
}

/**
 * Mendaftarkan mahasiswa baru ke Master_Mahasiswa dan langsung mencatat Check-In pertama.
 */
function registerAndCheckIn(formData) {
  try {
    if (!formData || typeof formData !== 'object') {
      throw new Error('Data pendaftaran tidak valid.');
    }

    var cleanNim = sanitizeNim_(formData.nim);
    var namaLengkap = sanitizeText_(formData.namaLengkap, 'Nama Lengkap', 120);
    var jenjang = sanitizeJenjang_(formData.jenjang);
    var programStudi = sanitizeText_(formData.programStudi, 'Program Studi', 120);
    var noWa = sanitizePhone_(formData.noWa);
    var cleanKeperluan = sanitizeKeperluan_(formData.keperluan);

    if (!cleanNim) {
      throw new Error('NIM wajib diisi.');
    }

    return withLock_(function () {
      ensureSheetsReady_();
      var now = new Date();
      var todayStr = formatDateOnly_(now);
      var nowTime = formatTimeOnly_(now);
      var registeredAt = todayStr + ' ' + nowTime;

      var student = findStudentByNim_(cleanNim);
      if (!student) {
        student = insertStudent_({
          nim: cleanNim,
          nama: namaLengkap,
          jenjang: jenjang,
          prodi: programStudi,
          noWa: noWa,
          tanggalDaftar: registeredAt
        });
      }

      var latest = findLatestTodayLogByNim_(cleanNim, todayStr);
      if (latest && latest.status === CONFIG.STATUS.IN) {
        return {
          ok: true,
          data: {
            status: 'CHECKIN_SUCCESS',
            idLog: latest.idLog,
            nim: student.nim,
            nama: student.nama,
            prodi: student.prodi,
            keperluan: latest.keperluan,
            jam: latest.jamMasuk,
            stats: computeTodayStats_()
          }
        };
      }

      var idLog = insertLogCheckIn_(student, cleanKeperluan, todayStr, nowTime, now);
      return {
        ok: true,
        data: {
          status: 'CHECKIN_SUCCESS',
          idLog: idLog,
          nim: student.nim,
          nama: student.nama,
          prodi: student.prodi,
          keperluan: cleanKeperluan,
          jam: nowTime,
          stats: computeTodayStats_()
        }
      };
    });
  } catch (err) {
    console.error(err);
    return { ok: false, error: userMessage_(err) };
  }
}

/**
 * Fungsi pembersih akhir hari untuk Time-Driven Trigger (misal pukul 23:00 WIB).
 * Menutup semua sesi berstatus "Di Dalam" dengan Jam_Keluar = "22:00:00" dan status "Selesai (Auto)".
 */
function autoCloseEndOfDay() {
  try {
    return withLock_(function () {
      ensureSheetsReady_();
      var ss = getSpreadsheet_();
      var sh = ss.getSheetByName(CONFIG.SHEETS.LOG);
      if (!sh || sh.getLastRow() < 2) {
        return { ok: true, data: { closedCount: 0 } };
      }

      var range = sh.getDataRange();
      var values = range.getValues();
      var closedCount = 0;

      for (var i = 1; i < values.length; i++) {
        var status = String(values[i][9] || '').trim();
        if (status === CONFIG.STATUS.IN) {
          var jamMasuk = normalizeTimeCell_(values[i][6]);
          var durasi = calcDurationMinutes_(jamMasuk, CONFIG.AUTO_CLOSE_TIME);
          values[i][7] = CONFIG.AUTO_CLOSE_TIME;
          values[i][8] = durasi;
          values[i][9] = CONFIG.STATUS.AUTO;
          closedCount++;
        }
      }

      if (closedCount > 0) {
        range.setValues(values);
      }

      Logger.log('autoCloseEndOfDay selesai. Sesi ditutup: ' + closedCount);
      return { ok: true, data: { closedCount: closedCount } };
    });
  } catch (err) {
    console.error(err);
    return { ok: false, error: userMessage_(err) };
  }
}

/* ==================== INTERNAL HELPERS ==================== */

function getSpreadsheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;
  var propId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (propId) return SpreadsheetApp.openById(propId);
  throw new Error('Spreadsheet aktif tidak ditemukan. Pastikan script terikat ke Google Sheet atau atur SPREADSHEET_ID.');
}

function ensureSheetsReady_() {
  var ss = getSpreadsheet_();
  var master = ss.getSheetByName(CONFIG.SHEETS.MASTER);
  var log = ss.getSheetByName(CONFIG.SHEETS.LOG);
  var slider = ss.getSheetByName(CONFIG.SHEETS.SLIDER);
  if (!master || !log || !slider) {
    setupSheets();
  }
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function sanitizeNim_(val) {
  var s = String(val === null || val === undefined ? '' : val).trim();
  if (!s) return '';
  s = s.replace(/^'+/, '').replace(/\s+/g, '');
  if (s.length > 40) {
    throw new Error('Panjang NIM maksimal 40 karakter.');
  }
  return s;
}

function sanitizeText_(val, label, maxLen) {
  var s = String(val === null || val === undefined ? '' : val).trim().replace(/\s+/g, ' ');
  if (!s) {
    throw new Error(label + ' wajib diisi.');
  }
  if (s.length > maxLen) {
    throw new Error(label + ' maksimal ' + maxLen + ' karakter.');
  }
  return s;
}

function sanitizeJenjang_(val) {
  var s = String(val || '').trim().toUpperCase();
  if (CONFIG.JENJANG.indexOf(s) === -1) {
    throw new Error('Jenjang harus S2 atau S3.');
  }
  return s;
}

function sanitizePhone_(val) {
  var s = String(val === null || val === undefined ? '' : val).trim().replace(/\s+/g, '');
  if (!s) {
    throw new Error('Nomor WhatsApp wajib diisi.');
  }
  if (!/^[0-9+()-]{8,20}$/.test(s)) {
    throw new Error('Format Nomor WhatsApp tidak valid (gunakan 8-20 digit angka).');
  }
  return s;
}

function sanitizeKeperluan_(val) {
  var s = String(val || '').trim();
  if (CONFIG.KEPERLUAN.indexOf(s) !== -1) {
    return s;
  }
  return CONFIG.KEPERLUAN[0];
}

function findStudentByNim_(nim) {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(CONFIG.SHEETS.MASTER);
  if (!sh || sh.getLastRow() < 2) return null;

  var values = sh.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var rowNim = String(values[i][0] || '').replace(/^'+/, '').trim();
    if (rowNim === nim) {
      return {
        rowNumber: i + 1,
        nim: rowNim,
        nama: String(values[i][1] || '').trim(),
        jenjang: String(values[i][2] || '').trim(),
        prodi: String(values[i][3] || '').trim(),
        noWa: String(values[i][4] || '').replace(/^'+/, '').trim()
      };
    }
  }
  return null;
}

function insertStudent_(student) {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(CONFIG.SHEETS.MASTER);
  var nextRow = sh.getLastRow() + 1;

  sh.getRange(nextRow, 1).setNumberFormat('@');
  sh.getRange(nextRow, 5).setNumberFormat('@');
  sh.getRange(nextRow, 1, 1, 6).setValues([[
    String(student.nim),
    student.nama,
    student.jenjang,
    student.prodi,
    String(student.noWa),
    student.tanggalDaftar
  ]]);

  return student;
}

function findLatestTodayLogByNim_(nim, todayStr) {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(CONFIG.SHEETS.LOG);
  if (!sh || sh.getLastRow() < 2) return null;

  var values = sh.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    var rowDate = normalizeDateCell_(values[i][1]);
    var rowNim = String(values[i][2] || '').replace(/^'+/, '').trim();
    if (rowDate === todayStr && rowNim === nim) {
      return {
        rowNumber: i + 1,
        idLog: String(values[i][0] || ''),
        tanggal: rowDate,
        nim: rowNim,
        keperluan: String(values[i][5] || ''),
        jamMasuk: normalizeTimeCell_(values[i][6]),
        status: String(values[i][9] || '').trim()
      };
    }
  }
  return null;
}

function insertLogCheckIn_(student, keperluan, todayStr, nowTime, nowDateObj) {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(CONFIG.SHEETS.LOG);
  var idLog = generateDailyLogId_(sh, todayStr, nowDateObj);
  var nextRow = sh.getLastRow() + 1;

  sh.getRange(nextRow, 3).setNumberFormat('@');
  sh.getRange(nextRow, 1, 1, 10).setValues([[
    idLog,
    todayStr,
    String(student.nim),
    student.nama,
    student.prodi,
    keperluan,
    nowTime,
    '',
    '',
    CONFIG.STATUS.IN
  ]]);

  return idLog;
}

function updateLogCheckOut_(rowNumber, jamKeluar, durasiMenit, status) {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(CONFIG.SHEETS.LOG);
  sh.getRange(rowNumber, 8, 1, 3).setValues([[
    jamKeluar,
    durasiMenit,
    status
  ]]);
}

function generateDailyLogId_(sh, todayStr, nowDateObj) {
  var dateCompact = Utilities.formatDate(nowDateObj, CONFIG.TIMEZONE, 'yyyyMMdd');
  var prefix = 'LOG-' + dateCompact + '-';
  var countToday = 0;

  if (sh.getLastRow() >= 2) {
    var values = sh.getDataRange().getValues();
    for (var i = 1; i < values.length; i++) {
      var idVal = String(values[i][0] || '');
      var rowDate = normalizeDateCell_(values[i][1]);
      if (rowDate === todayStr || idVal.indexOf(prefix) === 0) {
        countToday++;
      }
    }
  }

  var seq = String(countToday + 1);
  while (seq.length < 3) {
    seq = '0' + seq;
  }
  return prefix + seq;
}

function calcDurationMinutes_(jamMasukStr, jamKeluarStr) {
  var mSec = parseHmsToSeconds_(jamMasukStr);
  var kSec = parseHmsToSeconds_(jamKeluarStr);
  if (mSec === null || kSec === null) return 0;
  var diffMin = Math.round((kSec - mSec) / 60);
  return diffMin < 0 ? 0 : diffMin;
}

function parseHmsToSeconds_(hms) {
  var m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(hms || '').trim());
  if (!m) return null;
  var h = parseInt(m[1], 10);
  var min = parseInt(m[2], 10);
  var sec = m[3] ? parseInt(m[3], 10) : 0;
  return h * 3600 + min * 60 + sec;
}

function computeTodayStats_() {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(CONFIG.SHEETS.LOG);
  var todayStr = formatDateOnly_(new Date());
  var slides = getSliderItems_();
  if (!sh || sh.getLastRow() < 2) {
    return {
      activeCount: 0,
      maxCapacity: CONFIG.MAX_CAPACITY,
      totalToday: 0,
      todayDate: todayStr,
      recentLogs: [],
      slides: slides
    };
  }

  var values = sh.getDataRange().getValues();
  var activeCount = 0;
  var totalToday = 0;
  var todayLogs = [];

  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    var rowDate = normalizeDateCell_(row[1]);
    if (rowDate !== todayStr) continue;

    totalToday++;
    var status = String(row[9] || '').trim();
    if (status === CONFIG.STATUS.IN) {
      activeCount++;
    }

    todayLogs.push({
      idLog: String(row[0] || ''),
      tanggal: rowDate,
      nim: String(row[2] || '').replace(/^'+/, ''),
      nama: String(row[3] || ''),
      prodi: String(row[4] || ''),
      keperluan: String(row[5] || ''),
      jamMasuk: normalizeTimeCell_(row[6]),
      jamKeluar: normalizeTimeCell_(row[7]),
      durasiMenit: row[8] === '' || row[8] === null ? '' : Number(row[8]),
      status: status
    });
  }

  todayLogs.reverse();
  return {
    activeCount: activeCount,
    maxCapacity: CONFIG.MAX_CAPACITY,
    totalToday: totalToday,
    todayDate: todayStr,
    recentLogs: todayLogs.slice(0, 15),
    slides: slides
  };
}

function getSliderItems_() {
  var ss = getSpreadsheet_();
  var sh = ss.getSheetByName(CONFIG.SHEETS.SLIDER);
  if (!sh || sh.getLastRow() < 2) {
    return CONFIG.DEFAULT_SLIDES.slice();
  }

  var values = sh.getDataRange().getValues();
  var items = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    var aktif = String(r[5] || '').trim().toLowerCase();
    if (aktif !== 'ya' && aktif !== 'yes' && aktif !== 'true' && aktif !== '1') {
      continue;
    }
    var judul = String(r[1] || '').trim();
    var subjudul = String(r[2] || '').trim();
    var imageUrl = normalizeSlideImageUrl_(r[3]);
    if (!judul && !subjudul && !imageUrl) {
      continue;
    }
    items.push({
      id: String(r[0] || ('SLD-' + i)),
      judul: judul,
      subjudul: subjudul,
      imageUrl: imageUrl,
      badge: String(r[4] || '').trim(),
      urutan: Number(r[6]) || i
    });
  }

  if (!items.length) {
    return CONFIG.DEFAULT_SLIDES.slice();
  }

  items.sort(function (a, b) {
    return a.urutan - b.urutan;
  });
  return items;
}

function normalizeSlideImageUrl_(rawUrl) {
  var url = String(rawUrl || '').trim();
  if (!url) return '';
  var fileMatch = /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/.exec(url);
  if (fileMatch) {
    return 'https://lh3.googleusercontent.com/d/' + fileMatch[1];
  }
  var idMatch = /drive\.google\.com\/(?:open|uc)\?(?:[^#]*&)?id=([a-zA-Z0-9_-]+)/.exec(url);
  if (idMatch) {
    return 'https://lh3.googleusercontent.com/d/' + idMatch[1];
  }
  return url;
}

function formatDateOnly_(d) {
  return Utilities.formatDate(d, CONFIG.TIMEZONE, 'dd/MM/yyyy');
}

function formatTimeOnly_(d) {
  return Utilities.formatDate(d, CONFIG.TIMEZONE, 'HH:mm:ss');
}

function normalizeDateCell_(val) {
  if (val instanceof Date) {
    return formatDateOnly_(val);
  }
  return String(val || '').trim();
}

function normalizeTimeCell_(val) {
  if (val instanceof Date) {
    return formatTimeOnly_(val);
  }
  return String(val || '').trim();
}

function userMessage_(err) {
  if (!err) return 'Terjadi kesalahan sistem.';
  return err.message ? String(err.message) : String(err);
}

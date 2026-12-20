(function () {
  'use strict';

  var DOUBLE_SCAN_MS = 2000;
  var BANNER_DURATION_MS = 3800;
  var SLIDER_INTERVAL_MS = 5500;

  var state = {
    selectedKeperluan: 'Belajar Mandiri',
    isBusy: false,
    lastScanNim: '',
    lastScanAt: 0,
    bannerTimer: null,
    audioCtx: null,
    slides: [],
    slidesSignature: '',
    slideIndex: 0,
    sliderTimer: null
  };

  function el(id) {
    return document.getElementById(id);
  }

  function setLoading(loading) {
    state.isBusy = loading;
    var scanBtn = el('scan-submit-btn');
    var regBtn = el('reg-submit-btn');
    var refreshBtn = el('refresh-stats-btn');
    if (scanBtn) {
      scanBtn.disabled = loading;
      scanBtn.classList.toggle('is-loading', loading);
    }
    if (regBtn) {
      regBtn.disabled = loading;
      regBtn.classList.toggle('is-loading', loading);
    }
    if (refreshBtn) {
      refreshBtn.disabled = loading;
    }
  }

  function getGasApiUrl() {
    var url = (window.SLS_CONFIG && window.SLS_CONFIG.GAS_API_URL) ? String(window.SLS_CONFIG.GAS_API_URL).trim() : '';
    if (!url || url.indexOf('PASTE_URL') !== -1) return '';
    return url;
  }

  function callServer(fn, args, onOk, onError) {
    var apiUrl = getGasApiUrl();
    if (!apiUrl && window.google && window.google.script && window.google.script.run) {
      setLoading(true);
      window.google.script.run
        .withSuccessHandler(function (res) {
          setLoading(false);
          if (res && res.ok) {
            if (onOk) onOk(res.data);
          } else {
            var msg = (res && res.error) || 'Terjadi kesalahan sistem.';
            if (onError) onError(msg);
            else { playBeep('error'); showBanner('error', 'Gagal Memproses', msg, ''); }
          }
        })
        .withFailureHandler(function (err) {
          setLoading(false);
          var msg = (err && err.message) || 'Gagal menghubungi server Google Apps Script.';
          if (onError) onError(msg);
          else { playBeep('error'); showBanner('error', 'Koneksi Bermasalah', msg, ''); }
        })[fn].apply(null, args || []);
      return;
    }

    if (!apiUrl) {
      var setupMsg = 'Isi GAS_API_URL pada file config.js dengan URL Web App (/exec) dari Google Apps Script Anda.';
      if (onError) onError(setupMsg);
      else showBanner('error', 'Backend GAS Belum Terhubung', setupMsg, '');
      renderRecentLogs([]);
      return;
    }

    setLoading(true);
    fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ fn: fn, args: args || [] }),
      redirect: 'follow'
    })
      .then(function (resp) {
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.json();
      })
      .then(function (res) {
        setLoading(false);
        if (res && res.ok) {
          if (onOk) onOk(res.data);
        } else {
          var msg = (res && res.error) || 'Terjadi kesalahan sistem.';
          if (onError) onError(msg);
          else { playBeep('error'); showBanner('error', 'Gagal Memproses', msg, ''); }
        }
      })
      .catch(function (err) {
        setLoading(false);
        var msg = (err && err.message) || 'Gagal menghubungi API Google Apps Script.';
        if (onError) onError(msg);
        else { playBeep('error'); showBanner('error', 'Koneksi API Gagal', msg, ''); }
      });
  }

  /* Web Audio API synthesizer (tanpa file audio eksternal) */
  function playBeep(mode) {
    try {
      var AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!state.audioCtx) {
        state.audioCtx = new AudioCtx();
      }
      if (state.audioCtx.state === 'suspended') {
        state.audioCtx.resume();
      }
      var ctx = state.audioCtx;
      var now = ctx.currentTime;

      if (mode === 'checkin') {
        playTone(ctx, 660, now, 0.1, 0.16);
        playTone(ctx, 880, now + 0.11, 0.16, 0.18);
      } else if (mode === 'checkout') {
        playTone(ctx, 784, now, 0.1, 0.16);
        playTone(ctx, 523.25, now + 0.11, 0.18, 0.18);
      } else {
        playTone(ctx, 300, now, 0.18, 0.14);
      }
    } catch (e) {
      // Abaikan jika browser membatasi audio otomatis
    }
  }

  function playTone(ctx, freq, startTime, duration, volume) {
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, startTime);
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.exponentialRampToValueAtTime(volume, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  function updateClock() {
    var now = new Date();
    var dateStr = now.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });
    var timeStr = now.toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).replace(/\./g, ':');

    var dateEl = el('live-date');
    var timeEl = el('live-time');
    if (dateEl) dateEl.textContent = dateStr;
    if (timeEl) timeEl.textContent = timeStr + ' WIB';
  }

  function setBannerIcon(iconWrap, type) {
    iconWrap.innerHTML = '';
    var svgNS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '22');
    svg.setAttribute('height', '22');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');

    if (type === 'checkin') {
      var p1 = document.createElementNS(svgNS, 'path');
      p1.setAttribute('d', 'M22 11.08V12a10 10 0 1 1-5.93-9.14');
      var p2 = document.createElementNS(svgNS, 'polyline');
      p2.setAttribute('points', '22 4 12 14.01 9 11.01');
      svg.appendChild(p1);
      svg.appendChild(p2);
    } else if (type === 'checkout') {
      var c1 = document.createElementNS(svgNS, 'path');
      c1.setAttribute('d', 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4');
      var c2 = document.createElementNS(svgNS, 'polyline');
      c2.setAttribute('points', '16 17 21 12 16 7');
      var c3 = document.createElementNS(svgNS, 'line');
      c3.setAttribute('x1', '21');
      c3.setAttribute('y1', '12');
      c3.setAttribute('x2', '9');
      c3.setAttribute('y2', '12');
      svg.appendChild(c1);
      svg.appendChild(c2);
      svg.appendChild(c3);
    } else {
      var e1 = document.createElementNS(svgNS, 'circle');
      e1.setAttribute('cx', '12');
      e1.setAttribute('cy', '12');
      e1.setAttribute('r', '10');
      var e2 = document.createElementNS(svgNS, 'line');
      e2.setAttribute('x1', '12');
      e2.setAttribute('y1', '8');
      e2.setAttribute('x2', '12');
      e2.setAttribute('y2', '12');
      var e3 = document.createElementNS(svgNS, 'line');
      e3.setAttribute('x1', '12');
      e3.setAttribute('y1', '16');
      e3.setAttribute('x2', '12.01');
      e3.setAttribute('y2', '16');
      svg.appendChild(e1);
      svg.appendChild(e2);
      svg.appendChild(e3);
    }
    iconWrap.appendChild(svg);
  }

  function showBanner(type, title, detail, metaText) {
    var banner = el('feedback-banner');
    var iconWrap = el('feedback-icon');
    var titleEl = el('feedback-title');
    var detailEl = el('feedback-detail');
    var metaEl = el('feedback-meta');
    if (!banner || !titleEl || !detailEl || !metaEl) return;

    if (state.bannerTimer) {
      clearTimeout(state.bannerTimer);
    }

    banner.className = 'feedback-banner is-visible';
    if (type === 'checkin') banner.classList.add('is-checkin');
    else if (type === 'checkout') banner.classList.add('is-checkout');
    else banner.classList.add('is-error');

    if (iconWrap) setBannerIcon(iconWrap, type);
    titleEl.textContent = title;
    detailEl.textContent = detail;
    metaEl.textContent = metaText || '';
    metaEl.style.display = metaText ? 'inline-flex' : 'none';

    state.bannerTimer = setTimeout(function () {
      banner.classList.remove('is-visible');
    }, BANNER_DURATION_MS);
  }

  function renderStats(stats) {
    if (!stats) return;
    var active = Number(stats.activeCount || 0);
    var maxCap = Number(stats.maxCapacity || 40);
    var total = Number(stats.totalToday || 0);
    var pct = Math.min(100, Math.round((active / maxCap) * 100));

    el('active-count-text').textContent = active + ' / ' + maxCap;
    el('total-today-text').textContent = String(total);

    var fill = el('capacity-fill');
    var badge = el('capacity-badge');
    if (fill) {
      fill.style.width = pct + '%';
      fill.classList.remove('is-warn', 'is-full');
      if (pct >= 100) fill.classList.add('is-full');
      else if (pct >= 75) fill.classList.add('is-warn');
    }
    if (badge) {
      badge.className = 'status-badge';
      if (active >= maxCap) {
        badge.classList.add('status-badge-danger');
        badge.textContent = 'Penuh';
      } else if (pct >= 75) {
        badge.classList.add('status-badge-warn');
        badge.textContent = 'Hampir Penuh';
      } else {
        badge.classList.add('status-badge-success');
        badge.textContent = 'Tersedia';
      }
    }

    if (stats.slides && stats.slides.length) {
      renderSlider(stats.slides);
    }
    renderRecentLogs(stats.recentLogs || []);
  }

  function renderSlider(slides) {
    var sig = JSON.stringify(slides);
    if (sig === state.slidesSignature) return;
    state.slidesSignature = sig;
    state.slides = slides.slice();
    state.slideIndex = 0;

    var track = el('slider-track');
    var dots = el('slider-dots');
    var ticker = el('ticker-track');
    if (!track || !dots) return;

    track.innerHTML = '';
    dots.innerHTML = '';

    var tickerParts = [];

    state.slides.forEach(function (slide, idx) {
      var item = document.createElement('div');
      item.className = 'slider-item';

      var hasText = Boolean(slide.badge || slide.judul || slide.subjudul);
      if (slide.imageUrl) {
        var img = document.createElement('img');
        img.className = 'slider-bg-img';
        img.src = slide.imageUrl;
        img.alt = slide.judul || 'Banner Informasi Student Learning Space';
        img.addEventListener('error', function () {
          img.style.display = 'none';
        });
        item.appendChild(img);

        if (hasText) {
          var scrim = document.createElement('div');
          scrim.className = 'slider-scrim';
          item.appendChild(scrim);
        }
      }

      if (hasText) {
        var content = document.createElement('div');
        content.className = 'slider-content';

        if (slide.badge) {
          var badgeEl = document.createElement('span');
          badgeEl.className = 'slider-badge';
          badgeEl.textContent = slide.badge;
          content.appendChild(badgeEl);
        }

        if (slide.judul) {
          var titleEl = document.createElement(idx === 0 ? 'h1' : 'h2');
          titleEl.className = 'slider-title';
          appendHighlightedTitle(titleEl, slide.judul);
          content.appendChild(titleEl);
        }

        if (slide.subjudul) {
          var subEl = document.createElement('p');
          subEl.className = 'slider-subtitle';
          subEl.textContent = slide.subjudul;
          content.appendChild(subEl);
        }

        item.appendChild(content);
      }

      track.appendChild(item);

      var dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'slider-dot' + (idx === 0 ? ' is-active' : '');
      dot.setAttribute('aria-label', 'Slide ' + (idx + 1));
      dot.addEventListener('click', function () {
        goToSlide(idx);
        restartSliderTimer();
        focusNimInput();
      });
      dots.appendChild(dot);

      if (slide.judul || slide.subjudul) {
        var line = [slide.judul, slide.subjudul].filter(Boolean).join(' â€” ');
        tickerParts.push(line);
      }
    });

    if (ticker && tickerParts.length) {
      ticker.innerHTML = '';
      tickerParts.forEach(function (txt) {
        var span = document.createElement('span');
        span.textContent = txt;
        ticker.appendChild(span);
      });
    }

    goToSlide(0);
    restartSliderTimer();
  }

  function appendHighlightedTitle(container, text) {
    var marker = 'SLSLogbook';
    var pos = text.indexOf(marker);
    if (pos === -1) {
      container.textContent = text;
      return;
    }
    var before = text.slice(0, pos);
    var after = text.slice(pos + marker.length);
    if (before) container.appendChild(document.createTextNode(before));
    var accentSpan = document.createElement('span');
    accentSpan.className = 'slider-accent';
    accentSpan.textContent = 'SLS';
    container.appendChild(accentSpan);
    container.appendChild(document.createTextNode('Logbook'));
    if (after) container.appendChild(document.createTextNode(after));
  }

  function goToSlide(index) {
    var total = state.slides.length;
    if (!total) return;
    state.slideIndex = ((index % total) + total) % total;

    var track = el('slider-track');
    if (track) {
      track.style.transform = 'translateX(-' + (state.slideIndex * 100) + '%)';
    }

    var dots = document.querySelectorAll('#slider-dots .slider-dot');
    dots.forEach(function (d, i) {
      d.classList.toggle('is-active', i === state.slideIndex);
    });
  }

  function stopSliderTimer() {
    if (state.sliderTimer) {
      clearInterval(state.sliderTimer);
      state.sliderTimer = null;
    }
  }

  function restartSliderTimer() {
    stopSliderTimer();
    if (state.slides.length > 1) {
      state.sliderTimer = setInterval(function () {
        goToSlide(state.slideIndex + 1);
      }, SLIDER_INTERVAL_MS);
    }
  }

  function renderRecentLogs(logs) {
    var tbody = el('log-table-body');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (!logs.length) {
      var trEmpty = document.createElement('tr');
      var tdEmpty = document.createElement('td');
      tdEmpty.colSpan = 7;
      tdEmpty.className = 'empty-state';
      tdEmpty.textContent = 'Belum ada kunjungan tercatat hari ini. Silakan scan KTM atau masukkan NIM untuk memulai.';
      trEmpty.appendChild(tdEmpty);
      tbody.appendChild(trEmpty);
      return;
    }

    logs.forEach(function (item, idx) {
      var tr = document.createElement('tr');

      var tdNo = document.createElement('td');
      tdNo.className = 'col-num';
      tdNo.textContent = String(idx + 1);
      tr.appendChild(tdNo);

      var tdNama = document.createElement('td');
      var divName = document.createElement('div');
      divName.className = 'student-name';
      divName.textContent = item.nama || '-';
      var divNim = document.createElement('div');
      divNim.className = 'student-nim tabular-nums';
      divNim.textContent = item.nim || '-';
      tdNama.appendChild(divName);
      tdNama.appendChild(divNim);
      tr.appendChild(tdNama);

      var tdProdi = document.createElement('td');
      tdProdi.textContent = item.prodi || '-';
      tr.appendChild(tdProdi);

      var tdKep = document.createElement('td');
      tdKep.textContent = item.keperluan || '-';
      tr.appendChild(tdKep);

      var tdMasuk = document.createElement('td');
      tdMasuk.className = 'col-num';
      tdMasuk.textContent = item.jamMasuk || '-';
      tr.appendChild(tdMasuk);

      var tdKeluar = document.createElement('td');
      tdKeluar.className = 'col-num';
      tdKeluar.textContent = item.jamKeluar || '-';
      tr.appendChild(tdKeluar);

      var tdStatus = document.createElement('td');
      var badge = document.createElement('span');
      badge.className = 'status-badge';
      if (item.status === 'Di Dalam') {
        badge.classList.add('status-badge-success');
      } else if (item.status === 'Selesai') {
        badge.classList.add('status-badge-info');
      } else {
        badge.classList.add('status-badge-neutral');
      }
      badge.textContent = item.status || '-';
      tdStatus.appendChild(badge);
      tr.appendChild(tdStatus);

      tbody.appendChild(tr);
    });
  }

  function focusNimInput() {
    var modal = el('register-modal');
    if (modal && modal.classList.contains('is-open')) return;
    var input = el('nim-input');
    if (input) {
      input.focus();
    }
  }

  function openRegisterModal(nim) {
    var modal = el('register-modal');
    var form = el('register-form');
    var errBox = el('modal-error-box');
    if (!modal || !form) return;

    form.reset();
    if (errBox) {
      errBox.textContent = '';
      errBox.classList.remove('is-visible');
    }
    el('reg-nim').value = nim;
    modal.classList.add('is-open');

    setTimeout(function () {
      var namaInput = el('reg-nama');
      if (namaInput) namaInput.focus();
    }, 50);
  }

  function closeRegisterModal() {
    var modal = el('register-modal');
    if (modal) {
      modal.classList.remove('is-open');
    }
    setTimeout(focusNimInput, 50);
  }

  function showModalError(msg) {
    var errBox = el('modal-error-box');
    if (!errBox) return;
    errBox.textContent = msg;
    errBox.classList.add('is-visible');
  }

  function handleScanResponse(data) {
    if (!data || !data.status) return;

    if (data.status === 'UNREGISTERED') {
      playBeep('error');
      openRegisterModal(data.nim || '');
      return;
    }

    if (data.status === 'CHECKIN_SUCCESS') {
      playBeep('checkin');
      showBanner(
        'checkin',
        'Selamat Datang, ' + (data.nama || '-') + '!',
        (data.prodi || '-') + ' â€¢ Keperluan: ' + (data.keperluan || state.selectedKeperluan),
        'Masuk ' + (data.jam || '')
      );
      if (data.stats) renderStats(data.stats);
      focusNimInput();
      return;
    }

    if (data.status === 'CHECKOUT_SUCCESS') {
      playBeep('checkout');
      var durasiText = typeof data.durasi === 'number' ? data.durasi + ' menit' : '-';
      showBanner(
        'checkout',
        'Terima Kasih, ' + (data.nama || '-') + '!',
        'Check-Out berhasil dicatat â€¢ Durasi kunjungan: ' + durasiText,
        'Keluar ' + (data.jam || '')
      );
      if (data.stats) renderStats(data.stats);
      focusNimInput();
    }
  }

  function handleScanSubmit(e) {
    e.preventDefault();
    var input = el('nim-input');
    var nimVal = input ? input.value.trim() : '';

    if (!nimVal) {
      playBeep('error');
      showBanner('error', 'NIM Kosong', 'Silakan scan KTM atau ketik NIM terlebih dahulu.', '');
      focusNimInput();
      return;
    }

    var nowMs = Date.now();
    if (state.isBusy) {
      return;
    }
    if (nimVal === state.lastScanNim && (nowMs - state.lastScanAt) < DOUBLE_SCAN_MS) {
      if (input) input.value = '';
      focusNimInput();
      return;
    }

    state.lastScanNim = nimVal;
    state.lastScanAt = nowMs;
    if (input) input.value = '';

    callServer(
      'processScan',
      [nimVal, state.selectedKeperluan],
      handleScanResponse,
      function (errMsg) {
        playBeep('error');
        showBanner('error', 'Scan Gagal', errMsg, '');
        focusNimInput();
      }
    );
  }

  function handleRegisterSubmit(e) {
    e.preventDefault();
    if (state.isBusy) return;

    var checkedJenjang = document.querySelector('input[name="reg-jenjang"]:checked');
    var payload = {
      nim: el('reg-nim').value.trim(),
      namaLengkap: el('reg-nama').value.trim(),
      jenjang: checkedJenjang ? checkedJenjang.value : 'S2',
      programStudi: el('reg-prodi').value.trim(),
      noWa: el('reg-wa').value.trim(),
      keperluan: state.selectedKeperluan
    };

    if (!payload.namaLengkap || !payload.programStudi || !payload.noWa) {
      showModalError('Semua kolom pendaftaran wajib diisi.');
      return;
    }

    callServer(
      'registerAndCheckIn',
      [payload],
      function (data) {
        closeRegisterModal();
        handleScanResponse(data);
      },
      function (errMsg) {
        playBeep('error');
        showModalError(errMsg);
      }
    );
  }

  function loadStats() {
    callServer('getDashboardStats', [], function (data) {
      renderStats(data);
    });
  }

  function isFullscreenActive() {
    return Boolean(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.msFullscreenElement
    );
  }

  function syncFullscreenButton() {
    var btn = el('fullscreen-btn');
    if (!btn) return;
    var active = isFullscreenActive();
    btn.classList.toggle('is-fullscreen', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.setAttribute('aria-label', active ? 'Keluar dari Layar Penuh' : 'Aktifkan Layar Penuh');
    btn.setAttribute('title', active ? 'Keluar Layar Penuh (Esc)' : 'Layar Penuh');
  }

  function toggleFullscreen() {
    try {
      if (!isFullscreenActive()) {
        var root = document.documentElement;
        var req = root.requestFullscreen || root.webkitRequestFullscreen || root.msRequestFullscreen;
        if (req) {
          var promise = req.call(root);
          if (promise && typeof promise.catch === 'function') {
            promise.catch(function () {
              showBanner('error', 'Mode Layar Penuh Dibatasi', 'Silakan tekan tombol F11 pada keyboard untuk tampilan 1 layar penuh.', '');
            });
          }
        } else {
          showBanner('error', 'Layar Penuh Tidak Didukung', 'Silakan tekan tombol F11 pada keyboard untuk tampilan 1 layar penuh.', '');
        }
      } else {
        var exit = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
        if (exit) {
          exit.call(document);
        }
      }
    } catch (err) {
      showBanner('error', 'Mode Layar Penuh Dibatasi', 'Silakan tekan tombol F11 pada keyboard untuk tampilan 1 layar penuh.', '');
    }
    focusNimInput();
  }

  function bindEvents() {
    var prevBtn = el('slider-prev-btn');
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        goToSlide(state.slideIndex - 1);
        restartSliderTimer();
        focusNimInput();
      });
    }

    var nextBtn = el('slider-next-btn');
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        goToSlide(state.slideIndex + 1);
        restartSliderTimer();
        focusNimInput();
      });
    }

    var heroSlider = el('hero-slider');
    if (heroSlider) {
      heroSlider.addEventListener('mouseenter', stopSliderTimer);
      heroSlider.addEventListener('mouseleave', restartSliderTimer);
    }

    var fsBtn = el('fullscreen-btn');
    if (fsBtn) {
      fsBtn.addEventListener('click', toggleFullscreen);
    }
    document.addEventListener('fullscreenchange', syncFullscreenButton);
    document.addEventListener('webkitfullscreenchange', syncFullscreenButton);

    var buttons = document.querySelectorAll('.keperluan-btn');
    buttons.forEach(function (btn) {
      btn.addEventListener('click', function () {
        buttons.forEach(function (b) { b.classList.remove('is-active'); });
        btn.classList.add('is-active');
        state.selectedKeperluan = btn.getAttribute('data-value') || 'Belajar Mandiri';
        focusNimInput();
      });
    });

    var scanForm = el('scan-form');
    if (scanForm) scanForm.addEventListener('submit', handleScanSubmit);

    var regForm = el('register-form');
    if (regForm) regForm.addEventListener('submit', handleRegisterSubmit);

    var closeBtn = el('modal-close-btn');
    if (closeBtn) closeBtn.addEventListener('click', closeRegisterModal);

    var cancelBtn = el('modal-cancel-btn');
    if (cancelBtn) cancelBtn.addEventListener('click', closeRegisterModal);

    var modal = el('register-modal');
    if (modal) {
      modal.addEventListener('click', function (ev) {
        if (ev.target === modal) closeRegisterModal();
      });
    }

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && modal && modal.classList.contains('is-open')) {
        closeRegisterModal();
      }
    });

    var refreshBtn = el('refresh-stats-btn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', function () {
        loadStats();
        focusNimInput();
      });
    }
  }

  function init() {
    el('footer-year').textContent = String(new Date().getFullYear());
    updateClock();
    setInterval(updateClock, 1000);
    bindEvents();
    loadStats();
    focusNimInput();
  }

  document.addEventListener('DOMContentLoaded', init);
})();

/* SIJAP - app.js
 * Logika utama: autentikasi, UI bersama (Dynamic Island, dialog, navigasi), dan pengendali tiap halaman.
 * Urutan skrip: platform.js (klasik) -> app.js (module, mengimpor db-service.js)
 */
import { DS } from './db-service.js';

(function (w, d) {
  'use strict';

  const P = w.Platform;
  let PAGE = d.documentElement.getAttribute('data-page') || '';

  /* ============================== Utilitas ============================== */
  const $ = (s, r) => (r || d).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || d).querySelectorAll(s));
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (dt) => dt.getFullYear() + '-' + pad(dt.getMonth() + 1) + '-' + pad(dt.getDate());
  const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const HOLIDAYS = { '01-01': 'Tahun Baru Masehi', '05-01': 'Hari Buruh Internasional', '06-01': 'Hari Lahir Pancasila', '08-17': 'Hari Kemerdekaan RI', '12-25': 'Hari Raya Natal' };
  const EVENT_TYPES = { ujian: 'Ujian', libur: 'Libur Sekolah', kegiatan: 'Kegiatan' };
  const IMG_FALLBACK = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="14" fill="#0A1128"/><text x="32" y="40" font-family="sans-serif" font-size="20" fill="#fff" text-anchor="middle">24</text></svg>');
  function fallbackImg(img) { if (img.getAttribute('src') !== IMG_FALLBACK) img.src = IMG_FALLBACK; }
  d.addEventListener('error', function (e) { if (e.target && e.target.tagName === 'IMG') fallbackImg(e.target); }, true);
  Array.prototype.forEach.call(d.images, function (img) { if (img.complete && !img.naturalWidth) fallbackImg(img); });

  function parseLocal(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(iso || '');
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : new Date(NaN);
  }
  const longDate = (dt) => DAY_NAMES[dt.getDay()] + ', ' + dt.getDate() + ' ' + MONTH_NAMES[dt.getMonth()] + ' ' + dt.getFullYear();
  const dayMonth = (dt) => dt.getDate() + ' ' + MONTH_NAMES[dt.getMonth()].slice(0, 3) + ' ' + dt.getFullYear();
  const dueText = (iso) => { const dt = parseLocal(iso); return DAY_NAMES[dt.getDay()] + ', ' + dayMonth(dt) + ' pukul ' + pad(dt.getHours()) + ':' + pad(dt.getMinutes()); };
  const minutesNow = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
  const todayName = () => { const n = new Date().getDay(); return n >= 1 && n <= 5 ? DAY_NAMES[n] : ''; };
  const shortName = (n) => String(n || '').split(',')[0];
  const roleLabel = (s) => (s.role === 'siswa' ? 'Siswa · Kelas ' + s.kelas : s.role === 'guru' ? 'Guru · ' + (s.subject || 'Pengajar') : 'Administrator');

  function cdState(due) {
    const ms = parseLocal(due).getTime() - Date.now();
    const sec = Math.floor(Math.abs(ms) / 1000);
    const dd = Math.floor(sec / 86400), hh = Math.floor((sec % 86400) / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
    const clock = pad(hh) + ':' + pad(mm) + ':' + pad(ss);
    const days = dd ? dd + ' hari ' : '';
    if (ms <= 0) return { late: true, cls: 'late', text: 'Terlambat ' + days + clock };
    return { late: false, cls: ms < 86400000 ? 'soon' : '', text: 'Sisa ' + days + clock };
  }

  const href = (url) => (DS.PREVIEW ? url + (url.indexOf('?') >= 0 ? '&' : '?') + 'preview=' + DS.PREVIEW : url);

  /* ============================== Ikon ============================== */
  const I = {
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    tasks: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v2H9zM9 13l2 2 4-4"/>',
    home: '<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
    cal: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3.2 3.8M6.5 7.6C3.9 9.3 2 12 2 12s4 7 10 7a9.6 9.6 0 0 0 4.2-1"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14a6.5 6.5 0 0 1 3.5 6"/>',
    logout: '<path d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M16 8l4 4-4 4M20 12H9"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>',
    left: '<path d="M15 5l-7 7 7 7"/>',
    right: '<path d="M9 5l7 7-7 7"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 3h6"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
    screen: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    dash: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    check: '<path d="M5 12l5 5 9-10"/>'
  };
  const icon = (n) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + I[n] + '</svg>';

  /* ============================== UI bersama ============================== */
  const UI = {};
  const islandQueue = [];
  let islandEl = null;
  let islandBusy = false;
  let toastTimer = 0;

  function ensureIsland() {
    if (islandEl) return islandEl;
    islandEl = d.createElement('button');
    islandEl.type = 'button';
    islandEl.className = 'island';
    islandEl.setAttribute('role', 'status');
    islandEl.setAttribute('aria-live', 'polite');
    if (typeof islandEl.showPopover === 'function') islandEl.setAttribute('popover', 'manual');
    islandEl.innerHTML = '<span class="island-ic"></span><span class="island-tx"><b></b><span></span></span>';
    d.body.appendChild(islandEl);
    islandEl.addEventListener('click', function () {
      const target = islandEl.getAttribute('data-href');
      if (target) { navigate(target); return; }
      dismissIsland(true);
    });
    return islandEl;
  }

  function nextIsland() {
    islandBusy = false;
    if (islandQueue.length) UI.island(islandQueue.shift());
  }

  function dismissIsland() {
    if (!islandEl || !islandEl.classList.contains('show')) return;
    islandEl.classList.remove('show');
    w.clearTimeout(islandEl._timer);
    w.setTimeout(function () {
      try { if (islandEl.hidePopover && islandEl.matches(':popover-open')) islandEl.hidePopover(); } catch (e) { /* abaikan */ }
      nextIsland();
    }, 600);
  }

  /* Dynamic Island: turun halus, tampil 4 detik, naik kembali. opts: { title, text, icon, href } */
  UI.island = function (opts) {
    const el = ensureIsland();
    if (islandBusy) { islandQueue.push(opts); return; }
    islandBusy = true;
    $('.island-ic', el).innerHTML = icon(opts.icon || 'bell');
    $('b', el).textContent = opts.title || '';
    $('.island-tx > span', el).textContent = opts.text || '';
    if (opts.href) el.setAttribute('data-href', opts.href); else el.removeAttribute('data-href');
    try { if (el.showPopover) el.showPopover(); } catch (e) { /* abaikan */ }
    void el.offsetWidth;
    el.classList.add('show');
    el._timer = w.setTimeout(dismissIsland, 4000);
  };

  UI.toast = function (msg) {
    let t = $('.toast');
    if (!t) { t = d.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); d.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    w.clearTimeout(toastTimer);
    toastTimer = w.setTimeout(function () { t.classList.remove('show'); }, 2600);
  };

  UI.sheet = function (html, onClose) {
    const dlg = d.createElement('dialog');
    dlg.className = 'sheet';
    dlg.innerHTML = '<div class="sheet-in">' + html + '</div>';
    d.body.appendChild(dlg);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', function () { dlg.remove(); if (onClose) onClose(); });
    dlg.showModal();
    return dlg;
  };

  UI.confirm = function (o) {
    return new Promise(function (resolve) {
      let answer = false;
      const dlg = UI.sheet('<h2>' + esc(o.title) + '</h2><p class="meta" style="margin-top:6px">' + esc(o.text || '') + '</p>' +
        '<div class="actions"><button class="btn ghost" data-no type="button">Batal</button><button class="btn' + (o.danger ? ' danger' : '') + '" data-yes type="button">' + esc(o.ok || 'Ya, lanjutkan') + '</button></div>',
      function () { resolve(answer); });
      $('[data-no]', dlg).addEventListener('click', function () { dlg.close(); });
      $('[data-yes]', dlg).addEventListener('click', function () { answer = true; dlg.close(); });
    });
  };

  /* Tampilkan nilai rahasia (mis. password baru) dengan tombol salin. */
  UI.secret = function (o) {
    const items = o.items.map(function (it, i) {
      return '<div class="secret"><div><small>' + esc(it.label) + '</small><code>' + esc(it.value) + '</code></div><button class="btn sm soft" data-copy="' + i + '" type="button">' + icon('copy') + 'Salin</button></div>';
    }).join('');
    const dlg = UI.sheet('<h2>' + esc(o.title) + '</h2><p class="meta" style="margin-top:6px">' + esc(o.text || '') + '</p>' + items + '<div class="actions"><button class="btn" data-ok type="button">Selesai</button></div>');
    $$('[data-copy]', dlg).forEach(function (b) {
      b.addEventListener('click', function () {
        P.copy(o.items[+b.getAttribute('data-copy')].value).then(function (ok) { UI.toast(ok ? 'Tersalin ke papan klip' : 'Gagal menyalin'); });
      });
    });
    $('[data-ok]', dlg).addEventListener('click', function () { dlg.close(); });
  };

  function fieldHtml(f) {
    const id = 'f_' + f.name;
    const req = f.required ? ' data-req="1"' : '';
    const val = f.value == null ? '' : f.value;
    let ctl;
    if (f.type === 'textarea') {
      ctl = '<textarea class="field" id="' + id + '" name="' + f.name + '"' + req + (f.maxlength ? ' maxlength="' + f.maxlength + '"' : '') + '>' + esc(val) + '</textarea>';
    } else if (f.type === 'select') {
      ctl = '<select class="field" id="' + id + '" name="' + f.name + '"' + req + '>' + f.options.map(function (o) {
        return '<option value="' + esc(o.v) + '"' + (String(o.v) === String(val) ? ' selected' : '') + '>' + esc(o.l) + '</option>';
      }).join('') + '</select>';
    } else {
      ctl = '<input class="field" id="' + id + '" name="' + f.name + '" type="' + (f.type || 'text') + '" value="' + esc(val) + '"' + req +
        (f.min ? ' min="' + esc(f.min) + '"' : '') + (f.maxlength ? ' maxlength="' + f.maxlength + '"' : '') +
        (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '') + (f.autocomplete ? ' autocomplete="' + f.autocomplete + '"' : ' autocomplete="off"') +
        (f.mono ? ' spellcheck="false" autocapitalize="none"' : '') + '>';
    }
    return '<label for="' + id + '">' + esc(f.label) + '</label>' + ctl + (f.hint ? '<p class="hint" style="margin-top:6px">' + esc(f.hint) + '</p>' : '');
  }

  /* cfg: { title, intro, fields, submit, onSubmit(values) -> pesan galat | falsy } */
  UI.form = function (cfg) {
    const dlg = UI.sheet('<h2>' + esc(cfg.title) + '</h2>' + (cfg.intro ? '<p class="meta" style="margin-top:4px">' + esc(cfg.intro) + '</p>' : '') +
      '<form novalidate>' + cfg.fields.map(fieldHtml).join('') + '<p class="error" role="alert"></p>' +
      '<div class="actions"><button type="button" class="btn ghost" data-x>Batal</button><button type="submit" class="btn">' + esc(cfg.submit || 'Simpan') + '</button></div></form>');
    const form = $('form', dlg);
    const err = $('.error', dlg);
    $('[data-x]', dlg).addEventListener('click', function () { dlg.close(); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      const values = {};
      let missing = '';
      cfg.fields.forEach(function (f) {
        const el = form.elements[f.name];
        values[f.name] = el.value.trim();
        if (f.required && !values[f.name] && !missing) missing = 'Lengkapi kolom "' + f.label + '".';
      });
      if (missing) { err.textContent = missing; return; }
      let msg;
      try { msg = cfg.onSubmit(values); } catch (ex) { msg = ex.message; }
      if (msg && typeof msg.then === 'function') {
        const btn = $('[type="submit"]', form);
        const label = btn.textContent;
        btn.disabled = true; btn.textContent = 'Menyimpan…'; err.textContent = '';
        const done = function (text) {
          btn.disabled = false; btn.textContent = label;
          if (text) { err.textContent = text; return; }
          if (dlg.open) dlg.close();
        };
        msg.then(done, function (ex) { done(ex.message); });
        return;
      }
      if (msg) { err.textContent = msg; return; }
      dlg.close();
    });
    return dlg;
  };

  UI.empty = function (title, text, btn) {
    return '<div class="empty"><b>' + esc(title) + '</b>' + esc(text) + (btn ? '<br><button class="btn sm" type="button" data-empty-act>' + esc(btn) + '</button>' : '') + '</div>';
  };

  UI.fatal = function (msg) {
    d.body.innerHTML = '<div class="fatal"><h1>Data tidak dapat dimuat</h1><p>' + esc(msg) + '</p><button class="btn" onclick="location.reload()">Muat ulang</button></div>';
  };

  /* ---------- header & navigasi bawah ---------- */
  const NAV = [
    { id: 'jadwal', label: 'Jadwal', icon: 'clock', href: 'jadwal.html' },
    { id: 'tugas', label: 'Tugas', icon: 'tasks', href: 'tugas.html' },
    { id: 'index', label: 'Beranda', icon: 'home', href: 'index.html', home: true },
    { id: 'kalender', label: 'Kalender', icon: 'cal', href: 'kalender.html' },
    { id: 'dashboard_admin', label: 'Dashboard', icon: 'dash', href: 'dashboard_admin.html', adminOnly: true },
    { id: 'more', label: 'Lainnya', icon: 'more' }
  ];

  UI.chrome = function (s, wide) {
    d.body.classList.add('has-nav');
    d.body.classList.toggle('role-admin', s.role === 'admin');
    const top = $('#top');
    if (top) {
      top.className = 'top';
      const oldBell = $('#bell', top);
      top.innerHTML = '<div class="wrap' + (wide ? ' wide' : '') + '"><a class="brand" href="' + href('index.html') + '"><img src="logo.png" alt="Logo SMPN 24 Bandung"><span><b>SIJAP</b><small>SMPN 24 Bandung</small></span></a>' +
        '<span class="who"><b>' + esc(shortName(s.name)) + '</b><small>' + esc(roleLabel(s)) + '</small></span></div>';
      if (s.role === 'siswa') mountInbox(top, oldBell);
    }
    const nav = $('#nav');
    if (nav) {
      const moreActive = PAGE === 'catatan' || PAGE === 'dashboard_admin';
      nav.className = 'nav';
      nav.setAttribute('aria-label', 'Navigasi utama');
      nav.innerHTML = '<div class="nav-in"><div class="side-brand"><img src="logo.png" alt=""><span><b>SIJAP</b><small>SMPN 24 Bandung</small></span></div>' + NAV.filter((n) => !n.adminOnly || s.role === 'admin').map(function (n) {
        const on = n.id === 'more' ? moreActive : n.id === PAGE;
        const cls = 'nav-i' + (n.home ? ' home' : '') + (n.adminOnly ? ' desk-only' : '') + (on ? ' on' : '');
        const inner = icon(n.icon) + '<span>' + n.label + '</span>';
        return n.href ? '<a data-nav="' + n.id + '" class="' + cls + '" href="' + href(n.href) + '"' + (on ? ' aria-current="page"' : '') + '>' + inner + '</a>'
          : '<button data-nav="' + n.id + '" class="' + cls + '" type="button" id="moreBtn" aria-haspopup="dialog">' + inner + '</button>';
      }).join('') + '</div>';
      $('#moreBtn', nav).addEventListener('click', function () { openMore(s); });
    }
  };

  function notifLabel(state) {
    return { granted: 'Aktif. Ketuk untuk mengirim notifikasi uji.', denied: 'Diblokir. Ubah izin di pengaturan perangkat.', default: 'Belum aktif. Ketuk untuk mengaktifkan.', unsupported: 'Tidak didukung di peramban ini.' }[state] || '';
  }

  function openMore(s) {
    const items = [];
    if (s.role === 'siswa') items.push('<a class="menu-item" href="' + href('catatan.html') + '">' + icon('book') + '<span>Catatan<small>Tulis dan simpan catatan belajar</small></span></a>');
    if (s.role === 'admin') {
      items.push('<a class="menu-item" href="' + href('dashboard_admin.html') + '">' + icon('dash') + '<span>Dashboard Admin<small>Kelola guru, jadwal, kalender, dan tugas</small></span></a>');
    }
    items.push('<button class="menu-item" type="button" id="notifBtn">' + icon('bell') + '<span>Notifikasi<small id="notifState">Memeriksa izin…</small></span></button>');
    items.push('<button class="menu-item danger" type="button" id="logoutBtn">' + icon('logout') + '<span>Keluar<small>Akhiri sesi di perangkat ini</small></span></button>');
    const dlg = UI.sheet('<h2>Lainnya</h2><p class="meta">' + esc(s.name) + ' · ' + esc(roleLabel(s)) + '</p><div class="menu-list">' + items.join('') + '</div>' +
      '<p class="hint" style="margin-top:16px">SIJAP versi 1.0 · Berjalan sebagai ' + (P.isNative ? 'aplikasi Android' : 'aplikasi web') + '</p>');
    const stateEl = $('#notifState', dlg);
    P.permission().then(function (st) { stateEl.textContent = notifLabel(st); });
    $('#notifBtn', dlg).addEventListener('click', function () {
      P.permission().then(function (st) {
        if (st === 'granted') {
          UI.island({ title: 'Notifikasi aktif', text: 'Pemberitahuan tugas baru akan tampil di sini.', icon: 'bell' });
          P.notify({ id: 'uji' + Date.now(), title: 'SIJAP SMPN 24 Bandung', body: 'Notifikasi berhasil diaktifkan di perangkat ini.' });
          dlg.close();
        } else if (st === 'default') {
          P.requestNotificationPermission().then(function (r) { stateEl.textContent = notifLabel(r); });
        } else { stateEl.textContent = notifLabel(st); }
      });
    });
    $('#logoutBtn', dlg).addEventListener('click', function () {
      DS.logout().then(function () { w.location.replace('login.html'); });
    });
  }

  /* ============================== Sesi & peristiwa langsung ============================== */
  const relevantEvent = (s, e) => s.role !== 'siswa' || e.kelas === 'all' || e.kelas === s.kelas;

  function syncReminders(s) {
    if (!P.isNative || s.role !== 'siswa') return;
    DS.tasks({ kelas: s.kelas }).forEach(function (t) {
      const at = new Date(parseLocal(t.due).getTime() - 3600000);
      P.scheduleReminder({ id: t.id, title: 'Tenggat 1 jam lagi · ' + t.mapel, body: t.title, at: at });
    });
  }

  /* ============================== Kotak Masuk ============================== */
  function mountInbox(top, existing) {
    let bell = existing || $('#bell');
    if (!bell) {
      bell = d.createElement('button');
      bell.id = 'bell';
      bell.type = 'button';
      bell.className = 'icon-btn bell';
      bell.innerHTML = '<span class="badge" id="bellBadge" hidden></span>';
    }
    if (!$('svg', bell)) bell.insertAdjacentHTML('afterbegin', icon('bell'));
    bell.hidden = false;
    bell.setAttribute('aria-label', 'Kotak Masuk');
    $('.wrap', top).appendChild(bell);
    bell.onclick = openInbox;
    renderBadge();
  }

  function inboxDialog() {
    let dlg = $('#inbox');
    if (!dlg) {
      dlg = d.createElement('dialog');
      dlg.id = 'inbox';
      dlg.className = 'sheet';
      dlg.innerHTML = '<div class="sheet-in"><h2>Kotak Masuk</h2><div class="list" id="inboxList"></div><div class="actions"><button class="btn" type="button" id="inboxClose">Tutup</button></div></div>';
      d.body.appendChild(dlg);
    }
    $('#inboxClose', dlg).onclick = () => dlg.close();
    dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
    return dlg;
  }

  function renderBadge() {
    const b = $('#bellBadge');
    if (!b) return;
    const n = DS.notifications().filter((x) => x.unread).length;
    b.hidden = !n;
    b.textContent = n > 9 ? '9+' : n;
  }

  function renderInbox() {
    const list = DS.notifications();
    $('#inboxList').innerHTML = list.length ? list.map(function (n) {
      const t = n.timestamp ? n.timestamp.toDate() : new Date();
      return '<article class="card' + (n.unread ? ' unread' : '') + '"><h3>' + esc(n.title) + '</h3><p class="meta">' + esc(n.message) + '</p><p class="hint">' + esc(dueText(DS.fmtLocal(t))) + '</p></article>';
    }).join('') : UI.empty('Kotak masuk kosong', 'Pemberitahuan tugas baru akan muncul di sini.');
  }

  function openInbox() {
    const dlg = inboxDialog();
    renderInbox();
    if (!dlg.open) dlg.showModal();
    DS.markAllRead().catch(function () { UI.toast('Status baca belum tersimpan'); });
  }

  function bindLive(s) {
    DS.on('notification:new', function (ev) {
      const n = ev.payload.notification;
      UI.island({ title: n.title, text: n.message, icon: 'tasks', href: href('tugas.html') });
      if (P.isNative || d.hidden) P.notify({ id: n.id, title: n.title, body: n.message, tag: n.id });
      if ($('#inbox') && $('#inbox').open) DS.markAllRead().catch(function () {});
    });
    DS.on('event:new', function (ev) {
      const e = ev.payload.event;
      if (!relevantEvent(s, e)) return;
      UI.island({ title: 'Agenda baru', text: e.title + ' · ' + dayMonth(parseLocal(e.date)), icon: 'cal', href: href('kalender.html') });
    });
    DS.onChange(function () {
      renderBadge();
      if ($('#inbox') && $('#inbox').open) renderInbox();
      syncReminders(s);
    });
    DS.onSignedOut(function () { DS.stop(); w.location.replace('login.html'); });
    DS.watchStatus(function (active) {
      if (!active && s.role !== 'admin') { DS.stop(); w.location.replace('maintenance.html'); }
    });
  }

  function handleBack() {
    const dlg = $('dialog[open]');
    if (dlg) { dlg.close(); return true; }
    if (PAGE !== 'index' && PAGE !== 'login') { navigate(href('index.html')); return true; }
    return false;
  }

  /* Timer dan pelanggan data milik halaman aktif; dibersihkan setiap kali <main> ditukar. */
  let timers = [];
  let tickFns = [];
  let dataFns = [];
  function every(fn, ms) { timers.push(w.setInterval(fn, ms)); }
  function onTick(fn) { if (!tickFns.length) every(function () { tickFns.forEach(function (f) { f(); }); }, 1000); tickFns.push(fn); }
  function onData(fn) { dataFns.push(fn); }
  let pageUnsubs = [];
  function disposePage() { timers.forEach(w.clearInterval); pageUnsubs.forEach((f) => f()); pageUnsubs = []; timers = []; tickFns = []; dataFns = []; }
  /* Tulis ke Firestore lalu tampilkan hasilnya. */
  function act(promise, ok) { promise.then(function () { UI.toast(ok); }, function () { UI.toast('Gagal: akses ditolak atau koneksi bermasalah'); }); }

  /* ============================== Formulir bersama ============================== */
  const Forms = {};

  const classOptions = (all) => (all ? [{ v: 'all', l: 'Semua kelas' }] : []).concat(DS.classes().map((k) => ({ v: k, l: 'Kelas ' + k })));

  Forms.task = function (s, task, done) {
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
    const defDue = task ? task.due : ymd(tomorrow) + 'T07:00';
    UI.form({
      title: task ? 'Ubah Tugas' : 'Tambah Tugas',
      intro: task ? 'Perubahan akan langsung terlihat oleh siswa kelas terkait.' : 'Siswa kelas tujuan akan menerima pemberitahuan setelah tugas diterbitkan.',
      submit: task ? 'Simpan Perubahan' : 'Terbitkan Tugas',
      fields: [
        { name: 'kelas', label: 'Kelas tujuan', type: 'select', options: classOptions(false), value: task ? task.kelas : '7A', required: true },
        { name: 'mapel', label: 'Mata pelajaran', value: task ? task.mapel : s.subject, required: true, maxlength: 40 },
        { name: 'title', label: 'Judul tugas', value: task ? task.title : '', required: true, maxlength: 90 },
        { name: 'description', label: 'Petunjuk pengerjaan', type: 'textarea', value: task ? task.description : '', maxlength: 600 },
        { name: 'due', label: 'Tenggat pengumpulan', type: 'datetime-local', value: defDue, required: true }
      ],
      onSubmit: function (v) {
        if (!task && parseLocal(v.due).getTime() <= Date.now()) return 'Tenggat harus berada di masa depan.';
        const payload = { kelas: v.kelas, mapel: v.mapel, title: v.title, description: v.description, due: v.due };
        return (task ? DS.updateTask(task.id, payload) : DS.addTask(payload)).then(function () {
          UI.toast(task ? 'Tugas diperbarui' : 'Tugas diterbitkan');
          if (done) done();
          return '';
        });
      }
    });
  };

  Forms.event = function (ev, presetDate, done) {
    UI.form({
      title: ev ? 'Ubah Agenda' : 'Tambah Agenda',
      submit: 'Simpan Agenda',
      fields: [
        { name: 'title', label: 'Nama agenda', value: ev ? ev.title : '', required: true, maxlength: 90 },
        { name: 'type', label: 'Jenis', type: 'select', value: ev ? ev.type : 'kegiatan', options: Object.keys(EVENT_TYPES).map((k) => ({ v: k, l: EVENT_TYPES[k] })) },
        { name: 'date', label: 'Tanggal mulai', type: 'date', value: ev ? ev.date : (presetDate || ymd(new Date())), required: true },
        { name: 'endDate', label: 'Tanggal selesai (opsional)', type: 'date', value: ev ? ev.endDate : '' },
        { name: 'kelas', label: 'Berlaku untuk', type: 'select', options: classOptions(true), value: ev ? ev.kelas : 'all' },
        { name: 'note', label: 'Keterangan', type: 'textarea', value: ev ? ev.note : '', maxlength: 300 }
      ],
      onSubmit: function (v) {
        return (ev ? DS.updateEvent(ev.id, v) : DS.addEvent(v)).then(function () {
          UI.toast(ev ? 'Agenda diperbarui' : 'Agenda ditambahkan');
          if (done) done();
          return '';
        });
      }
    });
  };

  Forms.slot = function (kelas, hari, slot, done) {
    const teachers = [{ v: '', l: 'Tanpa guru' }].concat(DS.teachers().map((t) => ({ v: t.id, l: t.name + ' (' + t.subject + ')' })));
    UI.form({
      title: slot ? 'Ubah Jadwal' : 'Tambah Jadwal',
      intro: 'Kelas ' + kelas + ' · ' + hari,
      fields: [
        { name: 'start', label: 'Jam mulai', type: 'time', value: slot ? slot.start : '', required: true },
        { name: 'end', label: 'Jam selesai', type: 'time', value: slot ? slot.end : '', required: true },
        { name: 'mapel', label: 'Pelajaran atau kegiatan', value: slot ? slot.mapel : '', required: true, maxlength: 60 },
        { name: 'jam', label: 'Jam ke- (kosongkan untuk non-pelajaran)', value: slot ? slot.jam : '', maxlength: 3 },
        { name: 'teacherId', label: 'Guru pengampu', type: 'select', options: teachers, value: slot ? slot.teacherId : '' },
        { name: 'room', label: 'Ruang (opsional)', value: slot ? slot.room : '', maxlength: 20 }
      ],
      onSubmit: function (v) {
        return (slot ? DS.updateSlot(kelas, slot.id, v) : DS.addSlot(Object.assign({ kelas: kelas, hari: hari }, v))).then(function () {
          UI.toast(slot ? 'Jadwal diperbarui' : 'Jadwal ditambahkan');
          if (done) done();
          return '';
        });
      }
    });
  };

  /* ============================== Halaman ============================== */
  const Pages = {};

  /* ---------- Login ---------- */
  Pages.login = function () {
    let mode = new URLSearchParams(w.location.search).get('mode') === 'staff' ? 'staff' : 'siswa';
    const kelas = $('#kelas');
    kelas.innerHTML = '<option value="">Pilih kelas</option>' + DS.classes().map((k) => '<option value="' + k + '">Kelas ' + k + '</option>').join('');
    const err = $('#error'), btn = $('#loginBtn'), note = $('#lockNote'), pw = $('#password');

    function applyMode() {
      const staff = mode === 'staff';
      $('#studentFields').hidden = staff;
      $('#staffFields').hidden = !staff;
      $('#loginTitle').textContent = staff ? 'Login Guru dan Admin' : 'Login Siswa';
      $('#loginSub').textContent = staff ? 'Masuk dengan username dan password dari sekolah' : 'Pilih kelas lalu masukkan password kelas';
      $('#menuBtn').setAttribute('aria-pressed', staff ? 'true' : 'false');
      $('#menuLabel').textContent = staff ? 'Login Siswa' : 'Guru / Admin';
      err.textContent = '';
      pw.value = '';
    }

    $('#menuBtn').addEventListener('click', function () { mode = mode === 'siswa' ? 'staff' : 'siswa'; applyMode(); });
    $('#togglePw').addEventListener('click', function () {
      const show = pw.type === 'password';
      pw.type = show ? 'text' : 'password';
      this.innerHTML = icon(show ? 'eyeoff' : 'eye');
      this.setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');
    });
    $('#togglePw').innerHTML = icon('eye');
    $('#menuIcon').innerHTML = icon('menu');

    function fmt(ms) { const s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ':' + pad(s % 60); }
    let lockTimer = 0;
    function renderLock() {
      const st = DS.lock.status();
      if (st.locked) {
        note.hidden = false;
        note.innerHTML = 'Terlalu banyak percobaan yang gagal. Coba lagi dalam <b>' + fmt(st.left) + '</b>.';
        btn.disabled = true;
        btn.textContent = 'Terkunci ' + fmt(st.left);
        err.textContent = '';
        if (!lockTimer) lockTimer = w.setInterval(renderLock, 250);
      } else {
        if (lockTimer) { w.clearInterval(lockTimer); lockTimer = 0; }
        note.hidden = true;
        btn.disabled = false;
        btn.textContent = 'Masuk';
      }
    }

    $('#form').addEventListener('submit', function (e) {
      e.preventDefault();
      if (DS.lock.status().locked) { renderLock(); return; }
      const ident = mode === 'siswa' ? kelas.value : $('#username').value.trim();
      if (!ident) { err.textContent = mode === 'siswa' ? 'Pilih kelas terlebih dahulu.' : 'Isi username Anda.'; return; }
      if (!pw.value) { err.textContent = 'Isi password Anda.'; return; }
      btn.disabled = true;
      btn.textContent = 'Memeriksa…';
      err.textContent = '';
      DS.login(ident, pw.value).then(function () {
        DS.lock.reset();
        const go = () => enter();
        return Promise.race([P.requestNotificationPermission(), new Promise((r) => w.setTimeout(r, 12000))]).then(go, go);
      }).catch(function (ex) {
        btn.disabled = false;
        btn.textContent = 'Masuk';
        if (['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email'].indexOf(ex.code) < 0) {
          err.textContent = ex.code === 'auth/too-many-requests' ? 'Terlalu banyak percobaan. Coba lagi nanti.' : ex.code ? 'Tidak dapat masuk. Periksa koneksi (' + ex.code + ').' : ex.message;
          return;
        }
        const st = DS.lock.fail();
        pw.value = '';
        if (st.locked) { renderLock(); } else { err.textContent = (mode === 'siswa' ? 'Kelas atau password' : 'Username atau password') + ' tidak sesuai. Sisa percobaan: ' + st.remaining + '.'; }
      });
    });

    applyMode();
    renderLock();
  };

  /* ---------- Beranda ---------- */
  function teacherSlots(tid, hari) {
    let out = [];
    DS.classes().forEach(function (k) {
      DS.schedule(k, hari).forEach(function (sl) { if (sl.teacherId === tid) out.push(Object.assign({ kelas: k }, sl)); });
    });
    return out.sort((a, b) => DS.toMin(a.start) - DS.toMin(b.start));
  }

  function firstSlotOfNextDay(s) {
    const now = new Date();
    for (let i = 1; i <= 7; i++) {
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const g = dt.getDay();
      if (g < 1 || g > 5) continue;
      const list = s.role === 'siswa' ? DS.schedule(s.kelas, DAY_NAMES[g]) : teacherSlots(s.teacherId, DAY_NAMES[g]);
      if (list.length) return { day: DAY_NAMES[g], slot: list[0] };
    }
    return null;
  }

  function heroFor(s) {
    if (s.role === 'admin') {
      const n = DS.teachers().length;
      return { eyebrow: 'Panel administrator', title: 'Kelola data sekolah', text: n + ' guru dan ' + DS.classes().length + ' kelas terdaftar. Perbarui jadwal, agenda, dan tugas dari satu tempat.', btn: 'Buka Dashboard', href: 'dashboard_admin.html' };
    }
    const isSiswa = s.role === 'siswa';
    if (isSiswa && !DS.hasSchedule(s.kelas)) {
      return { eyebrow: 'Jadwal', title: 'Jadwal kelas ' + s.kelas + ' belum tersedia', text: 'Administrator sekolah sedang melengkapi jadwal. Tugas dan agenda tetap dapat Anda lihat.', btn: 'Lihat Tugas', href: 'tugas.html' };
    }
    const hari = todayName();
    const list = hari ? (isSiswa ? DS.schedule(s.kelas, hari) : teacherSlots(s.teacherId, hari)) : [];
    const now = minutesNow();
    const cur = list.find((x) => DS.toMin(x.start) <= now && now < DS.toMin(x.end));
    const nxt = list.find((x) => DS.toMin(x.start) > now);
    const who = (x) => (isSiswa ? (x.teacherName ? ' · ' + x.teacherName : '') : ' · Kelas ' + x.kelas);
    const link = { btn: 'Lihat Jadwal', href: 'jadwal.html' };
    if (cur) return Object.assign({ eyebrow: 'Sedang berlangsung', title: cur.mapel, text: 'Sampai pukul ' + cur.end + ' (' + (DS.toMin(cur.end) - now) + ' menit lagi)' + who(cur) }, link);
    if (nxt) return Object.assign({ eyebrow: 'Berikutnya', title: nxt.mapel, text: 'Mulai pukul ' + nxt.start + who(nxt) }, link);
    const nd = firstSlotOfNextDay(s);
    const tail = nd ? 'Kegiatan berikutnya: ' + nd.slot.mapel + ', ' + nd.day + ' pukul ' + nd.slot.start + '.' : 'Belum ada jadwal pada hari berikutnya.';
    if (!hari) return Object.assign({ eyebrow: 'Akhir pekan', title: 'Selamat beristirahat', text: tail }, link);
    if (!list.length) return Object.assign({ eyebrow: 'Hari ini', title: isSiswa ? 'Tidak ada kegiatan hari ini' : 'Tidak ada jam mengajar hari ini', text: tail }, link);
    return Object.assign({ eyebrow: 'Hari ini', title: isSiswa ? 'Kegiatan belajar hari ini telah selesai' : 'Jam mengajar hari ini telah selesai', text: tail }, link);
  }

  function activeTasksFor(s) {
    const now = Date.now();
    let list = DS.tasks(s.role === 'siswa' ? { kelas: s.kelas } : (s.role === 'guru' ? { authorId: s.id } : {}));
    list = list.filter((t) => parseLocal(t.due).getTime() > now);
    if (s.role === 'siswa') list = list.filter((t) => !DS.isDone(s.id, t.id));
    return list;
  }

  Pages.index = function (s) {
    UI.chrome(s);
    const hour = new Date().getHours();
    const sapa = hour < 11 ? 'pagi' : hour < 15 ? 'siang' : hour < 18 ? 'sore' : 'malam';
    $('#date').textContent = longDate(new Date());
    if (s.role === 'guru') {
      const nama = shortName(s.name).replace(/^(drs|dra|dr|ir)\.?\s+/i, '');
      $('#greet').innerHTML = 'Selamat ' + sapa + ', Pa <span class="teacher-name">' + esc(nama) + '</span>';
    } else {
      $('#greet').textContent = 'Selamat ' + sapa + ', ' + (s.role === 'siswa' ? 'Kelas ' + s.kelas : shortName(s.name));
    }

    function render() {
      const h = heroFor(s);
      $('#heroEyebrow').textContent = h.eyebrow;
      $('#heroTitle').textContent = h.title;
      $('#heroText').textContent = h.text;
      const hb = $('#heroBtn');
      hb.textContent = h.btn;
      hb.href = href(h.href);

      const hari = todayName();
      const active = activeTasksFor(s);
      let stats;
      if (s.role === 'siswa') {
        stats = [[hari ? DS.schedule(s.kelas, hari).filter((x) => x.jam).length : 0, 'Pelajaran hari ini'], [active.length, 'Tugas aktif'], [DS.notes(s.id).length, 'Catatan']];
      } else if (s.role === 'guru') {
        stats = [[hari ? teacherSlots(s.teacherId, hari).filter((x) => x.jam).length : 0, 'Jam mengajar hari ini'], [active.length, 'Tugas aktif saya'], [DS.tasks({ authorId: s.id }).length, 'Total tugas saya']];
      } else {
        stats = [[DS.teachers().length, 'Guru'], [DS.classes().length, 'Kelas'], [active.length, 'Tugas aktif']];
      }
      $('#stats').innerHTML = stats.map((x) => '<div class="stat"><b>' + x[0] + '</b><span>' + x[1] + '</span></div>').join('');

      const sc = $('#shortcut');
      if (s.role === 'siswa') { sc.hidden = false; sc.href = href('catatan.html'); sc.innerHTML = '<span><b>Catatan saya</b><br><span class="meta">Tulis dan simpan catatan belajar</span></span><span class="tag">Buka</span>'; }
      else if (s.role === 'guru') { sc.hidden = false; sc.href = href('tugas.html?new=1'); sc.innerHTML = '<span><b>Tambah tugas baru</b><br><span class="meta">Terbitkan tugas untuk kelas yang Anda ajar</span></span><span class="tag">Tulis</span>'; }
      else { sc.hidden = true; }

      $('#listTitle').textContent = s.role === 'siswa' ? 'Tugas terdekat' : s.role === 'guru' ? 'Tugas yang Anda terbitkan' : 'Tugas aktif sekolah';
      $('#listLink').href = href('tugas.html');
      const top = active.slice(0, 3);
      $('#homeList').innerHTML = top.length ? top.map(function (t) {
        const c = cdState(t.due);
        return '<a class="card task" href="' + href('tugas.html') + '"><div class="task-top"><span class="tag">' + esc(t.mapel) + '</span><span class="meta">Kelas ' + esc(t.kelas) + '</span></div><h3>' + esc(t.title) + '</h3>' +
          '<span class="cd ' + c.cls + '" data-due="' + esc(t.due) + '">' + icon('timer') + '<span>' + c.text + '</span></span></a>';
      }).join('') : UI.empty(s.role === 'siswa' ? 'Belum ada tugas aktif' : 'Belum ada tugas yang diterbitkan', s.role === 'siswa' ? 'Tugas baru dari guru akan muncul di sini beserta pemberitahuannya.' : 'Tugas yang diterbitkan akan tercantum di sini.');
    }
    render();
    onTick(function () {
      $$('.cd[data-due]').forEach(function (el) { const c = cdState(el.getAttribute('data-due')); el.className = 'cd ' + c.cls; $('span', el).textContent = c.text; });
    });
    every(render, 30000);
    onData(render);
    syncReminders(s);
  };

  /* ---------- Jadwal ---------- */
  function scheduleText(kelas, days, onlyTeacher) {
    const m = DS.meta();
    const out = ['JADWAL KELAS ' + kelas, m.school + ' · ' + m.semester, ''];
    days.forEach(function (hari) {
      let list = DS.schedule(kelas, hari);
      if (onlyTeacher) list = list.filter((x) => x.teacherId === onlyTeacher);
      out.push(hari.toUpperCase());
      if (!list.length) out.push('(tidak ada jadwal)');
      list.forEach(function (x) {
        out.push(x.start + '–' + x.end + '  ' + (x.jam ? '[Jam ' + x.jam + '] ' : '') + x.mapel + (x.teacherName ? ' — ' + x.teacherName : '') + (x.room ? ' (' + x.room + ')' : ''));
      });
      out.push('');
    });
    return out.join('\n').trim();
  }

  Pages.jadwal = function (s) {
    UI.chrome(s);
    // Siswa dikunci ke kelasnya sendiri; hanya guru dan admin yang boleh memilih kelas.
    const locked = s.role !== 'guru' && s.role !== 'admin';
    const st = { kelas: locked ? s.kelas : '7A', hari: todayName() || 'Senin', mine: false };
    const kSel = $('#kelasSel');
    kSel.innerHTML = (locked ? [s.kelas] : DS.classes()).map((k) => '<option value="' + esc(k) + '">Kelas ' + esc(k) + '</option>').join('');
    kSel.disabled = locked;

    $('#ctrl').innerHTML = (s.role === 'guru' ? '<label class="check" style="margin:0"><input type="checkbox" id="mine"> Hanya jam mengajar saya</label>' : '') +
      '<button class="btn sm" type="button" id="copyBtn">' + icon('copy') + 'Salin Jadwal</button>';
    $('#days').innerHTML = DS.DAYS.map((h) => '<button type="button" role="tab" data-day="' + h + '">' + h + '</button>').join('');
    kSel.addEventListener('change', function () { if (locked) return; st.kelas = this.value; render(); });
    if ($('#mine')) $('#mine').addEventListener('change', function () { st.mine = this.checked; render(); });
    $$('#days button').forEach((b) => b.addEventListener('click', function () { st.hari = b.getAttribute('data-day'); render(); }));

    $('#copyBtn').addEventListener('click', function () {
      const only = st.mine ? s.teacherId : '';
      const dlg = UI.sheet('<h2>Salin Jadwal</h2><p class="meta" style="margin-top:4px">Jadwal disalin sebagai teks yang siap dibagikan melalui pesan.</p>' +
        '<div class="menu-list"><button class="menu-item" type="button" data-w="day">' + icon('copy') + '<span>Hari ' + esc(st.hari) + '<small>Kelas ' + esc(st.kelas) + '</small></span></button>' +
        '<button class="menu-item" type="button" data-w="week">' + icon('copy') + '<span>Satu pekan<small>Senin sampai Jumat, Kelas ' + esc(st.kelas) + '</small></span></button></div>');
      $$('[data-w]', dlg).forEach(function (b) {
        b.addEventListener('click', function () {
          const days = b.getAttribute('data-w') === 'day' ? [st.hari] : DS.DAYS;
          P.copy(scheduleText(st.kelas, days, only)).then(function (ok) {
            dlg.close();
            UI.toast(ok ? (days.length === 1 ? 'Jadwal hari ' + st.hari + ' disalin' : 'Jadwal sepekan disalin') : 'Jadwal tidak dapat disalin');
          });
        });
      });
    });

    function render() {
      if (locked) st.kelas = s.kelas;
      kSel.value = st.kelas;
      $$('#days button').forEach((b) => b.setAttribute('aria-selected', b.getAttribute('data-day') === st.hari ? 'true' : 'false'));
      let list = DS.schedule(st.kelas, st.hari);
      if (st.mine) list = list.filter((x) => x.teacherId === s.teacherId);
      const isToday = st.hari === todayName();
      const now = minutesNow();
      $('#subtitle').textContent = 'Kelas ' + st.kelas + ' · ' + DS.meta().semester;
      if (!DS.hasSchedule(st.kelas)) {
        $('#list').innerHTML = UI.empty('Jadwal kelas ' + st.kelas + ' belum tersedia', s.role === 'admin' ? 'Salin dari kelas lain atau tambahkan jam pelajaran melalui Dashboard Admin.' : 'Administrator sekolah akan menambahkannya segera.', s.role === 'admin' ? 'Buka Dashboard' : '');
        const eb = $('[data-empty-act]'); if (eb) eb.addEventListener('click', function () { navigate(href('dashboard_admin.html#jadwal')); });
        return;
      }
      if (!list.length) { $('#list').innerHTML = UI.empty(st.mine ? 'Tidak ada jam mengajar' : 'Tidak ada jadwal', st.mine ? 'Anda tidak memiliki jam mengajar di kelas ' + st.kelas + ' pada hari ' + st.hari + '.' : 'Belum ada kegiatan pada hari ' + st.hari + '.'); return; }
      $('#list').innerHTML = list.map(function (x) {
        const brk = !x.jam && !x.teacherId;
        const live = isToday && DS.toMin(x.start) <= now && now < DS.toMin(x.end);
        return '<article class="slot' + (brk ? ' break' : '') + (live ? ' now' : '') + '"><div class="time">' + x.start + '<span>' + x.end + '</span></div>' +
          '<div><h3>' + esc(x.mapel) + '</h3>' + (x.teacherName ? '<p class="meta">' + esc(x.teacherName) + '</p>' : '') + (x.room ? '<p class="meta">Ruang ' + esc(x.room) + '</p>' : '') + '</div>' +
          '<div>' + (live ? '<span class="tag navy">Berlangsung</span>' : (x.jam ? '<span class="tag">Jam ' + esc(x.jam) + '</span>' : '')) + '</div></article>';
      }).join('');
    }
    render();
    every(render, 30000);
    onData(render);
  };

  /* ---------- Tugas ---------- */
  Pages.tugas = function (s) {
    UI.chrome(s);
    const staff = s.role !== 'siswa';
    const st = { tab: 'aktif', kelas: '' };
    const canEdit = (t) => s.role === 'admin' || t.authorId === s.id;

    const tabs = s.role === 'siswa' ? [['aktif', 'Aktif'], ['selesai', 'Selesai'], ['lewat', 'Terlewat']] : s.role === 'guru' ? [['aktif', 'Aktif'], ['saya', 'Tugas saya'], ['lewat', 'Terlewat']] : [['aktif', 'Aktif'], ['lewat', 'Terlewat']];
    $('#addWrap').innerHTML = staff ? '<button class="btn" id="addBtn" type="button">' + icon('plus') + 'Tambah Tugas</button>' : '';
    $('#filters').innerHTML = staff ? '<select class="field" id="kelasFilter" aria-label="Filter kelas"><option value="">Semua kelas</option>' + classOptions(false).map((o) => '<option value="' + o.v + '">' + o.l + '</option>').join('') + '</select>' : '';
    if (staff) {
      $('#addBtn').addEventListener('click', function () { Forms.task(s, null); });
      $('#kelasFilter').addEventListener('change', function () { st.kelas = this.value; render(); });
    }
    if (staff && new URLSearchParams(w.location.search).get('new') === '1' && !DS.PREVIEW) Forms.task(s, null);

    function bucket(list) {
      const now = Date.now();
      const isLate = (t) => parseLocal(t.due).getTime() <= now;
      const b = { aktif: [], selesai: [], lewat: [], saya: [] };
      list.forEach(function (t) {
        if (s.role === 'siswa' && DS.isDone(s.id, t.id)) b.selesai.push(t);
        else if (isLate(t)) b.lewat.push(t);
        else b.aktif.push(t);
        if (t.authorId === s.id) b.saya.push(t);
      });
      b.lewat.reverse();
      return b;
    }

    function render() {
      let list = DS.tasks(s.role === 'siswa' ? { kelas: s.kelas } : {});
      if (st.kelas) list = list.filter((t) => t.kelas === st.kelas);
      const b = bucket(list);
      $('#tabs').innerHTML = tabs.map((t) => '<button type="button" role="tab" data-tab="' + t[0] + '" aria-selected="' + (st.tab === t[0]) + '">' + t[1] + ' (' + b[t[0]].length + ')</button>').join('');
      $$('#tabs button').forEach((x) => x.addEventListener('click', function () { st.tab = x.getAttribute('data-tab'); render(); }));
      const rows = b[st.tab] || [];
      if (!rows.length) {
        const msg = { aktif: ['Belum ada tugas aktif', staff ? 'Tekan "Tambah Tugas" untuk menerbitkan tugas baru.' : 'Tugas baru dari guru akan muncul di sini.'], selesai: ['Belum ada tugas selesai', 'Tandai tugas yang sudah Anda kerjakan agar mudah dipantau.'], lewat: ['Tidak ada tugas terlewat', 'Semua tugas masih dalam tenggat.'], saya: ['Anda belum menerbitkan tugas', 'Tugas yang Anda terbitkan akan tercantum di sini.'] }[st.tab];
        $('#list').innerHTML = UI.empty(msg[0], msg[1]);
        return;
      }
      $('#list').innerHTML = rows.map(function (t) {
        const done = s.role === 'siswa' && DS.isDone(s.id, t.id);
        const c = cdState(t.due);
        const chip = done ? '<span class="cd done">' + icon('check') + '<span>Selesai</span></span>'
          : '<span class="cd ' + c.cls + '" data-due="' + esc(t.due) + '">' + icon('timer') + '<span>' + c.text + '</span></span>';
        return '<article class="card task" data-id="' + t.id + '"><div class="task-top"><span class="tag">' + esc(t.mapel) + '</span><span class="meta">Kelas ' + esc(t.kelas) + ' · ' + esc(shortName(t.authorName)) + '</span></div>' +
          '<h3>' + esc(t.title) + '</h3>' + (t.description ? '<p class="desc">' + esc(t.description) + '</p>' : '') +
          '<p class="meta">Tenggat: ' + esc(dueText(t.due)) + '</p><div class="task-foot">' + chip +
          (s.role === 'siswa' ? '<label class="check"><input type="checkbox" data-done="' + t.id + '"' + (done ? ' checked' : '') + '> Tandai selesai</label>'
            : (canEdit(t) ? '<span class="acts"><button class="icon-btn" data-edit="' + t.id + '" aria-label="Ubah tugas">' + icon('edit') + '</button><button class="icon-btn" data-del="' + t.id + '" aria-label="Hapus tugas">' + icon('trash') + '</button></span>' : '')) + '</div></article>';
      }).join('');
      $$('[data-done]').forEach((c) => c.addEventListener('change', function () { DS.setDone(s.id, c.getAttribute('data-done'), c.checked); }));
      $$('[data-edit]').forEach((bt) => bt.addEventListener('click', function () { Forms.task(s, DS.tasks().find((t) => t.id === bt.getAttribute('data-edit'))); }));
      $$('[data-del]').forEach((bt) => bt.addEventListener('click', function () {
        const id = bt.getAttribute('data-del');
        UI.confirm({ title: 'Hapus tugas ini?', text: 'Tugas akan hilang dari daftar seluruh siswa kelas terkait.', ok: 'Hapus', danger: true }).then(function (yes) { if (yes) act(DS.deleteTask(id), 'Tugas dihapus'); });
      }));
    }

    onTick(function () {
      let crossed = false;
      $$('.cd[data-due]').forEach(function (el) {
        const c = cdState(el.getAttribute('data-due'));
        if (c.late && !el.classList.contains('late') && st.tab === 'aktif') crossed = true;
        el.className = 'cd ' + c.cls;
        $('span', el).textContent = c.text;
      });
      if (crossed) render();
    });
    render();
    onData(render);
    syncReminders(s);
  };

  /* ---------- Catatan ---------- */
  Pages.catatan = function (s) {
    UI.chrome(s);
    const st = { date: ymd(new Date()), all: false };
    const shift = (n) => { const dt = parseLocal(st.date); dt.setDate(dt.getDate() + n); st.date = ymd(dt); st.all = false; render(); };

    $('#datebar').innerHTML = '<button class="icon-btn" id="prev" aria-label="Hari sebelumnya">' + icon('left') + '</button><input class="field" type="date" id="dateIn" aria-label="Pilih tanggal"><button class="icon-btn" id="next" aria-label="Hari berikutnya">' + icon('right') + '</button>';
    $('#prev').addEventListener('click', () => shift(-1));
    $('#next').addEventListener('click', () => shift(1));
    $('#dateIn').addEventListener('change', function () { if (this.value) { st.date = this.value; st.all = false; render(); } });
    $('#todayBtn').addEventListener('click', function () { st.date = ymd(new Date()); st.all = false; render(); });
    $('#allBtn').addEventListener('click', function () { st.all = !st.all; render(); });
    $('#addBtn').innerHTML = icon('plus') + 'Tambah Catatan';
    $('#addBtn').addEventListener('click', () => form(null));

    function form(note) {
      UI.form({
        title: note ? 'Ubah Catatan' : 'Catatan Baru',
        fields: [
          { name: 'date', label: 'Tanggal', type: 'date', value: note ? note.date : st.date, required: true },
          { name: 'title', label: 'Judul (opsional)', value: note ? note.title : '', maxlength: 70 },
          { name: 'body', label: 'Isi catatan', type: 'textarea', value: note ? note.body : '', required: true, maxlength: 1000 }
        ],
        onSubmit: function (v) {
          return (note ? DS.updateNote(s.id, note.id, v) : DS.addNote(s.id, v)).then(function () {
            st.date = v.date; st.all = false;
            UI.toast(note ? 'Catatan diperbarui' : 'Catatan disimpan');
            render();
            return '';
          });
        }
      });
    }

    function render() {
      $('#dateIn').value = st.date;
      $('#allBtn').setAttribute('aria-pressed', st.all ? 'true' : 'false');
      $('#allBtn').classList.toggle('on', st.all);
      const notes = DS.notes(s.id, st.all ? '' : st.date);
      $('#heading').textContent = st.all ? 'Semua catatan' : longDate(parseLocal(st.date));
      if (!notes.length) {
        $('#list').innerHTML = UI.empty(st.all ? 'Belum ada catatan' : 'Tidak ada catatan di tanggal ini', 'Catat tugas, ide, atau hal penting. Catatan terlihat oleh semua pengguna akun kelas ini.', 'Tulis catatan');
        $('[data-empty-act]').addEventListener('click', () => form(null));
        return;
      }
      $('#list').innerHTML = notes.map(function (n) {
        return '<article class="card note"><h3>' + esc(n.title || 'Tanpa judul') + '</h3><p>' + esc(n.body) + '</p><div class="foot"><span class="meta">' + esc(dayMonth(parseLocal(n.date))) + '</span><span class="acts">' +
          '<button class="icon-btn" data-edit="' + n.id + '" aria-label="Ubah catatan">' + icon('edit') + '</button><button class="icon-btn" data-del="' + n.id + '" aria-label="Hapus catatan">' + icon('trash') + '</button></span></div></article>';
      }).join('');
      $$('[data-edit]').forEach((b) => b.addEventListener('click', () => form(DS.notes(s.id).find((n) => n.id === b.getAttribute('data-edit')))));
      $$('[data-del]').forEach((b) => b.addEventListener('click', function () {
        UI.confirm({ title: 'Hapus catatan ini?', text: 'Catatan yang dihapus tidak dapat dipulihkan.', ok: 'Hapus', danger: true }).then(function (yes) { if (yes) act(DS.deleteNote(s.id, b.getAttribute('data-del')), 'Catatan dihapus'); });
      }));
    }
    render();
    onData(render);
  };

  /* ---------- Kalender ---------- */
  function dayInfo(s, key) {
    const hol = HOLIDAYS[key.slice(5)] || '';
    const events = DS.events().filter((e) => relevantEvent(s, e) && e.date <= key && key <= (e.endDate || e.date));
    const tasks = DS.tasks(s.role === 'siswa' ? { kelas: s.kelas } : {}).filter((t) => t.due.slice(0, 10) === key);
    return { holiday: hol, events: events, tasks: tasks };
  }

  Pages.kalender = function (s) {
    UI.chrome(s);
    const now = new Date();
    const st = { y: now.getFullYear(), m: now.getMonth(), sel: ymd(now) };
    $('#addWrap').innerHTML = s.role === 'admin' ? '<button class="btn sm" id="addEvt" type="button">' + icon('plus') + 'Tambah Agenda</button>' : '';
    if (s.role === 'admin') $('#addEvt').addEventListener('click', () => Forms.event(null, st.sel));
    $('#todayBtn').addEventListener('click', function () { const n = new Date(); st.y = n.getFullYear(); st.m = n.getMonth(); st.sel = ymd(n); render(); });
    const go = (n) => { const dt = new Date(st.y, st.m + n, 1); st.y = dt.getFullYear(); st.m = dt.getMonth(); render(); };
    $('#prev').innerHTML = icon('left'); $('#next').innerHTML = icon('right');
    $('#prev').addEventListener('click', () => go(-1));
    $('#next').addEventListener('click', () => go(1));

    function render() {
      $('#monthTitle').textContent = MONTH_NAMES[st.m] + ' ' + st.y;
      const first = new Date(st.y, st.m, 1);
      const offset = (first.getDay() + 6) % 7;
      const total = Math.ceil((offset + new Date(st.y, st.m + 1, 0).getDate()) / 7) * 7;
      const today = ymd(new Date());
      let html = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((x) => '<div class="cal-dow">' + x + '</div>').join('');
      for (let i = 0; i < total; i++) {
        const dt = new Date(st.y, st.m, 1 - offset + i);
        const key = ymd(dt);
        const inf = dayInfo(s, key);
        const dots = (inf.holiday ? '<i></i>' : '') + (inf.tasks.length ? '<i class="t"></i>' : '') + (inf.events.length ? '<i class="e"></i>' : '');
        const cls = 'cal-day' + (dt.getMonth() !== st.m ? ' out' : '') + (key === today ? ' today' : '') + (key === st.sel ? ' sel' : '') + (inf.holiday || dt.getDay() === 0 ? ' holiday' : '');
        html += '<button type="button" class="' + cls + '" data-key="' + key + '" aria-label="' + esc(longDate(dt)) + '"><span>' + dt.getDate() + '</span><span class="dots">' + dots + '</span></button>';
      }
      $('#grid').innerHTML = html;
      $$('#grid .cal-day').forEach((b) => b.addEventListener('click', function () {
        st.sel = b.getAttribute('data-key');
        const dt = parseLocal(st.sel); st.y = dt.getFullYear(); st.m = dt.getMonth();
        render();
      }));
      renderDetail();
    }

    function renderDetail() {
      const dt = parseLocal(st.sel);
      const inf = dayInfo(s, st.sel);
      $('#detailTitle').textContent = longDate(dt);
      let html = '';
      if (inf.holiday) html += '<article class="card"><span class="tag danger">Libur nasional</span><h3 style="margin-top:8px">' + esc(inf.holiday) + '</h3></article>';
      inf.events.forEach(function (e) {
        html += '<article class="card"><div class="task-top"><span class="tag ' + (e.type === 'libur' ? 'danger' : e.type === 'ujian' ? 'warn' : 'ok') + '">' + esc(EVENT_TYPES[e.type] || 'Kegiatan') + '</span><span class="meta">' + (e.kelas === 'all' ? 'Semua kelas' : 'Kelas ' + esc(e.kelas)) + '</span></div>' +
          '<h3 style="margin-top:8px">' + esc(e.title) + '</h3><p class="meta">' + esc(dayMonth(parseLocal(e.date))) + (e.endDate ? ' – ' + esc(dayMonth(parseLocal(e.endDate))) : '') + '</p>' + (e.note ? '<p class="meta" style="margin-top:4px">' + esc(e.note) + '</p>' : '') +
          (s.role === 'admin' ? '<div class="note"><div class="foot"><span></span><span class="acts"><button class="icon-btn" data-edit="' + e.id + '" aria-label="Ubah agenda">' + icon('edit') + '</button><button class="icon-btn" data-del="' + e.id + '" aria-label="Hapus agenda">' + icon('trash') + '</button></span></div></div>' : '') + '</article>';
      });
      inf.tasks.forEach(function (t) {
        html += '<a class="card task" href="' + href('tugas.html') + '"><div class="task-top"><span class="tag">Tenggat tugas</span><span class="meta">Kelas ' + esc(t.kelas) + '</span></div><h3>' + esc(t.mapel + ': ' + t.title) + '</h3><p class="meta">Dikumpulkan sebelum pukul ' + esc(t.due.slice(11)) + '</p></a>';
      });
      $('#detail').innerHTML = html || UI.empty('Tidak ada agenda', 'Tidak ada kegiatan, libur, atau tenggat tugas pada tanggal ini.');
      $$('#detail [data-edit]').forEach((b) => b.addEventListener('click', () => Forms.event(DS.events().find((e) => e.id === b.getAttribute('data-edit')), '', null)));
      $$('#detail [data-del]').forEach((b) => b.addEventListener('click', function () {
        UI.confirm({ title: 'Hapus agenda ini?', text: 'Agenda akan hilang dari kalender seluruh pengguna.', ok: 'Hapus', danger: true }).then(function (yes) { if (yes) act(DS.deleteEvent(b.getAttribute('data-del')), 'Agenda dihapus'); });
      }));
    }
    render();
    onData(render);
  };

  /* ---------- Dashboard Admin ---------- */
  Pages.dashboard_admin = function (s) {
    UI.chrome(s, true);
    const TABS = [['guru', 'Guru'], ['jadwal', 'Manajemen Jadwal'], ['kalender', 'Kalender'], ['tugas', 'Tugas']];
    const st = { tab: TABS.some((t) => '#' + t[0] === w.location.hash) ? w.location.hash.slice(1) : 'guru', q: '', kelas: '7A', hari: 'Senin', taskKelas: '' };

    $('#tabs').innerHTML = TABS.map((t) => '<button type="button" role="tab" data-tab="' + t[0] + '">' + t[1] + '</button>').join('');
    $$('#tabs button').forEach((b) => b.addEventListener('click', function () { st.tab = b.getAttribute('data-tab'); w.history.replaceState(null, '', '#' + st.tab); render(); }));

    function summary() {
      const act = DS.tasks().filter((t) => parseLocal(t.due).getTime() > Date.now()).length;
      $('#summary').innerHTML = [[DS.teachers().length, 'Guru'], [DS.classes().length, 'Kelas'], [act, 'Tugas aktif'], [DS.events().length, 'Agenda']].map((x) => '<div class="stat"><b>' + x[0] + '</b><span>' + x[1] + '</span></div>').join('');
      $('#summary').style.gridTemplateColumns = 'repeat(4,1fr)';
    }

    // Kontrol statis di dashboard_admin.html cukup diikat sekali.
    const sw = $('#siteSwitch');
    const showStatus = function (active) {
      sw.checked = active;
      sw.disabled = false;
      $('#siteState').textContent = active ? 'ON: website dapat diakses semua pengguna.' : 'OFF: mode pemeliharaan, hanya admin yang dapat masuk.';
    };
    pageUnsubs.push(DS.watchStatus(showStatus));
    sw.addEventListener('change', function () {
      const next = sw.checked;
      const ask = next ? Promise.resolve(true) : UI.confirm({ title: 'Matikan website?', text: 'Siswa dan guru akan dialihkan ke halaman pemeliharaan.', ok: 'Matikan', danger: true });
      ask.then(function (yes) {
        if (!yes) { sw.checked = true; return; }
        DS.setActive(next).catch(function () { sw.checked = !next; UI.toast('Gagal mengubah status'); });
      });
    });
    $('#jmKelas').innerHTML = DS.classes().map((k) => '<option value="' + k + '">Kelas ' + k + '</option>').join('');
    $('#jmHari').innerHTML = DS.DAYS.map((h) => '<option value="' + h + '">' + h + '</option>').join('');
    $('#jmKelas').addEventListener('change', function () { st.kelas = this.value; panelJadwal(); });
    $('#jmHari').addEventListener('change', function () { st.hari = this.value; panelJadwal(); });

    function panelGuru() {
      const q = st.q.toLowerCase();
      const list = DS.teachers().filter((t) => !q || (t.name + ' ' + t.subject + ' ' + t.username + ' ' + (t.email || '')).toLowerCase().indexOf(q) >= 0);
      $('#panel').innerHTML = '<div class="guru-grid"><section><div class="panel-head"><input class="field" id="q" type="search" placeholder="Cari nama, mapel, atau username" value="' + esc(st.q) + '" style="flex:1;min-width:180px"><button class="btn sm" id="addT" type="button">' + icon('plus') + 'Tambah Guru</button></div>' +
        (list.length ? '<table class="ttable"><thead><tr><th>Nama</th><th>Mapel / Username</th><th>Email</th><th>Aksi</th></tr></thead><tbody>' + list.map((t) =>
          '<tr><td class="t-name" title="' + esc(t.name) + '">' + esc(t.name) + '</td><td class="t-sub" title="' + esc(t.subject + ' · ' + t.username) + '">' + esc(t.subject) + ' · ' + esc(t.username) + '</td><td class="t-mail' + (t.email ? '' : ' empty-mail') + '" title="' + esc(t.email || '') + '">' + esc(t.email || '–') + '</td><td class="t-acts"><div>' +
          '<button class="btn sm soft" data-edit="' + t.id + '" type="button">Ubah</button><button class="btn sm ghost" data-del="' + t.id + '" type="button">Hapus</button></div></td></tr>').join('') + '</tbody></table>'
          : UI.empty('Guru tidak ditemukan', 'Coba kata kunci lain atau tambahkan guru baru.')) + '</section>' +
        '<aside class="card"><h3>Password Akun</h3><p class="meta" style="margin-top:4px">Password dikelola Firebase Auth. Ganti lewat skrip admin <code>tools/set-password.mjs</code>.</p></aside></div>';
      const qi = $('#q');
      qi.addEventListener('input', function () { st.q = qi.value; const pos = qi.selectionStart; panelGuru(); const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos); });
      $('#addT').addEventListener('click', function () {
        UI.form({
          title: 'Tambah Guru', intro: 'Username dibuat otomatis dari nama bila dikosongkan. Password acak dibuat setelah disimpan.', submit: 'Simpan Guru',
          fields: [{ name: 'name', label: 'Nama lengkap dan gelar', required: true, maxlength: 70 }, { name: 'subject', label: 'Mata pelajaran', required: true, maxlength: 40 }, { name: 'username', label: 'Username (opsional)', mono: true, maxlength: 32 }, { name: 'email', label: 'Email (opsional)', type: 'email', maxlength: 80 }],
          onSubmit: function (v) {
            return DS.addTeacher(v).then(function (r) {
              w.setTimeout(function () { UI.secret({ title: 'Guru ditambahkan', text: 'Simpan kredensial ini. Password tidak dapat dilihat lagi setelah jendela ditutup.', items: [{ label: 'Username', value: r.username }, { label: 'Password', value: r.password }] }); }, 0);
              return '';
            });
          }
        });
      });
      $$('#panel [data-edit]').forEach((b) => b.addEventListener('click', function () {
        const t = DS.teacher(b.getAttribute('data-edit'));
        UI.form({
          title: 'Ubah Data Guru', submit: 'Simpan Perubahan',
          fields: [{ name: 'name', label: 'Nama lengkap dan gelar', value: t.name, required: true, maxlength: 70 }, { name: 'subject', label: 'Mata pelajaran', value: t.subject, required: true, maxlength: 40 }, { name: 'email', label: 'Email (opsional)', type: 'email', value: t.email || '', maxlength: 80 }],
          onSubmit: function (v) { return DS.updateTeacher(t.id, v).then(function () { UI.toast('Data guru diperbarui'); return ''; }); }
        });
      }));
      $$('#panel [data-del]').forEach((b) => b.addEventListener('click', function () {
        const t = DS.teacher(b.getAttribute('data-del'));
        UI.confirm({ title: 'Hapus ' + shortName(t.name) + '?', text: 'Akses guru ini akan dicabut. Jam pelajaran yang diampu tetap ada tanpa nama guru.', ok: 'Hapus Guru', danger: true }).then(function (yes) { if (yes) act(DS.deleteTeacher(t.id), 'Guru dihapus'); });
      }));
    }

    function panelJadwal() {
      const list = DS.schedule(st.kelas, st.hari);
      $('#jmRows').innerHTML = (list.length ? list.map((x) => '<div class="row"><div class="main"><b>' + x.start + '–' + x.end + ' · ' + esc(x.mapel) + '</b><span class="meta">' + (x.jam ? 'Jam ke-' + esc(x.jam) : 'Non-pelajaran') + (x.teacherName ? ' · ' + esc(x.teacherName) : '') + (x.room ? ' · Ruang ' + esc(x.room) : '') + '</span></div><div class="acts"><button class="icon-btn" data-edit="' + x.id + '" aria-label="Ubah">' + icon('edit') + '</button><button class="icon-btn" data-del="' + x.id + '" aria-label="Hapus">' + icon('trash') + '</button></div></div>').join('')
          : UI.empty('Belum ada jadwal', 'Kelas ' + st.kelas + ' hari ' + st.hari + ' belum memiliki kegiatan. Tambahkan jam atau salin dari kelas lain.'));
      $('#jmKelas').value = st.kelas;
      $('#jmHari').value = st.hari;
      $$('#jmRows [data-edit]').forEach((b) => b.addEventListener('click', () => Forms.slot(st.kelas, st.hari, list.find((x) => x.id === b.getAttribute('data-edit')))));
      $$('#jmRows [data-del]').forEach((b) => b.addEventListener('click', function () {
        UI.confirm({ title: 'Hapus jam ini?', text: 'Jadwal kelas ' + st.kelas + ' akan diperbarui.', ok: 'Hapus', danger: true }).then(function (yes) { if (yes) act(DS.deleteSlot(st.kelas, b.getAttribute('data-del')), 'Jadwal dihapus'); });
      }));
      $('#copyS').onclick = function () {
        const src = DS.classes().filter((k) => k !== st.kelas && DS.hasSchedule(k));
        if (!src.length) { UI.toast('Belum ada kelas lain yang memiliki jadwal'); return; }
        UI.form({
          title: 'Salin Jadwal ke Kelas ' + st.kelas, intro: DS.hasSchedule(st.kelas) ? 'Peringatan: seluruh jadwal kelas ' + st.kelas + ' saat ini akan diganti.' : 'Seluruh jadwal Senin sampai Jumat akan disalin.', submit: 'Salin Jadwal',
          fields: [{ name: 'from', label: 'Kelas sumber', type: 'select', options: src.map((k) => ({ v: k, l: 'Kelas ' + k })), value: src[0] }],
          onSubmit: function (v) { return DS.copySchedule(v.from, st.kelas).then(function (n) { UI.toast(n + ' kegiatan disalin dari kelas ' + v.from); return ''; }); }
        });
      };
      $('#addS').onclick = () => Forms.slot(st.kelas, st.hari, null);
    }

    function panelKalender() {
      const list = DS.events();
      $('#panel').innerHTML = '<div class="panel-head"><h2>Agenda sekolah</h2><button class="btn sm" id="addE" type="button">' + icon('plus') + 'Tambah Agenda</button></div><div class="rows">' +
        (list.length ? list.map((e) => '<div class="row"><div class="main"><b>' + esc(e.title) + '</b><span class="meta">' + esc(dayMonth(parseLocal(e.date))) + (e.endDate ? ' – ' + esc(dayMonth(parseLocal(e.endDate))) : '') + ' · ' + esc(EVENT_TYPES[e.type] || 'Kegiatan') + ' · ' + (e.kelas === 'all' ? 'Semua kelas' : 'Kelas ' + esc(e.kelas)) + '</span></div><div class="acts"><button class="icon-btn" data-edit="' + e.id + '" aria-label="Ubah">' + icon('edit') + '</button><button class="icon-btn" data-del="' + e.id + '" aria-label="Hapus">' + icon('trash') + '</button></div></div>').join('')
          : UI.empty('Belum ada agenda', 'Tambahkan ujian, libur sekolah, atau kegiatan agar tampil di kalender seluruh pengguna.')) + '</div>';
      $('#addE').addEventListener('click', () => Forms.event(null, '', null));
      $$('#panel [data-edit]').forEach((b) => b.addEventListener('click', () => Forms.event(list.find((e) => e.id === b.getAttribute('data-edit')), '', null)));
      $$('#panel [data-del]').forEach((b) => b.addEventListener('click', function () {
        UI.confirm({ title: 'Hapus agenda ini?', text: 'Agenda akan hilang dari kalender seluruh pengguna.', ok: 'Hapus', danger: true }).then(function (yes) { if (yes) act(DS.deleteEvent(b.getAttribute('data-del')), 'Agenda dihapus'); });
      }));
    }

    function panelTugas() {
      const list = DS.tasks(st.taskKelas ? { kelas: st.taskKelas } : {}).reverse();
      $('#panel').innerHTML = '<div class="toolbar"><select class="field" id="tK" aria-label="Filter kelas"><option value="">Semua kelas</option>' + classOptions(false).map((o) => '<option value="' + o.v + '">' + o.l + '</option>').join('') + '</select>' +
        '<button class="btn sm" id="addK" type="button">' + icon('plus') + 'Tambah Tugas</button></div><div class="rows">' +
        (list.length ? list.map((t) => '<div class="row"><div class="main"><b>' + esc(t.title) + '</b><span class="meta">' + esc(t.mapel) + ' · Kelas ' + esc(t.kelas) + ' · ' + esc(dueText(t.due)) + ' · ' + esc(shortName(t.authorName)) + '</span></div><div class="acts"><button class="icon-btn" data-edit="' + t.id + '" aria-label="Ubah">' + icon('edit') + '</button><button class="icon-btn" data-del="' + t.id + '" aria-label="Hapus">' + icon('trash') + '</button></div></div>').join('')
          : UI.empty('Belum ada tugas', 'Tugas yang diterbitkan guru dan admin akan tercantum di sini.')) + '</div>';
      $('#tK').value = st.taskKelas;
      $('#tK').addEventListener('change', function () { st.taskKelas = this.value; panelTugas(); });
      $('#addK').addEventListener('click', () => Forms.task(s, null));
      $$('#panel [data-edit]').forEach((b) => b.addEventListener('click', () => Forms.task(s, list.find((t) => t.id === b.getAttribute('data-edit')))));
      $$('#panel [data-del]').forEach((b) => b.addEventListener('click', function () {
        UI.confirm({ title: 'Hapus tugas ini?', text: 'Tugas akan hilang dari daftar siswa.', ok: 'Hapus', danger: true }).then(function (yes) { if (yes) act(DS.deleteTask(b.getAttribute('data-del')), 'Tugas dihapus'); });
      }));
    }

    function render() {
      $$('#tabs button').forEach((b) => b.setAttribute('aria-selected', b.getAttribute('data-tab') === st.tab ? 'true' : 'false'));
      summary();
      $('#jadwalManager').hidden = st.tab !== 'jadwal';
      $('#panel').hidden = st.tab === 'jadwal';
      ({ guru: panelGuru, jadwal: panelJadwal, kalender: panelKalender, tugas: panelTugas })[st.tab]();
    }
    render();
    onData(function () {
      const open = $('dialog[open]');
      if (open) { open.addEventListener('close', render, { once: true }); return; }
      render();
    });
  };

  /* ============================== Boot ============================== */
  /* ============================== Navigasi Fetch & Swap ============================== */
  const APP_PAGES = ['index', 'jadwal', 'tugas', 'catatan', 'kalender', 'dashboard_admin'];
  const htmlCache = new Map();
  let navSeq = 0;
  let shownPath = w.location.pathname + w.location.search;

  const pageOf = (url) => (url.pathname.split('/').pop() || 'index.html').replace(/\.html$/, '');

  function loadPage(name) {
    if (!htmlCache.has(name)) {
      const req = fetch(name + '.html').then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      });
      req.catch(function () { htmlCache.delete(name); });
      htmlCache.set(name, req);
    }
    return htmlCache.get(name);
  }

  function markNav(name) {
    const active = name === 'catatan' || name === 'dashboard_admin' ? 'more' : name;
    $$('#nav .nav-i').forEach(function (el) {
      const id = el.getAttribute('data-nav');
      // Dashboard punya tautan sendiri di sidebar; di HP tetap menandai "Lainnya".
      const on = id === active || id === name;
      el.classList.toggle('on', on);
      if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
  }

  function allowed(name, s) {
    return !(name === 'catatan' && s.role !== 'siswa') && !(name === 'dashboard_admin' && s.role !== 'admin');
  }

  function navigate(target, opts) {
    const push = !opts || opts.push !== false;
    const url = new URL(target, w.location.href);
    let name = pageOf(url);
    const s = DS.user();
    if (!s || APP_PAGES.indexOf(name) < 0 || !$('#app-content')) { w.location.assign(url.href); return; }
    if (!allowed(name, s)) { name = 'index'; url.href = new URL(href('index.html'), w.location.href).href; }
    const seq = ++navSeq;
    $$('dialog[open]').forEach(function (x) { x.close(); });
    markNav(name);
    loadPage(name).then(function (text) {
      if (seq !== navSeq) return; // klik yang lebih baru menang
      const doc = new DOMParser().parseFromString(text, 'text/html');
      const next = doc.querySelector('main#app-content');
      if (!next) throw new Error('Konten tidak ditemukan');
      disposePage();
      if (push && url.href !== w.location.href) w.history.pushState(null, '', url.href);
      shownPath = w.location.pathname + w.location.search;
      $('#app-content').replaceWith(d.importNode(next, true));
      PAGE = name;
      d.documentElement.setAttribute('data-page', name);
      d.title = doc.title;
      if (push) w.scrollTo(0, 0);
      Pages[name](s);
    }).catch(function () {
      if (seq === navSeq) w.location.assign(url.href); // cadangan: muat penuh
    });
  }

  function initRouter() {
    d.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a || a.target || a.hasAttribute('download')) return;
      const url = new URL(a.href, w.location.href);
      if (url.origin !== w.location.origin || APP_PAGES.indexOf(pageOf(url)) < 0) return;
      e.preventDefault();
      if (url.href === w.location.href) { $$('dialog[open]').forEach(function (x) { x.close(); }); return; }
      navigate(url.href);
    });
    w.addEventListener('popstate', function () {
      if (w.location.pathname + w.location.search === shownPath && pageOf(w.location) !== 'dashboard_admin') return;
      navigate(w.location.href, { push: false });
    });
    onIdle(function () { ['index', 'jadwal', 'tugas', 'kalender'].forEach(function (n) { loadPage(n).catch(function () {}); }); });
  }

  const onIdle = (fn) => (w.requestIdleCallback ? w.requestIdleCallback(fn) : w.setTimeout(fn, 300));

  /* Setelah login: pengguna non-admin ditahan bila website OFF. */
  function enter() {
    const u = DS.user();
    return DS.isActive().then(function (active) {
      w.location.replace(!active && u.role !== 'admin' ? 'maintenance.html' : 'index.html');
    });
  }

  function boot() {
    if (!Pages[PAGE]) return;
    P.initBack({ handler: handleBack, home: 'index.html', onExitHint: UI.toast });
    DS.currentUser().then(function (s) {
      if (PAGE === 'login') {
        if (s) return enter();
        Pages.login();
        return;
      }
      if (!s) { w.location.replace('login.html'); return; }
      return DS.isActive().then(function (active) {
        if (!active && s.role !== 'admin') { w.location.replace('maintenance.html'); return; }
        return DS.start().then(function () {
          if (!allowed(PAGE, s)) { w.location.replace('index.html'); return; }
          bindLive(s);
          DS.onChange(function (ev) { dataFns.slice().forEach(function (f) { f(ev); }); });
          initRouter();
          Pages[PAGE](s);
        });
      });
    }).catch(function (e) {
      if (PAGE === 'login') { Pages.login(); $('#error').textContent = e.message; return; }
      UI.fatal('Periksa koneksi internet dan konfigurasi Firebase. Rincian: ' + (e && e.message ? e.message : e));
    });
  }

  w.App = { UI: UI, href: href, esc: esc, cdState: cdState };
  boot();
})(window, document);

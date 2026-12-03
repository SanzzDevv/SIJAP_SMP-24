/* SIJAP - data-service.js
 * Abstraksi CRUD di atas LocalStorage (mock DB), kredensial, lockout, sesi, dan bus peristiwa.
 * Mode pratinjau (?preview=siswa|guru|admin) memakai penyimpanan memori sehingga tidak menyentuh LocalStorage.
 */
(function (w) {
  'use strict';

  const DB_KEY = 'sijap.db';
  const SES_KEY = 'sijap.session';
  const LOCK_KEY = 'sijap.lock';
  const EVT_KEY = 'sijap.evt';
  const SESSION_MS = 8 * 3600 * 1000;
  const MAX_TRIES = 3;
  const LOCK_MS = 60 * 1000;
  const ITER = 1000;
  const DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'];
  const TAB_ID = Math.random().toString(36).slice(2);

  const qs = new URLSearchParams(w.location.search);
  const PREVIEW = ['siswa', 'guru', 'admin'].indexOf(qs.get('preview')) >= 0 ? qs.get('preview') : null;

  /* ---------- penyimpanan ---------- */
  const mem = {};
  const Store = {
    get(k) {
      if (PREVIEW) return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
      try { return w.localStorage.getItem(k); } catch (e) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; }
    },
    set(k, v) {
      if (PREVIEW) { mem[k] = v; return; }
      try { w.localStorage.setItem(k, v); } catch (e) { mem[k] = v; }
    },
    remove(k) {
      if (PREVIEW) { delete mem[k]; return; }
      try { w.localStorage.removeItem(k); } catch (e) { delete mem[k]; }
    }
  };

  /* ---------- SHA-256 murni JS (sinkron, berjalan di semua WebView) ---------- */
  const PRIMES = (function () {
    const p = [];
    for (let n = 2; p.length < 64; n++) {
      let ok = true;
      for (let i = 0; i < p.length && p[i] * p[i] <= n; i++) if (n % p[i] === 0) { ok = false; break; }
      if (ok) p.push(n);
    }
    return p;
  })();
  const K = PRIMES.map((p) => Math.floor((Math.cbrt(p) % 1) * 4294967296) | 0);
  const H0 = PRIMES.slice(0, 8).map((p) => Math.floor((Math.sqrt(p) % 1) * 4294967296) | 0);
  const ror = (x, n) => (x >>> n) | (x << (32 - n));

  function sha256(msg) {
    const s = unescape(encodeURIComponent(msg));
    const bytes = [];
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
    const bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    const hi = Math.floor(bitLen / 4294967296);
    const lo = bitLen >>> 0;
    bytes.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    const H = H0.slice();
    const wv = new Array(64);
    for (let o = 0; o < bytes.length; o += 64) {
      for (let t = 0; t < 16; t++) wv[t] = (bytes[o + 4 * t] << 24) | (bytes[o + 4 * t + 1] << 16) | (bytes[o + 4 * t + 2] << 8) | bytes[o + 4 * t + 3];
      for (let t = 16; t < 64; t++) {
        const s0 = ror(wv[t - 15], 7) ^ ror(wv[t - 15], 18) ^ (wv[t - 15] >>> 3);
        const s1 = ror(wv[t - 2], 17) ^ ror(wv[t - 2], 19) ^ (wv[t - 2] >>> 10);
        wv[t] = (wv[t - 16] + s0 + wv[t - 7] + s1) | 0;
      }
      let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let t = 0; t < 64; t++) {
        const S1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[t] + wv[t]) | 0;
        const S0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    return H.map((x) => ('00000000' + (x >>> 0).toString(16)).slice(-8)).join('');
  }

  function hashPassword(salt, pw) {
    let x = sha256(salt + ':' + pw);
    for (let i = 0; i < ITER; i++) x = sha256(x + salt + pw);
    return x;
  }

  function randomInt(max) {
    if (w.crypto && w.crypto.getRandomValues) {
      const a = new Uint32Array(1);
      const limit = Math.floor(4294967296 / max) * max;
      do { w.crypto.getRandomValues(a); } while (a[0] >= limit);
      return a[0] % max;
    }
    return Math.floor(Math.random() * max);
  }

  function randomHex(n) {
    let s = '';
    for (let i = 0; i < n; i++) s += randomInt(16).toString(16);
    return s;
  }

  /* ---------- kebijakan password ---------- */
  const POLICY_TEXT = 'Tepat 9 karakter: huruf besar, huruf kecil, angka, dan simbol.';
  const POOLS = {
    u: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
    l: 'abcdefghijkmnpqrstuvwxyz',
    n: '23456789',
    s: '!@#$%&*?'
  };

  function validatePassword(pw) {
    if (typeof pw !== 'string' || pw.length !== 9) return 'Password harus tepat 9 karakter.';
    if (!/[A-Z]/.test(pw)) return 'Password harus memuat huruf besar.';
    if (!/[a-z]/.test(pw)) return 'Password harus memuat huruf kecil.';
    if (!/[0-9]/.test(pw)) return 'Password harus memuat angka.';
    if (!/[^A-Za-z0-9]/.test(pw)) return 'Password harus memuat simbol.';
    return '';
  }

  function generatePassword() {
    const all = POOLS.u + POOLS.l + POOLS.n + POOLS.s;
    const pick = (set) => set.charAt(randomInt(set.length));
    const c = [pick(POOLS.u), pick(POOLS.l), pick(POOLS.n), pick(POOLS.s)];
    while (c.length < 9) c.push(pick(all));
    for (let i = c.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      const t = c[i]; c[i] = c[j]; c[j] = t;
    }
    return c.join('');
  }

  /* ---------- bus peristiwa ---------- */
  let channel = null;
  if (!PREVIEW && 'BroadcastChannel' in w) {
    try { channel = new w.BroadcastChannel('sijap-events'); } catch (e) { channel = null; }
  }

  function dispatch(detail) {
    w.dispatchEvent(new w.CustomEvent('sijap:' + detail.type, { detail: detail }));
    w.dispatchEvent(new w.CustomEvent('sijap:change', { detail: detail }));
  }

  function emit(type, payload) {
    const detail = { type: type, payload: payload || null, ts: Date.now(), origin: TAB_ID, remote: false };
    dispatch(detail);
    if (PREVIEW) return;
    const wire = { type: type, payload: detail.payload, ts: detail.ts, origin: TAB_ID };
    if (channel) {
      try { channel.postMessage(wire); } catch (e) { /* abaikan */ }
    } else {
      try { w.localStorage.setItem(EVT_KEY, JSON.stringify(wire)); } catch (e) { /* abaikan */ }
    }
  }

  function receive(wire) {
    if (!wire || wire.origin === TAB_ID) return;
    cache = null;
    dispatch({ type: wire.type, payload: wire.payload, ts: wire.ts, origin: wire.origin, remote: true });
  }

  if (channel) channel.onmessage = (e) => receive(e.data);
  w.addEventListener('storage', function (e) {
    if (e.key === DB_KEY) cache = null;
    if (!channel && e.key === EVT_KEY && e.newValue) {
      try { receive(JSON.parse(e.newValue)); } catch (err) { /* abaikan */ }
    }
  });

  /* ---------- basis data ---------- */
  let cache = null;
  let seedSource = null;

  const uid = (prefix) => prefix + Date.now().toString(36) + randomHex(4);

  function load() {
    if (cache) return cache;
    const raw = Store.get(DB_KEY);
    if (!raw) return null;
    try { cache = JSON.parse(raw); } catch (e) { cache = null; }
    return cache;
  }

  function save(db) {
    cache = db;
    Store.set(DB_KEY, JSON.stringify(db));
  }

  function buildDb(src, prev) {
    return {
      version: src.version,
      school: src.school,
      semester: src.semester,
      policy: src.passwordPolicy || POLICY_TEXT,
      classes: src.classes.slice(),
      // Saat upgrade, perubahan admin (guru, password, jadwal kelas lain) tidak ditimpa.
      teachers: prev && prev.teachers ? prev.teachers.concat(src.teachers.filter((t) => t.vacant && !prev.teachers.some((x) => x.id === t.id))) : src.teachers.map((t) => Object.assign({}, t)),
      accounts: (prev && prev.accounts ? prev.accounts : src.accounts).map((a) => Object.assign({}, a)),
      schedule: (prev && prev.schedule ? prev.schedule : []).concat(src.schedule.filter((s) => !(prev && prev.schedule && prev.schedule.some((x) => x.kelas === s.kelas)))).map((s) => Object.assign({}, s)),
      tasks: prev && prev.tasks ? prev.tasks : [],
      notes: prev && prev.notes ? prev.notes : [],
      events: prev && prev.events ? prev.events : [],
      done: prev && prev.done ? prev.done : {}
    };
  }

  function uniqueSlotIds(data) {
    const seenIds = new Set();
    data.schedule.forEach((s) => { if (seenIds.has(s.id)) s.id = uid('sc'); seenIds.add(s.id); });
    return data;
  }

  function demoContent(db) {
    const now = new Date();
    const at = (days, h, m) => {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, m);
      return fmtLocal(d);
    };
    const mk = (kelas, tid, mapel, title, description, due, ago) => {
      const t = db.teachers.find((x) => x.id === tid);
      return {
        id: uid('t'), kelas: kelas, mapel: mapel, title: title, description: description, due: due,
        authorId: 'u-' + tid, authorName: t ? t.name : '', createdAt: Date.now() - ago
      };
    };
    db.tasks = [
      mk('7A', 'g35', 'B. Indonesia', 'Menulis Teks Deskripsi Tempat Wisata', 'Tulis teks deskripsi satu tempat wisata di Jawa Barat sepanjang 150 kata. Gunakan minimal lima kata sifat dan kumpulkan dalam bentuk tulisan tangan.', at(2, 7, 40), 3600000),
      mk('7A', 'g4', 'Matematika', 'Latihan Soal Operasi Bilangan Bulat', 'Kerjakan soal nomor 1 sampai 15 pada halaman 34 buku paket. Tuliskan langkah pengerjaan secara lengkap.', at(0, 23, 59), 7200000),
      mk('7A', 'g20', 'IPA', 'Laporan Pengamatan Klasifikasi Makhluk Hidup', 'Amati lima makhluk hidup di sekitar rumah, lalu kelompokkan berdasarkan ciri-cirinya dalam bentuk tabel.', at(5, 10, 30), 86400000),
      mk('7A', 'g8', 'B. Inggris', 'Daily Activities Dialogue', 'Buat dialog singkat tentang kegiatan sehari-hari bersama teman sebangku, minimal enam kalimat per orang.', at(-1, 9, 0), 172800000)
    ];
    db.notes = [
      { id: uid('n'), uid: 's7A', date: fmtLocal(now).slice(0, 10), title: 'Bawa perlengkapan praktikum', body: 'Besok bawa jas praktikum, lembar kerja, dan alat tulis untuk pelajaran IPA.', updatedAt: Date.now() - 600000 }
    ];
    const iso = (days) => fmtLocal(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)).slice(0, 10);
    db.events = [
      { id: uid('e'), title: 'Asesmen Sumatif Tengah Semester', date: iso(7), endDate: iso(10), type: 'ujian', kelas: 'all', note: 'Peserta didik wajib hadir 15 menit sebelum pelajaran pertama.' },
      { id: uid('e'), title: 'Kerja Bakti Lingkungan Sekolah', date: iso(3), endDate: '', type: 'kegiatan', kelas: 'all', note: 'Seluruh kelas membersihkan area masing-masing.' }
    ];
  }

  function fmtLocal(d) {
    const p = (n) => (n < 10 ? '0' + n : '' + n);
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function fetchSource() {
    if (seedSource) return Promise.resolve(seedSource);
    return fetch('data.json', { cache: 'no-store' }).then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then((j) => { seedSource = j; return j; });
  }

  function init() {
    const existing = load();
    if (existing && !PREVIEW) {
      // Versi data baru memerlukan seed ulang, namun konten pengguna dipertahankan.
      return fetchSource().then((src) => {
        if (existing.version !== src.version) save(uniqueSlotIds(buildDb(src, existing)));
        return api;
      }).catch(() => api);
    }
    return fetchSource().then((src) => {
      const db = buildDb(src, null);
      if (PREVIEW) demoContent(db);
      save(db);
      return api;
    });
  }

  function db() {
    const d = load();
    if (!d) throw new Error('Basis data belum siap.');
    return d;
  }

  /* ---------- akun & autentikasi ---------- */
  function publicUser(a) {
    if (!a) return null;
    const t = a.teacherId ? db().teachers.find((x) => x.id === a.teacherId) : null;
    return {
      id: a.id, role: a.role, name: a.name, username: a.username || '', kelas: a.kelas || '',
      teacherId: a.teacherId || '', subject: t ? t.subject : ''
    };
  }

  function authenticate(mode, ident, password) {
    const d = db();
    let acc = null;
    if (mode === 'siswa') {
      acc = d.accounts.find((a) => a.role === 'siswa' && a.kelas === ident) || null;
    } else {
      const u = String(ident || '').trim().toLowerCase();
      acc = d.accounts.find((a) => a.role !== 'siswa' && (a.username || '').toLowerCase() === u) || null;
    }
    const salt = acc ? acc.salt : 'da7a0000decoy000';
    const h = hashPassword(salt, String(password || ''));
    return acc && h === acc.hash ? publicUser(acc) : null;
  }

  function passwordInUse(pw, exceptId) {
    return db().accounts.some((a) => a.id !== exceptId && hashPassword(a.salt, pw) === a.hash);
  }

  function setPassword(accountId, pw) {
    const err = validatePassword(pw);
    if (err) throw new Error(err);
    if (passwordInUse(pw, accountId)) throw new Error('Password sudah dipakai akun lain. Gunakan kombinasi yang berbeda.');
    const d = db();
    const a = d.accounts.find((x) => x.id === accountId);
    if (!a) throw new Error('Akun tidak ditemukan.');
    a.salt = randomHex(16);
    a.hash = hashPassword(a.salt, pw);
    save(d);
    return true;
  }

  /* Pemeriksaan keunikan dipecah menjadi potongan kecil agar UI tetap responsif. */
  function passwordInUseAsync(pw, exceptId) {
    const list = db().accounts.filter((a) => a.id !== exceptId);
    let i = 0;
    return new Promise(function (resolve) {
      (function step() {
        const t0 = Date.now();
        while (i < list.length && Date.now() - t0 < 12) {
          const a = list[i++];
          if (hashPassword(a.salt, pw) === a.hash) { resolve(true); return; }
        }
        if (i >= list.length) resolve(false); else w.setTimeout(step, 0);
      })();
    });
  }

  function uniquePasswordAsync() {
    const pw = generatePassword();
    return passwordInUseAsync(pw, null).then((used) => (used ? uniquePasswordAsync() : pw));
  }

  /* isCancelled(): true bila pengguna menutup dialog sebelum pemeriksaan selesai. */
  function setPasswordAsync(accountId, pw, isCancelled) {
    const err = validatePassword(pw);
    if (err) return Promise.reject(new Error(err));
    return passwordInUseAsync(pw, accountId).then(function (used) {
      if (isCancelled && isCancelled()) return false;
      if (used) throw new Error('Password sudah dipakai akun lain. Gunakan kombinasi yang berbeda.');
      const d = db();
      const a = d.accounts.find((x) => x.id === accountId);
      if (!a) throw new Error('Akun tidak ditemukan.');
      a.salt = randomHex(16);
      a.hash = hashPassword(a.salt, pw);
      save(d);
      return true;
    });
  }

  function uniquePassword() {
    let pw;
    do { pw = generatePassword(); } while (passwordInUse(pw, null));
    return pw;
  }

  /* ---------- lockout ---------- */
  const lock = {
    read() {
      try { return JSON.parse(Store.get(LOCK_KEY)) || { fails: 0, until: 0 }; } catch (e) { return { fails: 0, until: 0 }; }
    },
    status() {
      const s = lock.read();
      const left = Math.max(0, s.until - Date.now());
      if (s.until && left === 0) { Store.remove(LOCK_KEY); return { locked: false, left: 0, remaining: MAX_TRIES }; }
      return { locked: left > 0, left: left, remaining: Math.max(0, MAX_TRIES - s.fails) };
    },
    fail() {
      const s = lock.read();
      s.fails = (s.fails || 0) + 1;
      if (s.fails >= MAX_TRIES) { s.until = Date.now() + LOCK_MS; s.fails = 0; }
      Store.set(LOCK_KEY, JSON.stringify(s));
      return lock.status();
    },
    reset() { Store.remove(LOCK_KEY); }
  };

  /* ---------- sesi ---------- */
  const session = {
    get() {
      if (PREVIEW) {
        const d = db();
        const acc = PREVIEW === 'admin' ? d.accounts.find((a) => a.role === 'admin')
          : PREVIEW === 'guru' ? d.accounts.find((a) => a.teacherId === 'g37')
            : d.accounts.find((a) => a.role === 'siswa' && a.kelas === '7A');
        return publicUser(acc);
      }
      try {
        const s = JSON.parse(Store.get(SES_KEY));
        if (!s || !s.exp || s.exp < Date.now()) { Store.remove(SES_KEY); return null; }
        const acc = db().accounts.find((a) => a.id === s.id);
        return acc ? publicUser(acc) : null;
      } catch (e) { return null; }
    },
    set(user) { Store.set(SES_KEY, JSON.stringify({ id: user.id, exp: Date.now() + SESSION_MS })); },
    clear() { Store.remove(SES_KEY); }
  };

  /* ---------- guru ---------- */
  function usernameTaken(u, exceptId) {
    const x = String(u).trim().toLowerCase();
    return db().accounts.some((a) => a.id !== exceptId && (a.username || '').toLowerCase() === x);
  }

  function slug(name) {
    return name.split(',')[0].toLowerCase().replace(/^(drs|dr|ir|hj|h)\.\s*/, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  }

  function listTeachers() {
    const d = db();
    return d.teachers.filter((t) => !t.vacant).map((t) => {
      const a = d.accounts.find((x) => x.teacherId === t.id);
      return Object.assign({}, t, { username: a ? a.username : '', accountId: a ? a.id : '' });
    }).sort((x, y) => x.name.localeCompare(y.name, 'id'));
  }

  function getTeacher(id) { return db().teachers.find((t) => t.id === id) || null; }

  function cleanEmail(v) {
    const e = String(v || '').trim();
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error('Format email tidak valid.');
    return e;
  }

  function addTeacher(p) {
    const d = db();
    const name = p.name.trim();
    const username = (p.username || slug(name)).trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,32}$/.test(username)) throw new Error('Username 3-32 karakter: huruf kecil, angka, titik, atau garis bawah.');
    if (usernameTaken(username, null)) throw new Error('Username sudah dipakai.');
    const id = uid('g');
    const pw = uniquePassword();
    const salt = randomHex(16);
    d.teachers.push({ id: id, no: d.teachers.reduce((m, t) => Math.max(m, t.no || 0), 0) + 1, name: name, subject: p.subject.trim(), email: cleanEmail(p.email) });
    d.accounts.push({ id: 'u-' + id, role: 'guru', username: username, name: name, teacherId: id, salt: salt, hash: hashPassword(salt, pw) });
    save(d);
    emit('teacher:new', { id: id });
    return { id: id, username: username, password: pw };
  }

  function updateTeacher(id, p) {
    const d = db();
    const t = d.teachers.find((x) => x.id === id);
    const a = d.accounts.find((x) => x.teacherId === id);
    if (!t || !a) throw new Error('Data guru tidak ditemukan.');
    const username = (p.username || a.username).trim().toLowerCase();
    if (!/^[a-z0-9_.]{3,32}$/.test(username)) throw new Error('Username 3-32 karakter: huruf kecil, angka, titik, atau garis bawah.');
    if (usernameTaken(username, a.id)) throw new Error('Username sudah dipakai.');
    const email = cleanEmail(p.email);
    t.name = p.name.trim(); t.subject = p.subject.trim(); t.email = email;
    a.name = t.name; a.username = username;
    save(d);
    emit('teacher:update', { id: id });
  }

  function deleteTeacher(id) {
    const d = db();
    d.teachers = d.teachers.filter((t) => t.id !== id);
    d.accounts = d.accounts.filter((a) => a.teacherId !== id);
    d.schedule.forEach((s) => { if (s.teacherId === id) s.teacherId = ''; });
    save(d);
    emit('teacher:delete', { id: id });
  }

  /* ---------- jadwal ---------- */
  const toMin = (hm) => { const p = String(hm).split(':'); return (+p[0]) * 60 + (+p[1]); };

  function scheduleFor(kelas, hari) {
    const d = db();
    return d.schedule
      .filter((s) => s.kelas === kelas && (!hari || s.hari === hari))
      .map((s) => {
        const t = s.teacherId ? d.teachers.find((x) => x.id === s.teacherId) : null;
        return Object.assign({}, s, { teacherName: t ? t.name : '' });
      })
      .sort((a, b) => toMin(a.start) - toMin(b.start));
  }

  function hasSchedule(kelas) { return db().schedule.some((s) => s.kelas === kelas); }

  function validateSlot(p) {
    if (!/^\d{2}:\d{2}$/.test(p.start) || !/^\d{2}:\d{2}$/.test(p.end)) throw new Error('Isi jam mulai dan jam selesai.');
    if (toMin(p.end) <= toMin(p.start)) throw new Error('Jam selesai harus setelah jam mulai.');
    if (!p.mapel || !p.mapel.trim()) throw new Error('Isi nama pelajaran atau kegiatan.');
  }

  function addSlot(p) {
    validateSlot(p);
    const d = db();
    const s = { id: uid('sc'), kelas: p.kelas, hari: p.hari, jam: (p.jam || '').trim(), start: p.start, end: p.end, mapel: p.mapel.trim(), teacherId: p.teacherId || '', room: (p.room || '').trim() };
    d.schedule.push(s);
    save(d);
    emit('schedule:update', { kelas: p.kelas });
    return s;
  }

  function updateSlot(id, p) {
    validateSlot(p);
    const d = db();
    const s = d.schedule.find((x) => x.id === id);
    if (!s) throw new Error('Jadwal tidak ditemukan.');
    Object.assign(s, { jam: (p.jam || '').trim(), start: p.start, end: p.end, mapel: p.mapel.trim(), teacherId: p.teacherId || '', room: (p.room || '').trim() });
    save(d);
    emit('schedule:update', { kelas: s.kelas });
  }

  function deleteSlot(id) {
    const d = db();
    const s = d.schedule.find((x) => x.id === id);
    d.schedule = d.schedule.filter((x) => x.id !== id);
    save(d);
    emit('schedule:update', { kelas: s ? s.kelas : '' });
  }

  function copySchedule(from, to) {
    if (from === to) throw new Error('Pilih kelas sumber yang berbeda.');
    const d = db();
    const src = d.schedule.filter((s) => s.kelas === from);
    if (!src.length) throw new Error('Kelas sumber belum memiliki jadwal.');
    d.schedule = d.schedule.filter((s) => s.kelas !== to).concat(src.map((s) => Object.assign({}, s, { id: uid('sc'), kelas: to })));
    save(d);
    emit('schedule:update', { kelas: to });
    return src.length;
  }

  /* ---------- tugas ---------- */
  function validateTask(p) {
    if (!p.kelas) throw new Error('Pilih kelas tujuan.');
    if (!p.mapel || !p.mapel.trim()) throw new Error('Isi mata pelajaran.');
    if (!p.title || !p.title.trim()) throw new Error('Isi judul tugas.');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(p.due || '')) throw new Error('Tentukan tenggat pengumpulan.');
  }

  function listTasks(filter) {
    const f = filter || {};
    return db().tasks.filter((t) => (!f.kelas || t.kelas === f.kelas) && (!f.authorId || t.authorId === f.authorId))
      .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  }

  function addTask(p, author) {
    validateTask(p);
    const d = db();
    const t = {
      id: uid('t'), kelas: p.kelas, mapel: p.mapel.trim(), title: p.title.trim(), description: (p.description || '').trim(),
      due: p.due, authorId: author.id, authorName: author.name, createdAt: Date.now()
    };
    d.tasks.push(t);
    save(d);
    emit('task:new', { task: t });
    return t;
  }

  function updateTask(id, p) {
    validateTask(p);
    const d = db();
    const t = d.tasks.find((x) => x.id === id);
    if (!t) throw new Error('Tugas tidak ditemukan.');
    Object.assign(t, { kelas: p.kelas, mapel: p.mapel.trim(), title: p.title.trim(), description: (p.description || '').trim(), due: p.due });
    save(d);
    emit('task:update', { task: t });
    return t;
  }

  function deleteTask(id) {
    const d = db();
    d.tasks = d.tasks.filter((x) => x.id !== id);
    Object.keys(d.done).forEach((k) => { d.done[k] = d.done[k].filter((x) => x !== id); });
    save(d);
    emit('task:delete', { id: id });
  }

  function isDone(uidv, taskId) { const d = db(); return (d.done[uidv] || []).indexOf(taskId) >= 0; }

  function setDone(uidv, taskId, val) {
    const d = db();
    const list = (d.done[uidv] || []).filter((x) => x !== taskId);
    if (val) list.push(taskId);
    d.done[uidv] = list;
    save(d);
    emit('task:done', { id: taskId });
  }

  /* ---------- catatan ---------- */
  function listNotes(owner, date) {
    return db().notes.filter((n) => n.uid === owner && (!date || n.date === date)).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  function addNote(owner, p) {
    if (!p.body || !p.body.trim()) throw new Error('Isi catatan tidak boleh kosong.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) throw new Error('Pilih tanggal catatan.');
    const d = db();
    const n = { id: uid('n'), uid: owner, date: p.date, title: (p.title || '').trim(), body: p.body.trim(), updatedAt: Date.now() };
    d.notes.push(n);
    save(d);
    emit('note:change', { id: n.id });
    return n;
  }

  function updateNote(owner, id, p) {
    if (!p.body || !p.body.trim()) throw new Error('Isi catatan tidak boleh kosong.');
    const d = db();
    const n = d.notes.find((x) => x.id === id && x.uid === owner);
    if (!n) throw new Error('Catatan tidak ditemukan.');
    Object.assign(n, { date: p.date || n.date, title: (p.title || '').trim(), body: p.body.trim(), updatedAt: Date.now() });
    save(d);
    emit('note:change', { id: id });
  }

  function deleteNote(owner, id) {
    const d = db();
    d.notes = d.notes.filter((x) => !(x.id === id && x.uid === owner));
    save(d);
    emit('note:change', { id: id });
  }

  /* ---------- agenda kalender ---------- */
  function validateEvent(p) {
    if (!p.title || !p.title.trim()) throw new Error('Isi judul agenda.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) throw new Error('Pilih tanggal mulai.');
    if (p.endDate && p.endDate < p.date) throw new Error('Tanggal selesai tidak boleh sebelum tanggal mulai.');
  }

  function listEvents() { return db().events.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)); }

  function addEvent(p) {
    validateEvent(p);
    const d = db();
    const e = { id: uid('e'), title: p.title.trim(), date: p.date, endDate: p.endDate || '', type: p.type || 'kegiatan', kelas: p.kelas || 'all', note: (p.note || '').trim() };
    d.events.push(e);
    save(d);
    emit('event:new', { event: e });
    return e;
  }

  function updateEvent(id, p) {
    validateEvent(p);
    const d = db();
    const e = d.events.find((x) => x.id === id);
    if (!e) throw new Error('Agenda tidak ditemukan.');
    Object.assign(e, { title: p.title.trim(), date: p.date, endDate: p.endDate || '', type: p.type || 'kegiatan', kelas: p.kelas || 'all', note: (p.note || '').trim() });
    save(d);
    emit('event:update', { event: e });
  }

  function deleteEvent(id) {
    const d = db();
    d.events = d.events.filter((x) => x.id !== id);
    save(d);
    emit('event:delete', { id: id });
  }

  const api = {
    PREVIEW: PREVIEW,
    DAYS: DAYS,
    POLICY: POLICY_TEXT,
    MAX_TRIES: MAX_TRIES,
    init: init,
    meta() { const d = db(); return { school: d.school, semester: d.semester }; },
    classes() { return db().classes.slice(); },
    accounts() { return db().accounts.map(publicUser); },
    sha256: sha256,
    hashPassword: hashPassword,
    validatePassword: validatePassword,
    generatePassword: uniquePassword,
    passwordInUse: passwordInUse,
    authenticate: authenticate,
    setPassword: setPassword,
    setPasswordAsync: setPasswordAsync,
    generatePasswordAsync: uniquePasswordAsync,
    lock: lock,
    session: session,
    teachers: listTeachers,
    teacher: getTeacher,
    addTeacher: addTeacher,
    updateTeacher: updateTeacher,
    deleteTeacher: deleteTeacher,
    schedule: scheduleFor,
    hasSchedule: hasSchedule,
    addSlot: addSlot,
    updateSlot: updateSlot,
    deleteSlot: deleteSlot,
    copySchedule: copySchedule,
    tasks: listTasks,
    addTask: addTask,
    updateTask: updateTask,
    deleteTask: deleteTask,
    isDone: isDone,
    setDone: setDone,
    notes: listNotes,
    addNote: addNote,
    updateNote: updateNote,
    deleteNote: deleteNote,
    events: listEvents,
    addEvent: addEvent,
    updateEvent: updateEvent,
    deleteEvent: deleteEvent,
    emit: emit,
    on(type, fn) { w.addEventListener('sijap:' + type, (e) => fn(e.detail)); },
    onChange(fn) { w.addEventListener('sijap:change', (e) => fn(e.detail)); },
    fmtLocal: fmtLocal,
    toMin: toMin
  };

  w.DataService = api;
})(window);

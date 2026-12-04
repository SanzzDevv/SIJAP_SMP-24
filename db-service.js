/* SIJAP - db-service.js : CRUD Firestore + cache realtime (pembacaan sinkron, penulisan async). */
import { app, auth, db, firebaseConfig } from './firebase-config.js';
import { initializeApp, deleteApp } from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js';
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, onAuthStateChanged, signOut, inMemoryPersistence, setPersistence }
  from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js';
import { collection, doc, query, where, orderBy, limit, onSnapshot, getDoc, setDoc, addDoc, updateDoc, deleteDoc, writeBatch, runTransaction, serverTimestamp, arrayUnion }
  from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js';

export const DOMAIN = 'sijap.sch.id';
export const DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'];
export const CLASSES = ['7', '8', '9'].flatMap((g) => 'ABCDEFGHI'.split('').map((h) => g + h));
export const POLICY = 'Tepat 9 karakter: huruf besar, huruf kecil, angka, dan simbol.';
const MAX_TRIES = 3, LOCK_MS = 60000, LOCK_KEY = 'sijap.lock';
export const toEmail = (ident) => String(ident).trim().toLowerCase() + '@' + DOMAIN;

/* ---------- bus ---------- */
const bus = new EventTarget();
const emit = (type, payload) => {
  bus.dispatchEvent(new CustomEvent(type, { detail: { type, payload } }));
  if (type !== 'change') bus.dispatchEvent(new CustomEvent('change', { detail: { type, payload } }));
};
const on = (type, fn) => bus.addEventListener(type, (e) => fn(e.detail));

/* ---------- lockout (hanya UI) ---------- */
const lock = {
  read() { try { return JSON.parse(localStorage.getItem(LOCK_KEY)) || { fails: 0, until: 0 }; } catch (e) { return { fails: 0, until: 0 }; } },
  status() {
    const s = lock.read();
    const left = Math.max(0, s.until - Date.now());
    if (s.until && !left) { lock.reset(); return { locked: false, left: 0, remaining: MAX_TRIES }; }
    return { locked: left > 0, left, remaining: Math.max(0, MAX_TRIES - s.fails) };
  },
  fail() {
    const s = lock.read();
    s.fails += 1;
    if (s.fails >= MAX_TRIES) { s.until = Date.now() + LOCK_MS; s.fails = 0; }
    localStorage.setItem(LOCK_KEY, JSON.stringify(s));
    return lock.status();
  },
  reset() { localStorage.removeItem(LOCK_KEY); }
};

/* ---------- auth & status ---------- */
let user = null;
const statusRef = doc(db, 'settings', 'app_status');

async function loadProfile(fbUser) {
  const snap = await getDoc(doc(db, 'users', fbUser.uid));
  if (!snap.exists()) { await signOut(auth); throw new Error('Akun belum terdaftar di SIJAP. Hubungi administrator.'); }
  const p = snap.data();
  user = { id: fbUser.uid, role: p.role, name: p.name, username: p.username || '', kelas: p.kelas || '', teacherId: p.teacherId || '', subject: '' };
  return user;
}

/* Menunggu status auth pertama; mengembalikan profil atau null. */
const currentUser = () => new Promise((resolve, reject) => {
  const off = onAuthStateChanged(auth, (u) => { off(); if (!u) resolve(null); else loadProfile(u).then(resolve, reject); }, reject);
});

const login = async (ident, password) => loadProfile((await signInWithEmailAndPassword(auth, toEmail(ident), password)).user);
const logout = async () => { stop(); user = null; await signOut(auth); };
const onSignedOut = (fn) => onAuthStateChanged(auth, (u) => { if (!u || (user && u.uid !== user.id)) fn(); });

/* Dokumen belum ada = aktif. */
const isActive = async () => { const s = await getDoc(statusRef); return !s.exists() || s.data().isActive !== false; };
const watchStatus = (fn) => onSnapshot(statusRef, (s) => fn(!s.exists() || s.data().isActive !== false), () => {});
const setActive = (value) => setDoc(statusRef, { isActive: !!value }, { merge: true });

/* ---------- cache realtime ---------- */
const cache = { meta: {}, teachers: [], users: [], schedules: {}, tasks: [], notes: [], events: [], notifications: [] };
let unsubs = [];
function stop() { unsubs.forEach((f) => f()); unsubs = []; }

function listen(ref, apply) {
  return new Promise((resolve, reject) => {
    let first = true;
    unsubs.push(onSnapshot(ref, (snap) => {
      apply(snap, first);
      if (first) { first = false; resolve(); } else emit('change');
    }, (err) => { if (first) reject(err); else console.warn(err.code); }));
  });
}
const rows = (snap) => snap.docs.map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }));

function start() {
  stop();
  const siswa = user.role === 'siswa';
  const col = (name) => collection(db, name);
  const jobs = [
    listen(statusRef, (s) => { cache.meta = s.data() || {}; }),
    listen(col('teachers'), (s) => {
      cache.teachers = rows(s);
      const me = cache.teachers.find((t) => t.id === user.teacherId);
      user.subject = me ? me.subject : '';
    }),
    listen(siswa ? query(col('tasks'), where('kelas', '==', user.kelas)) : col('tasks'), (s) => { cache.tasks = rows(s); }),
    listen(siswa ? query(col('events'), where('kelas', 'in', [user.kelas, 'all'])) : col('events'), (s, first) => {
      cache.events = rows(s);
      if (!first) s.docChanges().filter((c) => c.type === 'added').forEach((c) => emit('event:new', { event: { ...c.doc.data(), id: c.doc.id } }));
    })
  ];
  if (siswa) {
    jobs.push(listen(doc(db, 'schedules', user.kelas), (s) => { cache.schedules[user.kelas] = s.exists() ? s.data().slots : []; }));
    jobs.push(listen(query(col('notes'), where('ownerUid', '==', user.id)), (s) => { cache.notes = rows(s); }));
    let newest = 0;
    const ms = (n) => (n.timestamp ? n.timestamp.toMillis() : 0);
    jobs.push(listen(query(col('notifications'), where('targetClass', 'in', [user.kelas, 'ALL']), orderBy('timestamp', 'desc'), limit(30)), (s, first) => {
      cache.notifications = rows(s);
      const fresh = first ? [] : s.docChanges().filter((c) => c.type === 'added')
        .map((c) => ({ ...c.doc.data({ serverTimestamps: 'estimate' }), id: c.doc.id })).filter((n) => ms(n) > newest);
      newest = Math.max(newest, ...cache.notifications.map(ms));
      fresh.forEach((n) => emit('notification:new', { notification: n }));
    }));
  } else {
    jobs.push(listen(col('schedules'), (s) => { cache.schedules = {}; s.docs.forEach((d) => { cache.schedules[d.id] = d.data().slots; }); }));
  }
  if (user.role === 'admin') jobs.push(listen(col('users'), (s) => { cache.users = rows(s); }));
  return Promise.all(jobs);
}

/* ---------- util ---------- */
const pad = (n) => String(n).padStart(2, '0');
const fmtLocal = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
const toMin = (hm) => { const [h, m] = String(hm).split(':'); return +h * 60 + +m; };
const newId = () => doc(collection(db, 'teachers')).id;
const need = (ok, msg) => { if (!ok) throw new Error(msg); };

/* ---------- guru ---------- */
const listTeachers = () => cache.teachers.filter((t) => !t.vacant).map((t) => {
  const a = cache.users.find((u) => u.teacherId === t.id);
  return { ...t, username: a ? a.username : '', accountId: a ? a.id : '' };
}).sort((a, b) => a.name.localeCompare(b.name, 'id'));
const getTeacher = (id) => cache.teachers.find((t) => t.id === id) || null;

function randomPassword() {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '!@#$%&*?'];
  const rnd = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  const out = sets.map((s) => s[rnd(s.length)]);
  const all = sets.join('');
  while (out.length < 9) out.push(all[rnd(all.length)]);
  for (let i = out.length - 1; i > 0; i--) { const j = rnd(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out.join('');
}

const cleanEmail = (v) => { const e = String(v || '').trim(); need(!e || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e), 'Format email tidak valid.'); return e; };

/* Akun dibuat lewat instance sekunder agar sesi admin tidak tergantikan. */
async function addTeacher(p) {
  const name = p.name.trim();
  const username = (p.username || name.split(',')[0].toLowerCase().replace(/^(drs|dr|ir|hj|h)\.\s*/, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')).trim().toLowerCase();
  need(/^[a-z0-9_.]{3,32}$/.test(username), 'Username 3-32 karakter: huruf kecil, angka, titik, atau garis bawah.');
  const email = cleanEmail(p.email);
  const password = randomPassword();
  const second = initializeApp(firebaseConfig, 'create-' + Date.now());
  try {
    const a2 = getAuth(second);
    await setPersistence(a2, inMemoryPersistence);
    let cred;
    try { cred = await createUserWithEmailAndPassword(a2, toEmail(username), password); }
    catch (e) { throw new Error(e.code === 'auth/email-already-in-use' ? 'Username sudah dipakai.' : 'Gagal membuat akun: ' + e.code); }
    const id = newId();
    const batch = writeBatch(db);
    batch.set(doc(db, 'teachers', id), { no: cache.teachers.reduce((m, t) => Math.max(m, t.no || 0), 0) + 1, name, subject: p.subject.trim(), email });
    batch.set(doc(db, 'users', cred.user.uid), { role: 'guru', name, username, teacherId: id });
    await batch.commit();
    return { username, password };
  } finally { await deleteApp(second); }
}

async function updateTeacher(id, p) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'teachers', id), { name: p.name.trim(), subject: p.subject.trim(), email: cleanEmail(p.email) });
  cache.users.filter((u) => u.teacherId === id).forEach((u) => batch.update(doc(db, 'users', u.id), { name: p.name.trim() }));
  await batch.commit();
}

/* Menghapus profil mencabut akses; akun Auth dihapus manual di Console. */
async function deleteTeacher(id) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'teachers', id));
  cache.users.filter((u) => u.teacherId === id).forEach((u) => batch.delete(doc(db, 'users', u.id)));
  Object.entries(cache.schedules).forEach(([k, slots]) => {
    if (slots.some((s) => s.teacherId === id)) batch.set(doc(db, 'schedules', k), { kelas: k, slots: slots.map((s) => (s.teacherId === id ? { ...s, teacherId: '' } : s)) });
  });
  await batch.commit();
}

/* ---------- jadwal: schedules/{kelas} = { kelas, slots[] } ---------- */
const scheduleFor = (kelas, hari) => (cache.schedules[kelas] || []).filter((s) => !hari || s.hari === hari)
  .map((s) => ({ ...s, kelas, teacherName: (getTeacher(s.teacherId) || {}).name || '' }))
  .sort((a, b) => toMin(a.start) - toMin(b.start));
const hasSchedule = (k) => (cache.schedules[k] || []).length > 0;

const slotData = (p) => {
  need(/^\d{2}:\d{2}$/.test(p.start) && /^\d{2}:\d{2}$/.test(p.end), 'Isi jam mulai dan jam selesai.');
  need(toMin(p.end) > toMin(p.start), 'Jam selesai harus setelah jam mulai.');
  need(p.mapel && p.mapel.trim(), 'Isi nama pelajaran atau kegiatan.');
  return { jam: (p.jam || '').trim(), start: p.start, end: p.end, mapel: p.mapel.trim(), teacherId: p.teacherId || '', room: (p.room || '').trim() };
};
const editSlots = (kelas, fn) => runTransaction(db, async (tx) => {
  const ref = doc(db, 'schedules', kelas);
  const snap = await tx.get(ref);
  tx.set(ref, { kelas, slots: fn(snap.exists() ? snap.data().slots : []) });
});
const addSlot = async (p) => { const s = { ...slotData(p), id: newId(), hari: p.hari }; await editSlots(p.kelas, (l) => l.concat(s)); };
const updateSlot = async (kelas, id, p) => { const data = slotData(p); await editSlots(kelas, (l) => l.map((s) => (s.id === id ? { ...s, ...data } : s))); };
const deleteSlot = (kelas, id) => editSlots(kelas, (l) => l.filter((s) => s.id !== id));
async function copySchedule(from, to) {
  need(from !== to, 'Pilih kelas sumber yang berbeda.');
  const src = cache.schedules[from] || [];
  need(src.length, 'Kelas sumber belum memiliki jadwal.');
  await setDoc(doc(db, 'schedules', to), { kelas: to, slots: src.map((s) => ({ ...s, id: newId() })) });
  return src.length;
}

/* ---------- tugas + notifikasi (ID sama, ditulis atomik) ---------- */
const taskData = (p) => {
  need(p.kelas, 'Pilih kelas tujuan.');
  need(p.mapel && p.mapel.trim(), 'Isi mata pelajaran.');
  need(p.title && p.title.trim(), 'Isi judul tugas.');
  need(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(p.due || ''), 'Tentukan tenggat pengumpulan.');
  return { kelas: p.kelas, mapel: p.mapel.trim(), title: p.title.trim(), description: (p.description || '').trim(), due: p.due };
};
const listTasks = (f = {}) => cache.tasks.filter((t) => (!f.kelas || t.kelas === f.kelas) && (!f.authorId || t.authorId === f.authorId))
  .sort((a, b) => a.due.localeCompare(b.due));

async function addTask(p) {
  const data = taskData(p);
  const ref = doc(collection(db, 'tasks'));
  const batch = writeBatch(db);
  batch.set(ref, { ...data, authorId: user.id, authorName: user.name, createdAt: serverTimestamp() });
  batch.set(doc(db, 'notifications', ref.id), {
    targetClass: data.kelas, title: ('Tugas baru · ' + data.mapel).slice(0, 120), message: (data.title + ' (tenggat ' + data.due.replace('T', ' ') + ')').slice(0, 300),
    timestamp: serverTimestamp(), isRead: false, authorId: user.id
  });
  await batch.commit();
}
const updateTask = async (id, p) => updateDoc(doc(db, 'tasks', id), taskData(p));
async function deleteTask(id) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'tasks', id));
  batch.delete(doc(db, 'notifications', id));
  await batch.commit();
}

/* Status "selesai" disimpan per perangkat karena satu akun dipakai satu kelas. */
const doneKey = (uid) => 'sijap.done.' + uid;
const doneList = (uid) => { try { return JSON.parse(localStorage.getItem(doneKey(uid))) || []; } catch (e) { return []; } };
const isDone = (uid, id) => doneList(uid).includes(id);
function setDone(uid, id, val) {
  const list = doneList(uid).filter((x) => x !== id);
  if (val) list.push(id);
  localStorage.setItem(doneKey(uid), JSON.stringify(list));
  emit('change');
}

/* ---------- kotak masuk ---------- */
const isUnread = (n) => (n.targetClass === 'ALL' ? !(n.readBy || []).includes(user.kelas) : !n.isRead);
const notifications = () => cache.notifications.map((n) => ({ ...n, unread: isUnread(n) }));
async function markAllRead() {
  const unread = cache.notifications.filter(isUnread);
  if (!unread.length) return;
  const batch = writeBatch(db);
  unread.forEach((n) => batch.update(doc(db, 'notifications', n.id), n.targetClass === 'ALL' ? { readBy: arrayUnion(user.kelas) } : { isRead: true }));
  await batch.commit();
}

/* ---------- catatan ---------- */
const listNotes = (owner, date) => cache.notes.filter((n) => !date || n.date === date).sort((a, b) => b.updatedAt - a.updatedAt);
const noteData = (p) => {
  need(p.body && p.body.trim(), 'Isi catatan tidak boleh kosong.');
  need(/^\d{4}-\d{2}-\d{2}$/.test(p.date || ''), 'Pilih tanggal catatan.');
  return { ownerUid: user.id, date: p.date, title: (p.title || '').trim(), body: p.body.trim(), updatedAt: Date.now() };
};
const addNote = async (owner, p) => { await addDoc(collection(db, 'notes'), noteData(p)); };
const updateNote = async (owner, id, p) => updateDoc(doc(db, 'notes', id), noteData(p));
const deleteNote = (owner, id) => deleteDoc(doc(db, 'notes', id));

/* ---------- agenda ---------- */
const eventData = (p) => {
  need(p.title && p.title.trim(), 'Isi judul agenda.');
  need(/^\d{4}-\d{2}-\d{2}$/.test(p.date || ''), 'Pilih tanggal mulai.');
  need(!p.endDate || p.endDate >= p.date, 'Tanggal selesai tidak boleh sebelum tanggal mulai.');
  return { title: p.title.trim(), date: p.date, endDate: p.endDate || '', type: p.type || 'kegiatan', kelas: p.kelas || 'all', note: (p.note || '').trim() };
};
const listEvents = () => cache.events.slice().sort((a, b) => a.date.localeCompare(b.date));
const addEvent = async (p) => { await addDoc(collection(db, 'events'), eventData(p)); };
const updateEvent = async (id, p) => updateDoc(doc(db, 'events', id), eventData(p));
const deleteEvent = (id) => deleteDoc(doc(db, 'events', id));

export const DS = {
  PREVIEW: null, DAYS, POLICY, MAX_TRIES,
  lock, login, logout, currentUser, onSignedOut, user: () => user,
  isActive, watchStatus, setActive, start, stop, on, onChange: (fn) => on('change', fn),
  meta: () => ({ school: cache.meta.school || 'SMPN 24 Bandung', semester: cache.meta.semester || '' }),
  classes: () => CLASSES.slice(),
  teachers: listTeachers, teacher: getTeacher, addTeacher, updateTeacher, deleteTeacher,
  schedule: scheduleFor, hasSchedule, addSlot, updateSlot, deleteSlot, copySchedule,
  tasks: listTasks, addTask, updateTask, deleteTask, isDone, setDone,
  notifications, markAllRead,
  notes: listNotes, addNote, updateNote, deleteNote,
  events: listEvents, addEvent, updateEvent, deleteEvent,
  fmtLocal, toMin
};

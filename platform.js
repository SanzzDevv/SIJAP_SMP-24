/* SIJAP - platform.js
 * Lapisan deteksi fitur: Tab (browser/PWA) vs App (Android via Capacitor).
 * Semua logika yang berbeda antar platform ada di sini; kode lain hanya memanggil `Platform.*`.
 */
(function (w) {
  'use strict';

  const cap = w.Capacitor;
  const isNative = !!(cap && (typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : cap.isNative));
  const plugins = (cap && cap.Plugins) || {};
  const LN = plugins.LocalNotifications || null;
  const CB = plugins.Clipboard || null;
  const AppPlugin = plugins.App || null;

  const ICON = 'icon-192.png';
  const hooks = { back: null, exitHint: null };
  let lastBackAt = 0;

  /* ---------- util ---------- */
  function hash32(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return (Math.abs(h) % 2147483000) + 1;
  }

  function webSupported() {
    return typeof w.Notification !== 'undefined';
  }

  /* ---------- notifikasi ---------- */
  function permission() {
    if (isNative && LN) {
      return LN.checkPermissions()
        .then((r) => (r.display === 'granted' ? 'granted' : r.display === 'denied' ? 'denied' : 'default'))
        .catch(() => 'default');
    }
    if (!webSupported()) return Promise.resolve('unsupported');
    return Promise.resolve(w.Notification.permission);
  }

  function requestNotificationPermission() {
    if (isNative && LN) {
      return LN.requestPermissions()
        .then((r) => (r.display === 'granted' ? 'granted' : 'denied'))
        .catch(() => 'denied');
    }
    if (!webSupported()) return Promise.resolve('unsupported');
    if (w.Notification.permission !== 'default') return Promise.resolve(w.Notification.permission);
    try {
      return Promise.resolve(w.Notification.requestPermission()).then((r) => r || w.Notification.permission);
    } catch (e) {
      return Promise.resolve(w.Notification.permission);
    }
  }

  /* Tampilkan notifikasi sekarang. opts: { id, title, body, tag } */
  function notify(opts) {
    const title = opts.title || 'SIJAP';
    const body = opts.body || '';
    if (isNative && LN) {
      return permission().then((p) => {
        if (p !== 'granted') return false;
        return LN.schedule({
          notifications: [{
            id: hash32(String(opts.id || title + body + Date.now())),
            title: title,
            body: body,
            schedule: { at: new Date(Date.now() + 700), allowWhileIdle: true },
            extra: { source: 'sijap' }
          }]
        }).then(() => true).catch(() => false);
      });
    }
    if (!webSupported() || w.Notification.permission !== 'granted') return Promise.resolve(false);
    try {
      const n = new w.Notification(title, { body: body, icon: ICON, badge: ICON, tag: opts.tag || opts.id || undefined, lang: 'id' });
      n.onclick = function () { try { w.focus(); } catch (e) { /* abaikan */ } n.close(); };
      return Promise.resolve(true);
    } catch (e) {
      return Promise.resolve(false);
    }
  }

  /* Jadwalkan pengingat pada waktu tertentu (hanya Android; Tab tidak dapat berjalan di latar belakang tanpa server). */
  function scheduleReminder(opts) {
    if (!(isNative && LN)) return Promise.resolve(false);
    const at = opts.at instanceof Date ? opts.at : new Date(opts.at);
    if (isNaN(at.getTime()) || at.getTime() <= Date.now() + 2000) return Promise.resolve(false);
    return permission().then((p) => {
      if (p !== 'granted') return false;
      return LN.schedule({
        notifications: [{
          id: hash32('r:' + opts.id),
          title: opts.title,
          body: opts.body,
          schedule: { at: at, allowWhileIdle: true },
          extra: { source: 'sijap-reminder' }
        }]
      }).then(() => true).catch(() => false);
    });
  }

  function cancelReminder(id) {
    if (!(isNative && LN)) return Promise.resolve(false);
    return LN.cancel({ notifications: [{ id: hash32('r:' + id) }] }).then(() => true).catch(() => false);
  }

  /* ---------- clipboard ---------- */
  function copy(text) {
    if (isNative && CB) {
      return CB.write({ string: text }).then(() => true).catch(() => legacyCopy(text));
    }
    if (navigator.clipboard && w.isSecureContext) {
      return navigator.clipboard.writeText(text).then(() => true).catch(() => legacyCopy(text));
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  /* ---------- tombol kembali Android ---------- */
  function exitApp() {
    if (AppPlugin && AppPlugin.exitApp) AppPlugin.exitApp();
  }

  /* handler(): true bila sudah ditangani (mis. menutup dialog). */
  function initBack(opts) {
    hooks.back = opts.handler || null;
    hooks.exitHint = opts.onExitHint || null;
    if (!(isNative && AppPlugin && AppPlugin.addListener)) return;
    AppPlugin.addListener('backButton', function (ev) {
      if (hooks.back && hooks.back()) return;
      const page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
      const atRoot = page === 'index.html' || page === 'login.html' || page === '';
      if (!atRoot) {
        location.href = opts.home || 'index.html';
        return;
      }
      const now = Date.now();
      if (page === 'login.html' || now - lastBackAt < 2000) {
        exitApp();
      } else {
        lastBackAt = now;
        if (hooks.exitHint) hooks.exitHint('Tekan sekali lagi untuk keluar');
      }
    });
  }

  w.Platform = {
    isNative: isNative,
    isTab: !isNative,
    name: isNative ? 'App' : 'Tab',
    os: cap && typeof cap.getPlatform === 'function' ? cap.getPlatform() : 'web',
    permission: permission,
    requestNotificationPermission: requestNotificationPermission,
    notify: notify,
    scheduleReminder: scheduleReminder,
    cancelReminder: cancelReminder,
    copy: copy,
    initBack: initBack,
    exitApp: exitApp
  };

  document.documentElement.setAttribute('data-platform', isNative ? 'app' : 'tab');
})(window);

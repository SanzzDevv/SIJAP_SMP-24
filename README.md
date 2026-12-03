# SIJAP SMPN 24 Bandung

Satu basis kode (`www/`) untuk **Tab** (browser/PWA) dan **App** (Android via Capacitor). Mock DB: LocalStorage. Deteksi platform: `window.Capacitor` di `www/platform.js`.

## Struktur
| Berkas | Fungsi |
|---|---|
| `www/platform.js` | Notifikasi (Web Notification vs `LocalNotifications`), clipboard, tombol kembali Android |
| `www/data-service.js` | CRUD, hash password (SHA-256 berulang + salt), lockout, sesi, `BroadcastChannel` + `CustomEvent` |
| `www/app.js` | Login, Dynamic Island, dialog, navigasi, seluruh pengendali halaman |
| `www/data.json` | 46 guru + 4 slot kosong (47-50), 27 akun kelas, 2 admin (hash saja), jadwal Kelas 7A-7I Senin-Jumat; tugas dan catatan kosong |
| `CREDENTIALS.txt` | Password awal (plaintext) — **jangan dimasukkan ke `www/`, APK, atau repositori publik** |

## Uji di Tab (web)
```bash
npm run serve          # http://localhost:5173/login.html
```
Harus lewat server (bukan `file://`) agar `data.json` dapat dimuat.

1. Login siswa: pilih kelas, isi password kelas dari `CREDENTIALS.txt`. Tombol hamburger kanan atas beralih ke login Guru/Admin.
2. Salah password 3 kali = terkunci 1 menit (hitung mundur tampil).
3. Dynamic Island + notifikasi browser: buka dua tab dengan akun yang sama (mis. guru), terbitkan tugas di tab 1, tab 2 menampilkan Island dan notifikasi bila tab tersembunyi. Izin notifikasi diminta saat login (atau Lainnya > Notifikasi).
4. Tangkapan layar: `preview.html` (Lainnya > Pratinjau Layar untuk admin). Memakai data contoh di memori, tidak menyentuh LocalStorage.
5. PWA: `manifest.json` sudah tersedia; pada Chrome gunakan menu "Instal aplikasi".

## Uji di App (Android)
Prasyarat: Node 20+, Android Studio (JDK 21).
```bash
npm install
npx cap add android
npx cap sync android
npx cap open android      # Run di emulator/perangkat
# APK debug: cd android && ./gradlew assembleDebug
```
Pada Android 13+ izinkan notifikasi saat diminta setelah login.

- Notifikasi: setiap tugas baru memicu `LocalNotifications.schedule()`; siswa juga mendapat pengingat 1 jam sebelum tenggat (dijadwalkan di perangkat).
- Salin Jadwal: memakai plugin Clipboard native.
- Tombol kembali: menutup dialog, lalu kembali ke Beranda; di Beranda tekan dua kali untuk keluar.
- Setelah mengubah berkas di `www/`, jalankan `npx cap sync android`.

## Catatan
- Tanpa server, data bersifat per-perangkat. Tugas yang diterbitkan guru tidak otomatis muncul di perangkat siswa lain; sinkronisasi antartab hanya pada browser yang sama.
- Font dimuat dari Google Fonts. Ganti foto Login dan Beranda: timpa www/photo-login.jpg (Login) atau www/photo-home.jpg (Beranda); tanpa internet, aplikasi memakai font cadangan dan latar navy polos.
- Aturan password: tepat 9 karakter, huruf besar, huruf kecil, angka, simbol, unik per akun. Admin mengatur ulang dari Dashboard Admin > Guru.

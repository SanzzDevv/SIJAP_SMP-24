import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js';
import { initializeAppCheck, ReCaptchaV3Provider } from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-app-check.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js';

// Console > Project settings > Your apps > Web app
export const firebaseConfig = {
  apiKey: 'AIzaSyDGq4F5P5NJqMX3bDZKVWRmhd78pC7x3po',
  authDomain: 'sijap-smpn24-2bf12.firebaseapp.com',
  projectId: 'sijap-smpn24-2bf12',
  appId: '1:485944747455:web:18df3cd826bdb4a661ad0a'
};

/* APP CHECK (reCAPTCHA v3)
 * 1. google.com/recaptcha/admin: buat key v3, daftarkan domain hosting Anda.
 * 2. Firebase Console > App Check > Apps > Web > reCAPTCHA v3: tempel SECRET key.
 * 3. Tempel SITE key di RECAPTCHA_SITE_KEY di bawah.
 * 4. Uji lokal: set self.FIREBASE_APPCHECK_DEBUG_TOKEN = true, salin token dari konsol browser,
 *    daftarkan di App Check > Manage debug tokens. Jangan ikutkan ke produksi.
 * 5. Pantau metrik App Check, baru klik "Enforce" untuk Firestore dan Authentication
 *    (Authentication dapat memerlukan upgrade ke Identity Platform).
 */
const RECAPTCHA_SITE_KEY = '';

export const app = initializeApp(firebaseConfig);
if (RECAPTCHA_SITE_KEY) {
  initializeAppCheck(app, { provider: new ReCaptchaV3Provider(RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true });
}
export const auth = getAuth(app);
export const db = getFirestore(app);

// Production build only: login with Firebase Authentication (email and password, or Google). Bundled on its own
// (live/firebase-login.js, dist/firebase-login.js) and loaded only on the login screen, so the rest of the app
// doesn't carry it.
//
// Firebase keeps the passwords and sends the "confirm your email" and "reset your password" emails. Each login ends
// with a signed ID token that the app passes to the PGBX server (/auth/login); the server checks it and opens the PGBX
// session. The Firebase sign-in itself stays in memory only and is dropped once the PGBX session is open.
import { initializeApp } from 'firebase/app';
import { initializeAuth, inMemoryPersistence, browserPopupRedirectResolver, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendEmailVerification, sendPasswordResetEmail, reload, signInWithPopup, signInWithCredential, GoogleAuthProvider, signOut } from 'firebase/auth';

let auth = null;
// Called when the login screen opens, so a tap on Google can open its window at once (browsers block late pop-ups)
export function prepare(config) {
  if (auth) return;
  auth = initializeAuth(initializeApp(config, 'pgbx'), { persistence: inMemoryPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  auth.languageCode = 'en';
}

const WRONG = 'The email or password is incorrect. If you signed up with Google, use Continue with Google.';
const OFF = 'This way of logging in isn’t available right now. Please try again later.';
const MESSAGES = {
  'auth/invalid-credential': WRONG, 'auth/invalid-login-credentials': WRONG, 'auth/wrong-password': WRONG, 'auth/user-not-found': WRONG,
  'auth/email-already-in-use': 'There’s already an account with this email. Log in instead, or use Continue with Google.',
  'auth/account-exists-with-different-credential': 'There’s already an account with this email. Log in with your email and password.',
  'auth/invalid-email': 'Enter a valid email address, for example name@example.com.',
  'auth/missing-email': 'Enter your email address.',
  'auth/weak-password': 'Choose a stronger password: at least 8 characters, with a letter and a number.',
  'auth/password-does-not-meet-requirements': 'Choose a stronger password: at least 8 characters, with a letter and a number.',
  'auth/user-disabled': 'This account isn’t active. Contact PGBX support.',
  'auth/too-many-requests': 'Too many attempts. Please wait a while and try again.',
  'auth/network-request-failed': 'Can’t reach the login service. Check your connection and try again.',
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site and try again.',
  'auth/operation-not-allowed': OFF, 'auth/unauthorized-domain': OFF,
  'auth/web-storage-unsupported': 'This browser blocks what the login needs. Turn off private browsing or try another browser.',
  'auth/internal-error': 'The login service had a problem. Please try again in a minute.',
};
const CANCELLED = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled']);
const fail = e => {
  const code = (e && e.code) || '';
  // An unexpected error shows Firebase's code, so a customer's screenshot tells support what happened
  const err = new Error(MESSAGES[code] || `We couldn’t log you in. Please try again.${code ? ` (${String(code).replace(/^auth\//, '')})` : ''}`);
  if (!MESSAGES[code] && !CANCELLED.has(code)) console.warn('Firebase login error', code, e && e.message);
  err.code = CANCELLED.has(code) ? 'CANCELLED' : code === 'auth/network-request-failed' ? 'NETWORK' : 'FIREBASE';
  return err;
};

// The signed proof for the PGBX server, or { verify: true } while the email isn't confirmed yet
const proof = async user => (user.emailVerified ? { token: await user.getIdToken() } : { verify: true });

// sent: false lets the next screen say that the email didn't go out, and offer to send it again at once
const sendLink = user => sendEmailVerification(user).then(() => true, e => { console.warn('Verification email', e && e.code); return false; });

export async function signIn(email, password) {
  let user;
  try { user = (await signInWithEmailAndPassword(auth, email, password)).user; if (user.emailVerified) return await proof(user); } catch (e) { throw fail(e); }
  return { verify: true, sent: await sendLink(user) };            // not confirmed yet: no way in, but a fresh link
}
export async function signUp(email, password) {
  let user;
  try { user = (await createUserWithEmailAndPassword(auth, email, password)).user; } catch (e) { throw fail(e); }
  return { verify: true, sent: await sendLink(user) };
}
export async function resendVerification() {
  if (!auth.currentUser) { const e = new Error('Log in again to get a new link.'); e.code = 'FIREBASE'; throw e; }
  try { await sendEmailVerification(auth.currentUser); } catch (e) { throw fail(e); }
}
// Whether the link in the email was opened (asked every few seconds while the customer is on that screen)
export async function linkOpened() {
  const user = auth.currentUser;
  if (!user) return false;
  try { await reload(user); return user.emailVerified; } catch (e) { return false; }
}
// Logs in again after the link was opened: the server wants a fresh sign-in, and the old token still says "not confirmed"
export async function confirmed(email, password) {
  if (auth.currentUser && !(await linkOpened()) && auth.currentUser) return { verify: true };
  try { return await proof((await signInWithEmailAndPassword(auth, email, password)).user); } catch (e) { throw fail(e); }
}
// Firebase may say that an address has no account; the app doesn't pass that on, so nobody can look people up
export async function resetPassword(email) {
  try { await sendPasswordResetEmail(auth, email); } catch (e) { if (e.code !== 'auth/user-not-found') throw fail(e); }
}
// idToken: from the Android app's own Google account picker (Google doesn't allow its login page inside an app's web view)
export async function google(idToken) {
  try {
    if (idToken) return await proof((await signInWithCredential(auth, GoogleAuthProvider.credential(idToken))).user);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    return await proof((await signInWithPopup(auth, provider)).user);
  } catch (e) { throw fail(e); }
}
export const done = () => signOut(auth).catch(() => { });

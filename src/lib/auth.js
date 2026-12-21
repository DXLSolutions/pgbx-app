// Login and PIN rules, and the login calls (production: live.js; demo: answers on the phone).
import * as Live from '../../live.js';
import { LIVE } from '../env.js';
const PIN_COOLDOWN_AT = 3;                 // FR-A4: wrong PINs before a 30 s pause (sample)
const PIN_MAX_FAILS = 5;                   // FR-A4: wrong PINs before the session ends and OTP login is required (sample)
// Pakistani mobile numbers: Jazz 300–309 and 320–329, Zong 310–319, Ufone 330–339, Telenor 340–349, SCOM 355
const PK_MOBILE = /^3(?:[0-4]\d|55)\d{7}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const passwordProblem = p => (p.length < 8 ? 'Use at least 8 characters.' : !/[A-Za-z]/.test(p) || !/\d/.test(p) ? 'Use at least one letter and one number.' : '');
// FR-A1 login: email and password, or Google. Production goes through live.js (Firebase checks the login, the PGBX API
// opens the session); the demo accepts anything and sends nothing. Answers { email }, { verify: true } or { error }.
const DEMO_EMAIL = 'ahmed.khan@example.com';
async function authCall(kind, ...args) {
  if (!LIVE) {
    await new Promise(r => setTimeout(r, 650));
    return kind === 'signUp' ? { verify: true, sent: true } : kind === 'signIn' || kind === 'confirmed' ? { email: args[0] } : kind === 'googleLogin' ? { email: DEMO_EMAIL } : {};
  }
  try { return await Live[kind](...args); }
  catch (e) { return { error: e.code || 'ERROR', message: e.message }; }
}

export { PIN_COOLDOWN_AT, PIN_MAX_FAILS, PK_MOBILE, EMAIL_RE, passwordProblem, DEMO_EMAIL, authCall };

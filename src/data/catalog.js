// The products and dealers.
import { TOLA } from '../config.js';
import { LIVE } from '../env.js';

// Fallback seed: Pakistan Sarafa 24K rate, 1 Oct 2026 (per tola)
const SEED = { gold: 438636, silver: 6528 };
const SPREAD = { gold: 0.012, silver: 0.025 }; // sample, used only when simulating

// The eleven online products (Section 3). Premiums are SAMPLE values; the server prices products when live.
const PRODUCTS = [
  { id: 'g-10mg',  metal: 'gold',   label: '10 mg',   short: '10mg', grams: 0.01,   premium: 120 },
  { id: 'g-20mg',  metal: 'gold',   label: '20 mg',   short: '20mg', grams: 0.02,   premium: 160 },
  { id: 'g-50mg',  metal: 'gold',   label: '50 mg',   short: '50mg', grams: 0.05,   premium: 250 },
  { id: 'g-100mg', metal: 'gold',   label: '100 mg',  short: '100mg', grams: 0.1,   premium: 350 },
  { id: 'g-500mg', metal: 'gold',   label: '500 mg',  short: '500mg', grams: 0.5,   premium: 800 },
  { id: 'g-1g',    metal: 'gold',   label: '1 gram',  short: '1 g',  grams: 1,      premium: 1200 },
  { id: 'g-5g',    metal: 'gold',   label: '5 gram',  short: '5 g',  grams: 5,      premium: 3500 },
  { id: 's-1t',    metal: 'silver', label: '1 tola',  short: '1 tola', grams: TOLA,      premium: 350 },
  { id: 's-3t',    metal: 'silver', label: '3 tola',  short: '3 tola', grams: 3 * TOLA,  premium: 800 },
  { id: 's-5t',    metal: 'silver', label: '5 tola',  short: '5 tola', grams: 5 * TOLA,  premium: 1200 },
  { id: 's-10t',   metal: 'silver', label: '10 tola', short: '10 tola', grams: 10 * TOLA, premium: 2000 },
];
const P = Object.fromEntries(PRODUCTS.map(p => [p.id, p]));
// Production: a product PGBX adds later is learned from the server instead of breaking the screens that show it.
// Until /products answers, an unknown id gets a placeholder (named by its id, no value).
function learnProduct(x) {
  if (!x || typeof x.id !== 'string') return;
  const p = { id: x.id, metal: x.metal === 'silver' ? 'silver' : 'gold', label: x.label || x.id, short: x.label || x.id, grams: Number(x.grams) || 0, premium: Number(x.premium_pkr) || 0, extra: true };
  if (P[x.id] && !P[x.id].extra) return;
  if (P[x.id]) Object.assign(P[x.id], p); else { PRODUCTS.push(p); P[x.id] = p; }
}
const metalName = m => (m === 'gold' ? 'Gold' : 'Silver');
const pname = p => `${p.label} ${metalName(p.metal)}`;

// Sample dealers (four of the 250). Stock is per product (FR-D2, FR-DL4).
const DEALERS = [
  { id: 'd1', name: 'Saddar Bullion Counter', area: 'Saddar, Karachi',          phone: '+92 21 0000 0101', lat: 24.8566, lng: 67.0272, hours: '10:00 – 20:00', out: [] },
  { id: 'd2', name: 'Clifton Gold Desk',      area: 'Clifton Block 5, Karachi', phone: '+92 21 0000 0102', lat: 24.8170, lng: 67.0300, hours: '11:00 – 21:00', out: ['s-1t', 's-10t', 'g-5g'] },
  { id: 'd3', name: 'Gulshan Sarafa Point',   area: 'Gulshan-e-Iqbal, Karachi', phone: '+92 21 0000 0103', lat: 24.9200, lng: 67.0950, hours: '10:30 – 19:30', out: ['g-1g', 's-3t'] },
  { id: 'd4', name: 'Tariq Road Metals',      area: 'PECHS, Karachi',           phone: '+92 21 0000 0104', lat: 24.8720, lng: 67.0610, hours: '12:00 – 22:00', out: ['g-10mg', 's-5t'] },
];
// Sample customer location for distances and the map (a real app would use the phone's location)
const YOU = { lat: 24.8625, lng: 67.0345 };
const kmTo = d => { const R = 6371, r = x => x * Math.PI / 180, dLat = r(d.lat - YOU.lat), dLng = r(d.lng - YOU.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(r(YOU.lat)) * Math.cos(r(d.lat)) * Math.sin(dLng / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(a)) * 10) / 10; };
DEALERS.forEach(d => { d.km = kmTo(d); });
// A collection's dealer, even if the dealer has since been hidden from the list
if (LIVE) DEALERS.length = 0;          // production lists PGBX's own dealers from the server, never these samples
const dealerOf = r => DEALERS.find(x => x.id === r.dealerId) || { id: r.dealerId, name: r.dealerName || 'PGBX dealer', area: '', phone: '', hours: '', lat: YOU.lat, lng: YOU.lng, km: 0, out: [] };
const initialDealerStock = () => Object.fromEntries(DEALERS.map(d => [d.id,
  Object.fromEntries(PRODUCTS.map(p => [p.id, d.out.includes(p.id) ? 0 : 3 + ((p.id.length * 7 + d.km * 10) | 0) % 9]))]));

export { SEED, SPREAD, PRODUCTS, P, learnProduct, metalName, pname, DEALERS, YOU, kmTo, dealerOf, initialDealerStock };

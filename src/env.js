// Which build this is: the demo (sample data, demo controls) or production (the PGBX API). scripts/build.mjs fixes it to production.

// Two builds from one code base (npm run build:app writes the production one to dist/ and live/):
//   demo        presentations and testing: sample customer data in this browser, demo controls, simulated steps
//   production  the real app: every record comes from the PGBX API, no demo shortcuts, no sample data
const BUILD = document.querySelector('meta[name="pgbx-build"]')?.content === 'production' ? 'production' : 'demo';
const LIVE = BUILD === 'production';

// Fonts: Apple system families (SF Pro, SF Compact, SF Mono, New York) via CSS; nothing is downloaded.
// Requirement IDs (FR-*, NFR-*, CMP-*) live in code comments only; customers never see them.
const TERMS_VERSION = '1.0';                // the terms and privacy policy customers accept (app.config.json termsVersion)
const APP_VERSION = LIVE ? '1.1.0' : '0.9 (prototype)';

export { LIVE, TERMS_VERSION, APP_VERSION };

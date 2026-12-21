// Network helpers.
// Fetch with a time limit so a slow connection ends in a clear message instead of an endless spinner.
async function fetchT(url, opts = {}, ms = 12000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctl.signal }); } finally { clearTimeout(t); }
}

export { fetchT };

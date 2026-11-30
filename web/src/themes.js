// Accent themes. The colours themselves live in styles.css ([data-accent='…'] blocks); this list only names them for the picker.
export const ACCENTS = [
  { key: 'mono', label: 'Black and white' },
  { key: 'lime', label: 'Lime' },
  { key: 'violet', label: 'Violet' },
  { key: 'ocean', label: 'Ocean' },
  { key: 'rose', label: 'Rose' },
  { key: 'emerald', label: 'Emerald' },
];
export const DEFAULT_ACCENT = ACCENTS[0].key;

export function getAccent() {
  try { const a = localStorage.getItem('ss-accent'); if (ACCENTS.some((x) => x.key === a)) return a; } catch { /* private mode */ }
  return DEFAULT_ACCENT;
}

// The Social Studio mark, drawn from tokens so the favicon, app icons and sidebar logo all follow the accent theme.
export const MARK = {
  // A dark rounded tile holding a serif S (outlined from Fraunces, SIL OFL), filled from the accent.
  tile: 'M18 0h28a18 18 0 0 1 18 18v28a18 18 0 0 1-18 18H18A18 18 0 0 1 0 46V18A18 18 0 0 1 18 0z',
  S: 'M33.11 47.71Q31.28 47.71 29.95 47.26Q28.63 46.82 27.8 46.4Q26.96 45.98 26.55 45.98Q26.11 45.98 25.82 46.25Q25.53 46.51 25.27 46.86Q25.01 47.2 24.71 47.48Q24.41 47.76 24 47.76Q23.52 47.76 23.22 47.47Q22.91 47.18 22.79 46.53L21.26 39.21Q21.17 38.74 21.39 38.39Q21.6 38.03 22.08 37.86Q22.64 37.67 23.04 37.88Q23.44 38.09 23.72 38.67Q25 41.18 26.44 42.65Q27.89 44.12 29.46 44.76Q31.04 45.41 32.67 45.41Q34.96 45.41 36.29 44.2Q37.61 43 37.62 41.02Q37.63 39.73 37.04 38.68Q36.44 37.62 34.74 36.64Q33.04 35.66 29.75 34.6Q26.36 33.49 24.3 32.04Q22.23 30.6 21.31 28.66Q20.39 26.73 20.39 24.18Q20.39 21.46 21.69 19.39Q22.98 17.33 25.33 16.18Q27.69 15.02 30.82 15.02Q32.82 15.02 34.15 15.44Q35.48 15.85 36.32 16.27Q37.16 16.7 37.74 16.7Q38.24 16.7 38.51 16.27Q38.78 15.84 39.09 15.4Q39.4 14.96 40.01 14.96Q40.53 14.96 40.85 15.27Q41.17 15.59 41.4 16.44L43.53 23.79Q43.7 24.38 43.49 24.83Q43.28 25.29 42.77 25.48Q42.24 25.63 41.83 25.42Q41.43 25.22 41.14 24.7Q39.77 21.92 38.18 20.31Q36.6 18.69 34.92 18Q33.23 17.31 31.52 17.31Q29.22 17.31 27.86 18.63Q26.51 19.94 26.51 22.05Q26.51 23.33 27.11 24.43Q27.71 25.52 29.36 26.57Q31 27.61 34.17 28.76Q37.62 30.01 39.68 31.45Q41.73 32.88 42.62 34.68Q43.52 36.48 43.51 38.83Q43.5 41.28 42.27 43.29Q41.04 45.31 38.73 46.51Q36.42 47.71 33.11 47.71Z',
};
const markSvg = (accent, ink) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="${MARK.tile}" fill="${ink}"/><path d="${MARK.S}" fill="${accent}"/></svg>`;
const svgUrl = (svg) => `data:image/svg+xml,${encodeURIComponent(svg)}`;
const pngUrl = (svg, size) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = size; c.getContext('2d').drawImage(img, 0, 0, size, size); resolve(c.toDataURL('image/png')); };
  img.onerror = reject;
  img.src = svgUrl(svg);
});

const cssRgb = (name) => `rgb(${getComputedStyle(document.documentElement).getPropertyValue(name).trim().split(/\s+/).join(' ')})`;

// A page can't theme a static file, so the tab colour and the installed-app manifest are rebuilt from the tokens whenever the accent changes.
let manifestUrl;
async function syncBrowserChrome() {
  const chrome = cssRgb('--c-chrome');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', chrome);
  const svg = markSvg(document.documentElement.dataset.accent === 'mono' ? 'rgb(249 249 249)' : cssRgb('--c-accent'), cssRgb('--c-chrome'));
  const setIcon = (sel, href) => document.querySelector(sel)?.setAttribute('href', href);
  setIcon('link[rel="icon"][type="image/svg+xml"]', svgUrl(svg));
  let icons = {};
  try {
    icons = { 32: await pngUrl(svg, 32), 180: await pngUrl(svg, 180), 192: await pngUrl(svg, 192), 512: await pngUrl(svg, 512) };
    setIcon('link[rel="icon"][sizes="32x32"]', icons[32]);
    setIcon('link[rel="apple-touch-icon"]', icons[180]);
  } catch { /* canvas blocked: the static icons stay */ }
  try {
    const link = document.querySelector('link[rel="manifest"]');
    if (!link) return;
    link.dataset.src ||= link.getAttribute('href');
    const base = await (await fetch(link.dataset.src)).json();
    const abs = (u) => new URL(u, location.origin).href;
    const m = { ...base, start_url: abs(base.start_url || '/'), icons: (base.icons || []).map((i) => ({ ...i, src: (/192/.test(i.sizes) && icons[192]) || (/512/.test(i.sizes) && icons[512]) || (i.type === 'image/svg+xml' ? svgUrl(svg) : abs(i.src)) })), theme_color: chrome, background_color: chrome };
    if (manifestUrl) URL.revokeObjectURL(manifestUrl);
    manifestUrl = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/manifest+json' }));
    link.setAttribute('href', manifestUrl);
  } catch { /* offline or blocked: the static manifest stays */ }
}

export function applyAccent(key) {
  document.documentElement.dataset.accent = key;
  try { localStorage.setItem('ss-accent', key); } catch { /* private mode */ }
  syncBrowserChrome();
}

/** The current accent as #rrggbb, for places that need a hex value (e.g. <input type="color">). */
export function accentHex() {
  const ch = getComputedStyle(document.documentElement).getPropertyValue('--c-accent').trim().split(/\s+/).map(Number);
  return '#' + ch.map((n) => n.toString(16).padStart(2, '0')).join('');
}

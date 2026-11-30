// Pure helpers and constants for the Plan wizard and board. No React in here.
export const STEPS = [
  { key: 'product', label: 'Product', title: 'Which product is this plan for?' },
  { key: 'when', label: 'When', title: 'How long, and how often?' },
  { key: 'what', label: 'What', title: 'What should it focus on?' },
  { key: 'where', label: 'Where', title: 'Where will it be posted?' },
  { key: 'review', label: 'Review', title: 'Ready to plan?' },
];
export const REVIEW = 4;
export const MAX_DAYS = 92;

export const DURATIONS = [
  { key: '1w', label: '1 week', days: 7 },
  { key: '2w', label: '2 weeks', days: 14 },
  { key: '4w', label: '4 weeks', days: 28 },
  { key: '8w', label: '8 weeks', days: 56 },
  { key: '12w', label: '12 weeks', days: 84 },
  { key: 'custom', label: 'Custom dates', days: 0 },
];
export const WEEKDAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
export const CADENCES = [
  { label: 'Once a week', days: [2] },
  { label: 'Twice a week', days: [2, 4] },
  { label: 'Three a week', days: [1, 3, 5] },
  { label: 'Every weekday', days: [1, 2, 3, 4, 5] },
];
export const MIXES = [
  { key: 'image', label: 'Mostly image', hint: 'About 80% image posts' },
  { key: 'balanced', label: 'Balanced', hint: 'About 60% image, 40% text' },
  { key: 'text', label: 'Mostly text', hint: 'About 70% text posts' },
];
export const SHAPES = [
  { key: 'arc', label: 'A story that builds', hint: 'Early posts set up the problem, later ones go deep, the last one wraps up with a call to action.' },
  { key: 'standalone', label: 'Standalone posts', hint: 'Every post works on its own. Pillars are varied so neighbours never match.' },
];
export const BACKLOGS = [
  { key: 'first', label: 'Use the backlog first' },
  { key: 'new', label: 'New ideas only' },
];
export const WEIGHTS = [[1, 'Low'], [2, 'Med'], [3, 'High']];
export const REASONS = [
  ['different-angle', 'Different angle'],
  ['less-technical', 'Less technical'],
  ['other-pillar', 'Other pillar'],
  ['more-concrete', 'More concrete'],
  ['shorter', 'Narrower'],
];

// --- dates (strings, UTC arithmetic, so a time zone never moves a day) ---------------------------------
const DAY = 864e5;
export const parseD = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
export const fmtD = (t) => new Date(t).toISOString().slice(0, 10);
export const addDays = (s, n) => fmtD(parseD(s) + n * DAY);
export const todayStr = () => new Date().toLocaleDateString('en-CA');
export const diffDays = (a, b) => Math.round((parseD(b) - parseD(a)) / DAY);
export const weekdayOf = (s) => new Date(parseD(s)).getUTCDay();
export const mondayOf = (s) => addDays(s, -((weekdayOf(s) + 6) % 7));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const niceDate = (s, { weekday = false } = {}) => { const t = new Date(parseD(s)); return `${weekday ? DOW[t.getUTCDay()] + ' ' : ''}${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}`; };
export const niceRange = (a, b) => `${niceDate(a)} to ${niceDate(b)}`;

export function resolveDates(s) {
  if (s.duration === 'custom') return { start: s.start, end: s.end };
  const d = DURATIONS.find((x) => x.key === s.duration) || DURATIONS[2];
  return { start: s.start, end: addDays(s.start, d.days - 1) };
}

// --- wizard state ---------------------------------------------------------------------------------------
export function initialState(params, meta) {
  const hasProduct = params.product && meta.products.some((p) => p.slug === params.product);
  return {
    product: hasProduct ? params.product : '', duration: '4w', start: todayStr(), end: addDays(todayStr(), 27),
    days: [2, 4], time: '09:00', skip: [], goal: 'awareness', pillars: null, // pillars: { label: weight } once the product's options load
    mix: 'balanced', shape: 'arc', backlog: 'first', picked: {}, note: '',
    // StepPlatforms (shared with Generate) reads these two:
    type: 'image', what: 'text and image',
  };
}

const KEY = (product) => `ss-plan-${product}`;
const REMEMBER = ['duration', 'days', 'time', 'goal', 'pillars', 'mix', 'shape', 'backlog', 'picked'];
export function loadRemembered(product) {
  try { return JSON.parse(localStorage.getItem(KEY(product)) || 'null'); } catch { return null; }
}
export function remember(s) {
  try { localStorage.setItem(KEY(s.product), JSON.stringify(Object.fromEntries(REMEMBER.map((k) => [k, s[k]])))); } catch { /* private mode */ }
}

export const buildPayload = (s) => {
  const { start, end } = resolveDates(s);
  return {
    product: s.product, start, end, days: s.days, time: s.time, skip: s.skip, goal: s.goal,
    pillars: Object.entries(s.pillars || {}).map(([label, weight]) => ({ label, weight })),
    mix: s.mix, shape: s.shape, backlog: s.backlog, note: s.note.trim(),
    platforms: Object.keys(s.picked).map((p) => ({ platform: p, format: s.picked[p] })),
  };
};

// Plain-language reason a step cannot continue yet. Empty string means it can.
export function blocker(step, s, preview) {
  if (step === 0 && !s.product) return 'Pick a product to continue';
  if (step >= 1 && step <= 4) {
    const { start, end } = resolveDates(s);
    if (step === 1 || step === REVIEW) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return 'Pick a start and end date';
      if (start < todayStr()) return 'The start date is in the past';
      if (end < start) return 'The end date is before the start date';
      if (diffDays(start, end) + 1 > MAX_DAYS) return 'A plan can cover at most 3 months';
      if (!s.days.length) return 'Pick at least one posting day';
      if (preview && preview.count === 0) return preview.error || 'No posting days fall in that range';
    }
  }
  if (step === 3 && !Object.keys(s.picked).length) return 'Pick at least one platform';
  if (step === REVIEW && !Object.keys(s.picked).length) return 'Pick at least one platform';
  return '';
}

// "12 weeks", "9 days"
export const spanLabel = (start, end) => { const n = diffDays(start, end) + 1; return n % 7 === 0 ? `${n / 7} week${n === 7 ? '' : 's'}` : `${n} day${n === 1 ? '' : 's'}`; };

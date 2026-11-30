// Pure helpers and constants for the Generate wizard. No React in here.
import { formatOf } from '../../ui.jsx';

export const STEPS = [
  { key: 'product', label: 'Product', title: 'What are we posting about?' },
  { key: 'topic', label: 'Topic', title: "What's the idea?" },
  { key: 'platforms', label: 'Platforms', title: 'Where is it going?' },
  { key: 'details', label: 'Details', title: 'Anything else?' },
  { key: 'review', label: 'Review', title: 'Ready?' },
];
export const REVIEW = 4;

export const PRODUCE = [
  { value: 'text and image', label: 'Text and image', hint: 'The full post. The usual choice.' },
  { value: 'text only (no image)', label: 'Text only', hint: 'Just the copy, no image is designed.' },
  { value: 'image only (post.md already exists and the image must match it)', label: 'Image only', hint: 'Keeps an existing post.md and designs a matching image.' },
];

const WRITING = 'Writing guidance: ';
const IMAGE = 'Image guidance: ';

// "Writing guidance: x\nImage guidance: y\nrest" -> { writing, image, notes }
export function parseGuidance(text = '') {
  const out = { writing: '', image: '', notes: [] };
  for (const line of text.split('\n')) {
    if (line.startsWith(WRITING)) out.writing = line.slice(WRITING.length);
    else if (line.startsWith(IMAGE)) out.image = line.slice(IMAGE.length);
    else if (line.trim()) out.notes.push(line);
  }
  return { writing: out.writing, image: out.image, notes: out.notes.join('\n') };
}

// The server receives one `notes` string, exactly as the old form built it.
export const buildNotes = (s) => [s.writing && WRITING + s.writing, s.image && IMAGE + s.image, s.notes.trim()].filter(Boolean).join('\n');

export const wantsImage = (s, meta) => meta.post_types.find((t) => t.slug === s.type)?.has_image !== false && !s.what.startsWith('text only');

export const buildPayload = (s) => ({
  platforms: Object.keys(s.picked).map((p) => ({ platform: p, format: s.picked[p] })),
  product: s.product, type: s.type, topic: s.topic.trim(), date: s.date, what: s.what, shot_url: s.shot.trim(), notes: buildNotes(s),
});

// Plain-language reason a step cannot continue yet. Empty string means it can.
export function blocker(step, s) {
  if (step === 0 && !s.product) return 'Pick a product to continue';
  if (step === 1 && s.topicMode === 'own' && !s.topic.trim()) return 'Type your idea, or switch to another path';
  if (step === 1 && s.topicMode === 'backlog' && !s.topic) return 'Pick a topic from the list, or switch path';
  if (step === 2 && !Object.keys(s.picked).length) return 'Pick at least one platform';
  return '';
}

// Where to land given the prefill params other screens send.
export function startStep(params, meta) {
  const hasProduct = params.product && meta.products.some((p) => p.slug === params.product);
  if (!hasProduct) return 0;
  const hasPlatform = params.platform && meta.platforms.some((p) => p.slug === params.platform);
  if (params.topic && hasPlatform) return REVIEW;
  if (params.topic) return 2;
  return 1;
}

export function initialState(params, meta) {
  const plat = (slug) => meta.platforms.find((p) => p.slug === slug);
  const g = parseGuidance(params.guidance);
  const hasProduct = params.product && meta.products.some((p) => p.slug === params.product);
  const picked = {};
  if (params.platform && plat(params.platform)) picked[params.platform] = formatOf(plat(params.platform), params.format)?.slug;
  return {
    product: hasProduct ? params.product : '',
    topicMode: 'backlog', // flips to 'own' once the backlog loads empty, or the prefilled topic isn't in it
    topic: params.topic || '', writing: g.writing, image: g.image, notes: g.notes,
    picked, type: 'image', what: PRODUCE[0].value, date: new Date().toLocaleDateString('en-CA'), shot: '',
  };
}

// --- reading the streamed log -------------------------------------------------------------------
export const STAGES = ['Writing text', 'Designing image', 'Reviewing', 'Registered'];

// The log is free-form agent output, so this is a best guess: the furthest stage any marker reaches.
export function stageFromLog(log) {
  let stage = 0;
  if (/post\.png|social-designer|screenshot|designing|playwright/i.test(log)) stage = 1;
  if (/checklist|reviewing|final check|verify|verified/i.test(log)) stage = 2;
  if (/cli\.js register|\bregistered\b/i.test(log)) stage = 3;
  return stage;
}

// "Fix it at the source: context/platforms/linkedin.md > Image formats (note) -> #/context?file=..."
export function fixLines(log) {
  const seen = new Set(); const out = [];
  for (const raw of log.split('\n')) {
    const at = raw.search(/fix it at the source/i);
    if (at < 0) continue;
    const href = raw.match(/(#\/(?:context|products)\?[^\s)\]`*]+)/)?.[1];
    if (!href) continue;
    let label = raw.slice(at).replace(/^fix it at the source\**:?\**\s*/i, '').replace(/[*`]/g, '');
    label = label.slice(0, label.indexOf(href)).replace(/\s*(→|->|—>|=>)\s*$/, '').replace(/^\s*social\/context\//, '').trim();
    if (!label || seen.has(href)) continue;
    seen.add(href); out.push({ label, href });
  }
  return out;
}

export function failureHint(log, status) {
  if (status === 'cancelled') return { title: 'You stopped this run', body: 'Nothing was lost. Drafts that were not finished sit in the pipeline as ideas.' };
  if (/failed to start|command not found|enoent/i.test(log)) return { title: "Generation provider couldn't start", body: 'The generation command did not run. Check the selected provider and command in Context, and that its CLI is installed.' };
  if (/not logged in|\/login|authenticat|api key|unauthor/i.test(log)) return { title: 'Generation provider needs you to sign in', body: 'Sign in through the selected CLI (claude or codex login), then retry.' };
  if (/rate limit|usage limit|overloaded|quota|429/i.test(log)) return { title: 'Generation provider is rate limited', body: 'Wait a few minutes and retry with the same choices.' };
  if (/server restarted/i.test(log)) return { title: 'The server restarted mid-run', body: 'The job could not finish. Retrying starts a clean run.' };
  return { title: 'The run stopped before the drafts were done', body: 'Open the details to see what the agent said. A missing rule or screenshot source is the usual cause, and the shared rules are the place to fix it.' };
}

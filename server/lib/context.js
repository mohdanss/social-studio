// Reads the markdown context pack: platforms, products, post types, topic backlogs.
import fs from 'node:fs';
import path from 'node:path';
import { CONTEXT, FILE_RE, assertSlug, httpError } from './paths.js';

export function parseFrontMatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: text };
  const data = {};
  let listKey = null; // "key:" with no value followed by "  - item" lines makes an array
  for (const line of m[1].split(/\r?\n/)) {
    const li = line.match(/^\s+-\s+(.*)$/);
    if (li && listKey) { data[listKey].push(li[1].trim()); continue; }
    listKey = null;
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v === '') { listKey = kv[1]; data[listKey] = []; continue; }
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (/^-?\d+$/.test(v)) v = Number(v);
    else if (v === 'true') v = true;
    else if (v === 'false') v = false;
    data[kv[1]] = v;
  }
  return { data, body: m[2] };
}

function readIf(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}

function mdFiles(dir) {
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
  } catch { return []; }
}

// Image formats: front matter lines "  - slug | Label | 1200x627 | margin | when to use it".
// A platform with no `formats` list has one format built from width/height/margin.
function parseFormats(data) {
  const fallback = { slug: 'default', label: 'Standard', width: data.width || 1200, height: data.height || 627, margin: data.margin || 64, hint: '' };
  const list = (Array.isArray(data.formats) ? data.formats : []).map((line) => {
    const [slug, label, size, margin, ...hint] = line.split('|').map((x) => x.trim());
    const m = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(size || '');
    if (!slug || !m) return null;
    return { slug, label: label || slug, width: Number(m[1]), height: Number(m[2]), margin: Number(margin) || data.margin || 64, hint: hint.join('|').trim() };
  }).filter(Boolean);
  const formats = list.length ? list : [fallback];
  const def = formats.find((f) => f.slug === data.default_format) || formats[0];
  return { formats, default_format: def.slug };
}

export function resolveFormat(platform, slug) {
  const f = platform.formats.find((x) => x.slug === slug);
  return f || platform.formats.find((x) => x.slug === platform.default_format) || platform.formats[0];
}

export function listPlatforms() {
  const dir = path.join(CONTEXT, 'platforms');
  return mdFiles(dir).map((f) => {
    const { data, body } = parseFrontMatter(fs.readFileSync(path.join(dir, f), 'utf8'));
    const slug = data.slug || f.replace(/\.md$/, '');
    const { formats, default_format } = parseFormats(data);
    const d = formats.find((x) => x.slug === default_format);
    return { slug, label: data.label || slug, width: d.width, height: d.height,
      margin: d.margin, text_limit: data.text_limit || 3000, formats, default_format, file: f, body };
  });
}

export function listPostTypes() {
  const dir = path.join(CONTEXT, 'post-types');
  return mdFiles(dir).map((f) => {
    const { data, body } = parseFrontMatter(fs.readFileSync(path.join(dir, f), 'utf8'));
    const slug = data.slug || f.replace(/\.md$/, '');
    return { slug, label: data.label || slug, has_image: data.has_image !== false, status: data.status || 'active', file: f, body };
  });
}

export function productDir(slug) {
  assertSlug(slug, 'product');
  return path.join(CONTEXT, 'products', slug);
}

export function listProducts() {
  const dir = path.join(CONTEXT, 'products');
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_')).map((d) => d.name).sort(); } catch { /* none */ }
  return names.map((slug) => productSummary(slug)).filter(Boolean);
}

export function productSummary(slug) {
  const txt = readIf(path.join(productDir(slug), 'product.md'));
  if (txt === null) return null;
  const { data } = parseFrontMatter(txt);
  // An empty "key:" parses as [] (list start), so only accept real strings for scalar fields.
  const str = (v, fallback = '') => (typeof v === 'string' && v ? v : fallback);
  return { slug, name: str(data.name, slug), status: str(data.status, 'live'), url: str(data.url), accent: str(data.accent, '#444444'),
    audience: str(data.audience), logo: /^[\w.-]+\.(svg|png)$/i.test(str(data.logo)) ? str(data.logo) : '', files: mdFiles(productDir(slug)) };
}

export function readProductFile(slug, file) {
  if (!FILE_RE.test(file)) throw httpError(400, 'Invalid file name');
  const txt = readIf(path.join(productDir(slug), file));
  if (txt === null) throw httpError(404, 'No such file');
  return txt;
}

export function writeProductFile(slug, file, content) {
  if (!FILE_RE.test(file)) throw httpError(400, 'File name must be letters, numbers, dot, dash or underscore and end in .md');
  if (!productSummary(slug)) throw httpError(404, 'No such product');
  if (file === 'product.md' && !parseFrontMatter(String(content)).data.name) throw httpError(400, 'product.md needs front matter with a name');
  fs.writeFileSync(path.join(productDir(slug), file), String(content));
}

export function deleteProductFile(slug, file) {
  if (!FILE_RE.test(file)) throw httpError(400, 'Invalid file name');
  if (file === 'product.md') throw httpError(400, 'product.md cannot be deleted');
  fs.rmSync(path.join(productDir(slug), file), { force: true });
}

export function createProduct({ name, slug, url = '', accent = '#444444', status = 'live', audience = '' }) {
  if (!name || !String(name).trim()) throw httpError(400, 'Name is required');
  assertSlug(slug, 'slug');
  const dir = productDir(slug);
  if (fs.existsSync(dir)) throw httpError(409, `Product "${slug}" already exists`);
  const tplDir = path.join(CONTEXT, 'products', '_template');
  fs.mkdirSync(dir, { recursive: true });
  const q = (v) => JSON.stringify(String(v));
  let product = readIf(path.join(tplDir, 'product.md')) || '---\nname: \nslug: \n---\n';
  const { body } = parseFrontMatter(product);
  const fm = `---\nname: ${String(name).trim()}\nslug: ${slug}\nstatus: ${status}\nurl: ${url}\naccent: ${q(accent)}\naudience: ${audience}\n---\n`;
  fs.writeFileSync(path.join(dir, 'product.md'), fm + body.replace(/^\n?# Product Name/m, `\n# ${String(name).trim()}`));
  const topics = readIf(path.join(tplDir, 'topics.md'));
  if (topics) fs.writeFileSync(path.join(dir, 'topics.md'), topics);
  return productSummary(slug);
}

// topics.md format: "- **Title**" followed by indented "- Text: ..." and "- Image: ..." lines.
export function parseTopics(slug) {
  const txt = readIf(path.join(productDir(slug), 'topics.md'));
  if (!txt) return [];
  const topics = [];
  let cur = null;
  for (const line of txt.split(/\r?\n/)) {
    const t = line.match(/^- \*\*(.+?)\*\*\s*(.*)$/);
    if (t) { cur = { title: t[1].trim(), text: t[2].trim(), image: '' }; topics.push(cur); continue; }
    const f = line.match(/^\s+- (Text|Image):\s*(.*)$/);
    if (f && cur) cur[f[1].toLowerCase()] = f[2].trim();
  }
  return topics;
}

export function readContextFile(kind, slug) {
  const map = { shared: path.join(CONTEXT, 'shared.md'), calendar: path.join(CONTEXT, 'calendar.md'),
    platform: path.join(CONTEXT, 'platforms', `${slug}.md`), 'post-type': path.join(CONTEXT, 'post-types', `${slug}.md`),
    'video-style': path.join(CONTEXT, 'video-style.md') };
  if (!map[kind]) throw httpError(404, 'Unknown context');
  if (slug) assertSlug(slug);
  const txt = readIf(map[kind]);
  if (txt === null) throw httpError(404, 'No such file');
  return txt;
}

export function writeContextFile(kind, slug, content) {
  readContextFile(kind, slug); // must exist
  const map = { shared: path.join(CONTEXT, 'shared.md'), calendar: path.join(CONTEXT, 'calendar.md'),
    platform: path.join(CONTEXT, 'platforms', `${slug}.md`), 'post-type': path.join(CONTEXT, 'post-types', `${slug}.md`),
    'video-style': path.join(CONTEXT, 'video-style.md') };
  fs.writeFileSync(map[kind], String(content));
}

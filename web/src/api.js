async function req(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `${method} ${url} failed (${res.status})`);
  return data;
}

export const api = {
  get: (u) => req('GET', u),
  post: (u, b) => req('POST', u, b || {}),
  patch: (u, b) => req('PATCH', u, b),
  put: (u, b) => req('PUT', u, b),
  del: (u) => req('DELETE', u),
};

export const videoUrl = (p) => `/api/posts/${p.uuid || p.id}/video?v=${p.video_ver}`;
export const imageUrl = (p) => `/api/posts/${p.uuid || p.id}/image?v=${p.image_ver}`;

export const STATUS_LABEL = { idea: 'Idea', drafting: 'Drafting', draft: 'Draft', approved: 'Approved', scheduled: 'Scheduled', posted: 'Posted', archived: 'Archived' };

export function fmtWhen(s) {
  if (!s) return '';
  const d = new Date(s);
  if (isNaN(d)) return s;
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function localInputNow(offsetHours = 24) {
  const d = new Date(Date.now() + offsetHours * 3600e3);
  d.setMinutes(0, 0, 0);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:00`;
}

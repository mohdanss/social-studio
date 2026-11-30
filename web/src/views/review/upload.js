// Footage upload helpers for the browser. Everything except uploadFootage is pure, and tested in tests/upload-helpers.test.js.

export const VIDEO_EXT = ['.mp4', '.mov', '.m4v', '.mkv', '.webm', '.avi'];
export const ACCEPT = ['video/*', ...VIDEO_EXT].join(',');

const extOf = (name) => { const i = String(name || '').lastIndexOf('.'); return i < 0 ? '' : name.slice(i).toLowerCase(); };

/** 1536 -> "1.5 KB", 42_000_000 -> "42 MB", 3.2e9 -> "3.0 GB" */
export function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1000) return `${n} B`;
  if (n < 1e6) return `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0)} KB`;
  if (n < 1e9) return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
  return `${(n / 1e9).toFixed(1)} GB`;
}

/** The problem with a chosen file, in words, or '' when it looks fine. The server checks again (type, sound, size). */
export function checkFile(file, limitMb) {
  if (!file) return 'Choose a video file.';
  if (!VIDEO_EXT.includes(extOf(file.name))) return `“${file.name}” is not a video file type. Use ${VIDEO_EXT.join(', ')}.`;
  if (!file.size) return 'That file is empty.';
  if (limitMb && file.size > limitMb * 1024 * 1024) return `That file is ${fmtSize(file.size)}. The limit is ${fmtSize(limitMb * 1024 * 1024)}.`;
  return '';
}

/** "my_Take-1.MOV" -> "My Take 1": a starting point for the post's topic. */
export function suggestTopic(name) {
  const stem = String(name || '').replace(/\.[^.]*$/, '').replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
  return stem ? stem[0].toUpperCase() + stem.slice(1) : '';
}

/** Today as YYYY-MM-DD in the person's own time zone (what the date field and the post folder use). */
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const AUDIO_EXT = ['.wav', '.mp3', '.m4a', '.aac', '.ogg', '.opus', '.flac'];
export const AUDIO_ACCEPT = ['audio/*', ...AUDIO_EXT].join(',');

/** The problem with a chosen sound file, or ''. `limits` is { music_mb, sfx_mb } from the server. */
export function checkAudioFile(file, kind, limits = {}) {
  if (!file) return 'Choose an audio file.';
  if (!AUDIO_EXT.includes(extOf(file.name))) return `“${file.name}” is not an audio file type. Use ${AUDIO_EXT.join(', ')}.`;
  if (!file.size) return 'That file is empty.';
  const max = (kind === 'sfx' ? limits.sfx_mb : limits.music_mb) * 1024 * 1024;
  if (max && file.size > max) return `That file is ${fmtSize(file.size)}. The limit for ${kind === 'sfx' ? 'an effect' : 'music'} is ${fmtSize(max)}.`;
  return '';
}

/** Turn a tag field into the list the server will keep, so the person sees what will be saved. */
export function parseTags(text) {
  return [...new Set(String(text || '').split(',').map((t) => t.trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/^-+|-+$/g, '')).filter((t) => t.length >= 2 && t.length <= 24))];
}

/**
 * PUT a file to `url` as raw bytes (it streams from disk; nothing is read into memory). Uses XMLHttpRequest because fetch cannot
 * report upload progress. Returns { promise, abort }. The promise resolves with the server's JSON answer, or rejects with an Error
 * (error.cancelled is true when the person cancelled).
 */
export function uploadRaw(url, file, { onProgress } = {}) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise((resolve, reject) => {
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded, e.total); };
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.error || `The upload failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error('The upload failed before the server answered. Check that Social Studio is still running, then try again.'));
    xhr.onabort = () => reject(Object.assign(new Error('Upload cancelled.'), { cancelled: true }));
    xhr.send(file);
  });
  return { promise, abort: () => xhr.abort() };
}

/** Upload a video to a post's footage. */
export const uploadFootage = (postKey, file, { replace = false, onProgress } = {}) =>
  uploadRaw(`/api/posts/${postKey}/edit/footage?name=${encodeURIComponent(file.name)}${replace ? '&replace=1' : ''}`, file, { onProgress });

/** Upload a sound to the library. */
export const uploadSound = (file, { kind, name, tags, mood, license }, { onProgress } = {}) =>
  uploadRaw(`/api/audio/upload?${new URLSearchParams({ file: file.name, kind, name, tags, mood: mood || '', license })}`, file, { onProgress });

export const BROLL_IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
export const BROLL_VIDEO_EXT = ['.mp4', '.mov', '.m4v', '.webm'];
export const BROLL_ACCEPT = ['image/*', 'video/*', ...BROLL_IMAGE_EXT, ...BROLL_VIDEO_EXT].join(',');

/** The problem with a chosen B-roll file, or ''. `limits` is { image_mb, video_mb } from the server. */
export function checkBrollFile(file, limits = {}) {
  if (!file) return 'Choose a picture or a video clip.';
  const ext = extOf(file.name);
  const kind = BROLL_IMAGE_EXT.includes(ext) ? 'image' : BROLL_VIDEO_EXT.includes(ext) ? 'video' : null;
  if (!kind) return `“${file.name}” is not a picture or video type. Use ${[...BROLL_IMAGE_EXT, ...BROLL_VIDEO_EXT].join(', ')}.`;
  if (!file.size) return 'That file is empty.';
  const max = (kind === 'image' ? limits.image_mb : limits.video_mb) * 1024 * 1024;
  if (max && file.size > max) return `That file is ${fmtSize(file.size)}. The limit for ${kind === 'image' ? 'a picture' : 'a clip'} is ${fmtSize(max)}.`;
  return '';
}

/** Upload a picture or clip to a post's B-roll. */
export const uploadBroll = (postKey, file, { name, description }, { onProgress } = {}) =>
  uploadRaw(`/api/posts/${postKey}/edit/broll/upload?${new URLSearchParams({ file: file.name, name, description })}`, file, { onProgress });

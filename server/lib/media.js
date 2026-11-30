// Shared by the footage upload and the sound upload: read a request body to disk safely, and look inside a media file.
import fs from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import { httpError } from './paths.js';

const DRAIN_MAX = 256 * 1024 ** 2;
const gb = (n) => (n / 1024 ** 3 >= 1 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.round(n / 1024 ** 2)} MB`);

/** What ffprobe says about a file: its first video and audio streams and its length. Throws a 500 if ffprobe is missing. */
export function probeMedia(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8', timeout: 30000 });
  if (r.error) throw httpError(500, 'ffprobe is not installed, so the file cannot be checked. Install ffmpeg.');
  let info; try { info = JSON.parse(r.stdout || '{}'); } catch { info = {}; }
  const streams = info.streams || [];
  const video = streams.find((x) => x.codec_type === 'video' && !x.disposition?.attached_pic) || null; // cover art in an mp3 is not video
  const audio = streams.find((x) => x.codec_type === 'audio') || null;
  return { video, audio, duration: Number(info.format?.duration) || 0, width: video?.width, height: video?.height };
}

/** Refuse a request before reading its body? Read it out first when it is small, so the browser sees our answer and not a dropped connection. */
export async function drainRequest(req, length) {
  if (!(length <= DRAIN_MAX) || req.destroyed || req.readableEnded) return;
  await new Promise((resolve) => { req.on('end', resolve); req.on('error', resolve); req.on('close', resolve); req.resume(); });
}

/** Stream the request body into `file`, refusing more than maxBytes. Returns the byte count. The caller removes `file` if it fails. */
export async function streamToFile(req, file, maxBytes) {
  const length = Number(req.headers?.['content-length']);
  if (length > maxBytes) throw httpError(413, `That file is ${gb(length)}. The limit is ${gb(maxBytes)}.`);
  let received = 0;
  const counter = new Transform({ transform(chunk, enc, cb) {
    received += chunk.length;
    cb(received > maxBytes ? httpError(413, `The file is larger than the ${gb(maxBytes)} limit.`) : null, chunk);
  } });
  try { await pipeline(req, counter, fs.createWriteStream(file)); }
  catch (e) {
    if (e.status) throw e;
    throw httpError(e.code === 'ENOSPC' ? 507 : 400, e.code === 'ENOSPC' ? 'The disk is full.' : 'The upload was interrupted. Nothing was saved.');
  }
  if (!received) throw httpError(400, 'The file is empty.');
  return received;
}

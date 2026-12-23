/* ⛔ BACKWARD COMPATIBILITY: Tool names and arg names below are a PUBLIC
 * CONTRACT. Never rename, remove, or break an existing tool/arg. */

/**
 * Large uploads (up to 5 GB): presigned multipart straight to Kolbo storage
 * (kolbo-api services/largeUpload.js). The file never passes through the API or
 * through model context: a local install PUTs the parts itself from disk, a
 * remote caller gets part URLs in pages of PART_PAGE.
 *
 * purpose → retention (Zohar, 2026-11-03):
 *   social-publish = temp: publish-only, never in the media library, deleted 7 days
 *                    after its post. Pass the returned upload_id as a media id to
 *                    publish_social_post.
 *   review, shorts-source, transcription, video-tool = persistent: a media library
 *                    item the user owns, counted against their storage.
 *   meeting        = a meeting recording for create_meeting_from_upload: private storage, never a
 *                    media library item or a public link; deleted after 7 days if no meeting uses it.
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const { z } = require('zod');
const { assertLocalPathAllowed } = require('../localPathPolicy');
const { KolboApiError } = require('../client');
const progress = require('../progress');

const LARGE_PURPOSES = ['social-publish', 'review', 'shorts-source', 'transcription', 'video-tool', 'meeting'];
const PART_PAGE = 25;
const PARALLEL_PARTS = 4;
const PART_RETRIES = 4;

/** `retention: 'temp'` is the publish-only purpose; persistent needs the purpose spelled out. */
function resolvePurpose({ purpose, retention }) {
  if (purpose) {
    if (!LARGE_PURPOSES.includes(purpose)) throw new Error(`purpose must be one of: ${LARGE_PURPOSES.join(', ')}`);
    const temp = purpose === 'social-publish';
    if (retention && (retention === 'temp') !== temp) throw new Error(`purpose ${purpose} is ${temp ? 'temp' : 'persistent'}; drop retention or change purpose`);
    return purpose;
  }
  if (retention === 'temp') return 'social-publish';
  throw new Error('Large uploads need a purpose: social-publish (temp), review, shorts-source, transcription or video-tool (persistent), meeting (private recording for create_meeting_from_upload)');
}

const pageOf = (parts) => parts.slice(0, PART_PAGE).map(p => ({ part_number: p.part_number, url: p.url }));

function startBody(args, filename, size) {
  return {
    purpose: resolvePurpose(args), filename, size,
    review_asset_id: args.review_asset_id, review_asset_name: args.review_asset_name,
    project_id: args.project_id, review_collection_id: args.review_collection_id, note: args.note,
  };
}

/** For a caller that PUTs the parts itself (remote connector + shell). */
async function startLargeUpload(client, args) {
  if (!args.filename || !Number.isSafeInteger(Number(args.size_bytes)) || Number(args.size_bytes) < 1) {
    throw new Error('A large upload needs filename (with extension) and size_bytes (exact file size)');
  }
  const r = await client.post('/v1/uploads/large', startBody(args, args.filename, Number(args.size_bytes)));
  const u = r.data || r;
  return {
    status: 'large_upload_started',
    upload_id: u.upload_id, purpose: u.purpose, retention: u.retention, size: u.size,
    part_size: u.part_size, part_count: u.part_count,
    parts: pageOf(u.parts || []),
    parts_shown: Math.min(PART_PAGE, u.part_count), parts_expire_in_seconds: u.parts_expire_in,
    how_to_upload: {
      step_1: `Part n is bytes [(n-1)*part_size, n*part_size) of the file (the last part is shorter). PUT exactly those bytes to that part's url with a Content-Length header and NO other headers (no auth, no content-type). Chunked transfer is refused: write the part to a temp file first.`,
      example: `dd if=FILE of=part.bin bs=1M skip=$(( (n-1)*${u.part_size / 1048576} )) count=${u.part_size / 1048576} status=none && curl -sf -X PUT -T part.bin "<url>"`,
      more_parts: u.part_count > PART_PAGE ? `Only the first ${PART_PAGE} part URLs are listed. Call finish_large_upload {upload_id, action:"status", part_numbers:[26,...,50]} for the next URLs.` : undefined,
      step_2: 'Call finish_large_upload {upload_id, action:"complete"}. If it says parts are missing, call action "status" (it lists missing parts with fresh URLs), PUT those, and complete again. Nothing restarts from zero.',
      then: u.purpose === 'meeting' ? 'Pass upload_id to create_meeting_from_upload. The recording is private: no media library item and no public link.'
        : u.retention === 'temp'
        ? 'Pass upload_id in media_ids of publish_social_post / cross_post_social. The file is not in the media library and is deleted 7 days after the post.'
        : 'The result carries media_id and url (a media library item, counted in the user\'s storage).',
    },
  };
}

function putPart(url, fd, start, end) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({ method: 'PUT', hostname: u.hostname, path: u.pathname + u.search, headers: { 'Content-Length': end - start + 1 }, timeout: 600000 }, (res) => {
      res.resume();
      res.on('end', () => (res.statusCode === 200 ? resolve() : reject(new Error(`storage answered ${res.statusCode} for a part`))));
    });
    req.on('timeout', () => req.destroy(new Error('part upload timed out')));
    req.on('error', reject);
    fs.createReadStream(null, { fd, start, end, autoClose: false }).on('error', reject).pipe(req);
  });
}

/** Per client: uploads that are running, and for ten minutes those whose answer nobody received because the chat app had given up. */
const uploads = new WeakMap();
const KEEP_UNSEEN_MS = 600000;
const gaveUp = (signal) => /timed? ?out/i.test(String(signal?.reason?.message || signal?.reason || ''));

// The server drops the stored bytes with these answers: only a new upload helps.
const UPLOAD_GONE = new Set(['NOT_FOUND', 'UPLOAD_ABORTED', 'SIZE_MISMATCH', 'UNSUPPORTED_TYPE', 'INSUFFICIENT_PERMISSION', 'REVIEW_ATTACH_FAILED']);

/**
 * A failure after the upload started names the upload_id, so the caller resumes it instead of sending up to
 * 5 GB again. It starts at "status": only the server knows which parts it holds and whether the file is still there.
 */
function unfinishedUpload(err, uploadId) {
  if (UPLOAD_GONE.has(err.code)) return err;
  // The client's timeout text points at get_generation_status, which knows nothing about uploads.
  const what = err.code === 'REQUEST_TIMEOUT' ? 'Kolbo did not answer in time and may still be finishing this upload.' : err.message;
  // Review storage can fill up before the file is assembled (parts kept) or after (file deleted).
  const first = err.code === 'REVIEW_STORAGE_LIMIT' ? 'Once there is Review storage space, call' : 'Do not send the whole file again yet. Call';
  const next = `${first} finish_large_upload { upload_id: "${uploadId}", action: "status" } and follow its status:
- "complete": the upload is done.
- "aborted": the file is gone, upload it again.
- "uploading" with missing_parts: PUT only those parts to the returned URLs (part n is bytes [(n-1)*part_size, n*part_size) of the file, Content-Length header only), then call action "complete".
- "uploading" with no missing parts: call action "complete". While it still answers "uploading", wait a minute and call it again.
If you cannot PUT parts yourself, or it keeps answering UPLOAD_FAILED, call action "cancel" and upload the file again.`;
  const out = new KolboApiError(`${what}\n${next}`, { code: err.code, status: err.status, data: { ...err.data, upload_id: uploadId } });
  out.cause = err;
  return out;
}

/**
 * Local install: the whole flow from a path on disk. Parts stream from the file (memory
 * stays at a few socket buffers), each retried on its own; whatever still fails is
 * re-asked from the server's missing list with fresh URLs before giving up.
 */
async function uploadLargeFromPath(client, filePath, args = {}) {
  assertLocalPathAllowed(filePath);
  // One descriptor for the whole upload: re-opening the path per part would follow a symlink swapped in after the policy check.
  const fd = fs.openSync(filePath, 'r');
  try {
    // Asked again after a timeout, the same file for the same target joins the upload that is
    // still going. A second one would add a second version to a review, or a copy to the library.
    const { size, mtimeMs } = fs.fstatSync(fd);
    const key = JSON.stringify([filePath, size, mtimeMs, args]);
    if (!uploads.has(client)) uploads.set(client, new Map());
    const running = uploads.get(client);
    const known = running.get(key);
    if (known) {
      const done = await known;
      if (!gaveUp(progress.signal())) running.delete(key); // this caller has the answer now
      return done;
    }
    const signal = progress.signal();
    const upload = uploadLargeFromFd(client, fd, filePath, args);
    running.set(key, upload);
    const forget = () => { if (running.get(key) === upload) running.delete(key); };
    upload.then(() => { if (gaveUp(signal)) setTimeout(forget, KEEP_UNSEEN_MS).unref(); else forget(); }, forget);
    return await upload;
  } finally { fs.closeSync(fd); }
}

async function uploadLargeFromFd(client, fd, filePath, args) {
  const size = fs.fstatSync(fd).size;
  const r = await client.post('/v1/uploads/large', startBody(args, args.filename || path.basename(filePath), size));
  const u = r.data || r;
  const range = (n) => [(n - 1) * u.part_size, Math.min(n * u.part_size, size) - 1];
  const send = async (parts) => {
    const queue = [...parts];
    const failed = [];
    await Promise.all(Array.from({ length: PARALLEL_PARTS }, async () => {
      for (let p; (p = queue.shift());) {
        for (let attempt = 1; ; attempt++) {
          try { await putPart(p.url, fd, ...range(p.part_number)); break; } catch (e) {
            if (attempt >= PART_RETRIES) { failed.push(p.part_number); break; }
            await new Promise(res => setTimeout(res, 1000 * 2 ** attempt));
          }
        }
      }
    }));
    return failed;
  };
  // A chat app that stops waiting (often after 60 s) did not ask to stop: the upload still finishes and shows up in list_media.
  const signal = progress.signal();
  const goOn = () => ({ ignoreCallerSignal: gaveUp(signal) });
  try {
    await send(u.parts);
    for (let round = 0; round < 3; round++) {
      const st = await client.get(`/v1/uploads/large/${u.upload_id}`, goOn());
      const s = st.data || st;
      if (!s.missing_parts || !s.missing_parts.length) break;
      await send(s.parts);
    }
    const done = await client.post(`/v1/uploads/large/${u.upload_id}/complete`, {}, goOn());
    return done.data || done;
  } catch (err) { throw unfinishedUpload(err, u.upload_id); }
}

function registerLargeUploadTools(server, client) {
  server.tool(
    'finish_large_upload',
    'Status, complete or cancel a large upload started by create_upload_ticket (with filename + size_bytes) or upload_media (purpose). action "status": parts already stored, missing parts, and fresh part URLs (pass part_numbers to page through them); use it to resume after a failure. action "complete": assembles the file and checks its size and type; a temp (social-publish) upload_id can then be used as a media id in publish_social_post, a persistent one returns media_id + url, and a meeting one goes to create_meeting_from_upload (private, no url). action "cancel": drops an unfinished upload, or an unused temp file.',
    {
      upload_id: z.string().min(1).max(64),
      action: z.enum(['status', 'complete', 'cancel']),
      part_numbers: z.array(z.number().int().min(1).max(10000)).max(PART_PAGE).optional().describe(`With action "status": which part URLs to return (at most ${PART_PAGE}). Default: the first missing ones.`),
    },
    async ({ upload_id, action, part_numbers }) => {
      const p = `/v1/uploads/large/${encodeURIComponent(upload_id)}`;
      const r = action === 'complete' ? await client.post(`${p}/complete`, {})
        : action === 'cancel' ? await client.delete(p)
          : await client.get(part_numbers && part_numbers.length ? `${p}?part_numbers=${part_numbers.join(',')}` : p);
      const u = r.data || r;
      const out = { ...u, ...(u.parts ? { parts: pageOf(u.parts) } : {}) };
      if (Array.isArray(u.uploaded_parts)) out.uploaded_parts = u.uploaded_parts.length; // a count, not 300 rows
      return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
    }
  );
}

module.exports = { LARGE_PURPOSES, PART_PAGE, resolvePurpose, startLargeUpload, uploadLargeFromPath, registerLargeUploadTools };

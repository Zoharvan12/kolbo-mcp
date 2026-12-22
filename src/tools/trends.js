/* ⛔ BACKWARD COMPATIBILITY: Tool names and arg names below are a PUBLIC
 * CONTRACT. Never rename, remove, or break an existing tool/arg — old cached
 * `npx @kolbo/mcp` installs in the wild will break silently. Add new tools or
 * new OPTIONAL args only. Full rules: ../index.js top-of-file and CLAUDE.md. */

// Trends: plug-and-play generations with a hidden recipe. The caller fills the
// trend's declared inputs (photos, a clip, a name) and gets ONE final result;
// the steps in between stay private. Motion Library presets are served as
// trends too (slug "motion/<name>"). Contract: kolbo-api src/modules/trends.

const { randomUUID } = require('crypto');
const { z } = require('zod');
const { UI, uiResult } = require('../apps');
const { pollUntilDone, waitWindowMs } = require('../polling');

const slugField = z.string().min(1).max(200).regex(/^[\w-]+(\/[\w-]+)?$/)
  .describe('Trend slug from list_trends, e.g. "vanish" or "motion/kolbo-urban-dance-glide".');
const inputsField = z.record(z.string(), z.union([z.string().max(2048), z.array(z.string().max(2048)).min(1).max(20)]))
  .describe('Values for the trend\'s declared inputs, keyed by input `key` from get_trend. Media inputs take an https URL (upload local files with upload_media / create_upload_ticket first); a photo input with max_images > 1 also takes an ARRAY of photos of the same subject. The photo limit is set PER TREND: read min_images / max_images for that input from get_trend (or list_trends) and send a count between them; the server rejects anything outside. Without a sequence flag, more photos = better likeness. An input with sequence: true (Growing Up workflow trends) is an ordered life sequence of ONE person or pet: send the photos IN LIFE ORDER, youngest first; each neighbouring pair becomes one transition clip, so order matters and the price scales with the photo count. Text inputs take plain text.');
const dnaField = z.record(z.string(), z.string().regex(/^[a-f0-9]{24}$/i)).optional()
  .describe('Use a saved Visual DNA for a photo input: { input key: visual DNA id } (ids from list_visual_dnas). The DNA\'s own character sheet and photos are used for that input, so leave that key out of inputs.');
const previewField = z.boolean().optional()
  .describe('Run a short preview (~4 s cut of the trend, priced at its own length) instead of the full video. Only trends whose get_trend shows `preview`.');
const resolutionField = z.enum(['480p', '720p', '1080p']).optional()
  .describe('Render resolution for video trends (see resolutions in get_trend). Default: the trend\'s own. Higher costs more; quote it with estimate_trend_run.');
const projectField = z.string().min(1).max(128).optional()
  .describe('Project to run in. Omit for the default "API Generations" project.');

// Keep the slash between "motion" and the preset name; encode each segment.
const slugPath = slug => String(slug).split('/').map(encodeURIComponent).join('/');
const unwrap = r => (r && r.status === true && r.data !== undefined ? r.data : r);
const text = value => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });
const TERMINAL = new Set(['completed', 'failed', 'cancelled', 'needs_attention']);

function trendTile(t) {
  const example = (t.examples || [])[0] || {};
  const poster = t.cover?.image || example.poster;
  return {
    id: t.slug,
    title: t.name,
    subtitle: t.estimated_credits ? `~${t.estimated_credits} credits` : undefined,
    thumbnail: poster,
    url: t.cover?.video || example.output || poster,
    media_type: t.output_type === 'image' ? 'image' : 'video',
    use_hint: 'Run the "{TITLE}" trend (slug: {ID}) with my media.',
  };
}

const RUN_LABEL = { queued: 'Queued', running: 'Running', completed: 'Done', failed: 'Failed', cancel_requested: 'Cancelling', cancelled: 'Cancelled', needs_attention: 'Needs attention' };

function runTile(r) {
  return {
    id: r.run_id,
    title: r.trend_name || r.trend,
    subtitle: RUN_LABEL[r.status] || r.status,
    thumbnail: (r.output_type === 'image' && r.output?.url) || r.trend_cover,
    // No result, no url: the card offers Play and Download for a url, and the cover is only a picture.
    url: r.output?.url,
    media_type: !r.output?.url || r.output.type === 'image' || r.output_type === 'image' ? 'image' : 'video',
    use_hint: 'Show trend run {ID}.',
  };
}

// Poll one run until it finishes or the window closes. A closed window is NOT a
// failure: the run keeps going server-side and get_trend_run picks it up.
// pollUntilDone brings the progress ticks and rides out one-off read errors.
async function waitForRun(client, runId, maxMs) {
  let run, readError;
  const reader = {
    get: async (url) => {
      try { run = unwrap(await client.get(url)); } catch (err) { readError = err; throw err; }
      return { state: TERMINAL.has(run.status) ? 'completed' : 'processing' };
    },
  };
  try {
    await pollUntilDone(reader, runId, { statusUrl: `/v1/trends/runs/${encodeURIComponent(runId)}`, interval: 5000, timeout: maxMs });
  } catch (err) {
    if (!err.timedOut) throw err;
    if (!run) throw readError || err;
  }
  return run;
}

// No answer (fetch failed, or a cut-off body), a timeout or a server error: the run may have started
// (and been charged) all the same. A 4xx is a clear refusal, nothing started.
const maybeStarted = err => err.mayHaveStarted || err.status === 408 || err.status >= 500 || (err.status === 200 && !err.data);

function runResult(run) {
  if (!TERMINAL.has(run.status)) {
    run._hint = `Still running (this is normal — video trends take a few minutes). Call get_trend_run with run_id="${run.run_id}" and wait=true. Do NOT start the trend again.`;
  } else if (run.status === 'needs_attention') {
    // The API sends no error for it, so this is the only explanation the agent gets.
    run._hint = 'This run stopped because Kolbo could not confirm one of its steps. It will not continue. Finished steps may have been charged. Do not poll it and do not start it again on your own: tell the user, and show any output that is here.';
  }
  return text(run);
}

function registerTrendTools(server, client, options = {}) {
  // The hosted connector must answer inside the chat app's 60 s limit, or the run id is lost.
  const windowMs = waitWindowMs(options);

  server.tool(
    'list_trends',
    'Browse Kolbo Trends: one-click generations with a hidden recipe (e.g. put yourself in a viral clip, turn a photo into an action figure). Includes Motion Library presets (slugs starting "motion/") that restyle or recast a video. Morphious styles are listed by list_morphious_styles, not here. Each trend lists the inputs it needs, its output type and an estimated credit cost. Run one with run_trend.',
    {
      family: z.enum(['viral', 'image', 'swap', 'product', 'motion', 'workflow']).optional().describe('Filter by family. "motion" = Motion Library presets only.'),
      search: z.string().max(100).optional().describe('Case-insensitive match on name, description and tags.'),
      include_motion: z.boolean().optional().describe('Include Motion Library presets when no family is set. Default true.'),
    },
    async ({ family, search, include_motion } = {}) => {
      const wantMotion = family === 'motion' || (!family && include_motion !== false);
      const [base, motion] = await Promise.all([
        family === 'motion' ? null : client.get('/v1/trends' + (family ? `?family=${encodeURIComponent(family)}` : '')),
        wantMotion ? client.get('/v1/trends/motion') : null,
      ]);
      const baseData = unwrap(base) || {};
      const q = (search || '').trim().toLowerCase();
      const trends = [...(baseData.trends || []), ...((unwrap(motion) || {}).trends || [])]
        .filter(t => !q || [t.name, t.description, ...(t.tags || [])].some(s => s && String(s).toLowerCase().includes(q)));
      const summary = trends.map(t => ({
        slug: t.slug, name: t.name, description: t.description, family: t.family, output_type: t.output_type,
        estimated_credits: t.estimated_credits, free_trial: t.free_trial, badges: t.badges,
        inputs: (t.inputs || []).map(i => ({ key: i.key, kind: i.kind, role: i.role, label: i.label, required: i.required, ...(i.min_images && { min_images: i.min_images }), ...(i.max_images && { max_images: i.max_images }), ...(i.sequence && { sequence: true }) })),
        ...(t.preview && { preview: t.preview }),
      }));
      return uiResult(UI.mediaGrid, JSON.stringify({ trends: summary, count: summary.length, free_trials_left: baseData.free_trials_left ?? null }, null, 2), {
        widget: 'media-grid',
        title: family === 'motion' ? 'Motion Library' : 'Trends',
        items: trends.slice(0, 300).map(trendTile),
        total: trends.length,
        has_more: trends.length > 300,
      });
    }
  );

  server.tool(
    'get_trend',
    'Get one trend: description, the exact inputs it needs (key, kind: image/video/audio/text/choice, role: what the input is (character/pet/product/location/video/text) - a character input also takes a Visual DNA image URL, required, options; min_images/max_images for multi-photo inputs, and sequence: true when the photos are an ordered life sequence, youngest first), output type/aspect ratio, estimated credits, example results and whether a free trial is available.',
    { slug: slugField },
    async ({ slug }) => text(unwrap(await client.get(`/v1/trends/${slugPath(slug)}`)))
  );

  server.tool(
    'estimate_trend_run',
    'Quote a trend run before spending: returns total_credits for these exact inputs (video trends are priced by the source clip length; sequence trends by the photo count). Read min_images / max_images of every photo input from get_trend first. Free — no credits spent.',
    { slug: slugField, inputs: inputsField, dna: dnaField, preview: previewField, project_id: projectField, resolution: resolutionField },
    async ({ slug, inputs, dna, preview, project_id, resolution }) => text(unwrap(await client.post(`/v1/trends/${slugPath(slug)}/estimate`, { inputs, ...(dna && { dna }), ...(preview && { preview: true }), ...(project_id && { project_id }), ...(resolution && { resolution }) })))
  );

  server.tool(
    'run_trend',
    'Run a trend. SPENDS CREDITS (quote with estimate_trend_run first and confirm with the user unless they already agreed). Send each photo input between its min_images and max_images from get_trend, in life order (youngest first) for sequence: true inputs. Returns one final result; intermediate steps are private. Waits up to wait_seconds for the result (at most ~45 s on a hosted connector), then returns the run so you can keep checking with get_trend_run. Reuse the same idempotency_key after an uncertain response — a new key starts (and charges) a new run.',
    {
      slug: slugField,
      inputs: inputsField,
      dna: dnaField,
      preview: previewField,
      project_id: projectField,
      resolution: resolutionField,
      max_credits: z.number().finite().min(0).optional().describe('Credit ceiling for this run. Default: the trend\'s own ceiling.'),
      free_trial: z.boolean().optional().describe('Use one of the account\'s free trend runs (only trends with free_trial: true).'),
      idempotency_key: z.string().regex(/^[A-Za-z0-9_.:-]{8,100}$/).optional().describe('8–100 chars. Omit to have one generated; pass the SAME key to retry an uncertain request.'),
      wait: z.boolean().optional().describe('Wait for the result. Default true.'),
      wait_seconds: z.number().int().min(0).max(170).optional().describe('How long to wait before returning. Default 150. A hosted connector (claude.ai, ChatGPT) returns after ~45 s whatever you pass: keep checking with get_trend_run.'),
    },
    async ({ slug, inputs, dna, preview, project_id, resolution, max_credits, free_trial, idempotency_key, wait, wait_seconds }) => {
      const body = { inputs, ...(dna && { dna }), ...(preview && { preview: true }), idempotency_key: idempotency_key || randomUUID(), ...(project_id && { project_id }), ...(resolution && { resolution }), ...(max_credits !== undefined && { max_credits }), ...(free_trial && { free_trial: true }) };
      const startedAt = Date.now();
      let run;
      try {
        run = unwrap(await client.post(`/v1/trends/${slugPath(slug)}/runs`, body, options.apps === true ? { timeoutMs: windowMs } : undefined));
      } catch (err) {
        if (maybeStarted(err)) {
          err.message = `${err.code === 'REQUEST_TIMEOUT' ? 'The start was not confirmed in time.' : err.message} The run may have started anyway. Check list_trend_runs, or call run_trend again with the same arguments and idempotency_key="${body.idempotency_key}": the same key returns the original run, a new key starts and charges a second one.`;
        }
        throw err;
      }
      if (wait !== false && !TERMINAL.has(run.status)) {
        const left = Math.min((wait_seconds ?? 150) * 1000, windowMs - (Date.now() - startedAt));
        // The run is paid for: whatever goes wrong while watching it, hand its id back.
        try { run = await waitForRun(client, run.run_id, Math.max(0, left)); } catch (_) { /* still running, as far as we know */ }
      }
      return runResult({ ...run, idempotency_key: body.idempotency_key });
    }
  );

  server.tool(
    'get_trend_run',
    'Check a trend run: status (running/completed/failed/cancelled/needs_attention), progress %, and the final output URL when done. needs_attention is final: the run stopped at a step that could not be confirmed, so tell the user and stop polling. Pass wait=true to block until it finishes (up to ~2.5 minutes, ~45 s on a hosted connector) instead of polling in a loop; still running after that = call it again.',
    {
      run_id: z.string().min(1).max(128),
      wait: z.boolean().optional().describe('Block until the run finishes or ~150s pass (~45s on a hosted connector).'),
    },
    async ({ run_id, wait }) => runResult(wait ? await waitForRun(client, run_id, Math.min(150000, windowMs)) : unwrap(await client.get(`/v1/trends/runs/${encodeURIComponent(run_id)}`)))
  );

  server.tool(
    'list_trend_runs',
    'List the user\'s recent trend runs in a project (newest first) with status, progress and final output.',
    {
      project_id: projectField,
      limit: z.number().int().min(1).max(100).optional().describe('Default 30.'),
    },
    async ({ project_id, limit } = {}) => {
      const params = new URLSearchParams();
      if (project_id) params.set('project_id', project_id);
      if (limit) params.set('limit', String(limit));
      const qs = params.toString();
      const runs = (unwrap(await client.get('/v1/trends/runs' + (qs ? `?${qs}` : ''))) || {}).runs || [];
      return uiResult(UI.mediaGrid, JSON.stringify({ runs, count: runs.length }, null, 2), {
        widget: 'media-grid',
        title: 'Trend runs',
        items: runs.map(runTile),
        total: runs.length,
        has_more: false,
      });
    }
  );

  server.tool(
    'cancel_trend_run',
    'Cancel a running trend run and release its unspent credits. Free-trial runs cannot be cancelled.',
    { run_id: z.string().min(1).max(128) },
    async ({ run_id }) => text(unwrap(await client.post(`/v1/trends/runs/${encodeURIComponent(run_id)}/cancel`, {})))
  );
}

module.exports = { registerTrendTools };

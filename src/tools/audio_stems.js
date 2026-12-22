/* ⛔ BACKWARD COMPATIBILITY: Tool names and arg names below are a PUBLIC
 * CONTRACT. Never rename, remove, or break an existing tool/arg. Full rules: ../index.js top-of-file.
 *
 * Audio stem separation — Kolbo's own pipeline, not a passthrough to one vendor.
 *
 * The backend runs prompted source separation in sequence (speech, then music, then
 * ambience), each pass working on the previous residual, so the layers stay disjoint.
 * mode="dialogue" stops after the speech pass (Dialogue + M&E only).
 *
 * These three routes answer INLINE — there is no job id and nothing to poll. Each call holds
 * its connection for the whole run, so they carry an explicit long request timeout rather
 * than the client default.
 */

const { z } = require('zod');
const { projectIdField } = require('./_shared');

// The API answers inline and its own socket ceiling is 10 minutes. Sit just above that so a
// server-side failure surfaces as the server's message instead of a client-side abort with
// no explanation. Matches the pattern used for other long single-request tools.
const STEMS_TIMEOUT_MS = 11 * 60 * 1000;

// For the case where the chat app gives up before we can say anything.
const TIMEOUT_NOTE =
  ' If the call times out, the job may still finish and be charged: look in Audio Studio in the Kolbo app before calling again (with generation_id a repeat is safe).';

/**
 * Post, and when the ANSWER is lost (gateway page, dropped connection, our own timeout) say what
 * that means: the server keeps working and charges. A failure the server reports itself has a JSON
 * body and was not charged, so it passes through unchanged.
 */
async function postStems(client, reqPath, body) {
  try {
    return await client.post(reqPath, body, { timeoutMs: STEMS_TIMEOUT_MS });
  } catch (err) {
    // mayHaveStarted = the connection dropped after the request left. No `data` = the body was not the API's JSON.
    const lost = err.mayHaveStarted || err.code === 'REQUEST_TIMEOUT'
      || (!err.data && (err.status >= 500 || err.status === 200));
    if (lost) {
      err.message = 'No answer arrived in time. The job may still finish on the server and be charged. '
        + (body.generation_id
          // The API claims the video: a repeat gets the saved layers, or "already in progress".
          ? 'The layers are saved on the video: call this tool again with the same generation_id in a minute or two, that is not charged twice.'
          : 'Do NOT call this tool again yet, a repeat runs and charges the same work twice. Finished layers appear in the Audio Studio history (https://app.kolbo.ai/audio-tools?tool=audio-studio): ask the user to look there in a few minutes, and run it again only if nothing arrived.');
    }
    throw err;
  }
}

const SOURCE_HINT =
  'Either a public media URL (audio or video — a Kolbo generation, an upload_media result, '
  + 'or any direct link) OR `generation_id` of a Kolbo video you already generated. '
  + 'Pass exactly one.';

function summarize(result) {
  return {
    layers: (result.layers || []).map((l) => ({ type: l.type, label: l.label, url: l.url })),
    ...(result.generation_id ? { generation_id: result.generation_id } : {}),
    ...(typeof result.credits_used === 'number' ? { credits_used: result.credits_used } : {}),
  };
}

function textResult(payload) {
  return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] };
}

/** One source, two accepted shapes. Reject "both" rather than silently preferring one. */
function buildBody({ audio_url, generation_id, project_id }, label) {
  if (!audio_url && !generation_id) {
    throw new Error(`${label}: provide audio_url (a media URL) or generation_id (a Kolbo video).`);
  }
  if (audio_url && generation_id) {
    throw new Error(`${label}: pass audio_url OR generation_id, not both — they are different sources and the result would be ambiguous.`);
  }
  const body = generation_id ? { generation_id } : { audio_url };
  if (project_id) body.project_id = project_id;
  return body;
}

function registerAudioStemTools(server, client) {
  // ─── separate_audio_stems ─────────────────────────────────────
  server.tool(
    'separate_audio_stems',
    'Split a soundtrack into separate audio layers: Dialogue, Music, Ambience, Effects, and a '
    + '"without dialogue" (M&E) track — Kolbo\'s own separation pipeline, built for dubbing, '
    + 'localisation, podcast cleanup and re-scoring. Use this whenever someone wants to '
    + 'remove/isolate speech, strip narration, mute the music, get a clean instrumental bed, '
    + 'or hand an editor stems. Speech, music and ambience are pulled out one after another, '
    + 'each from what the previous pass left, so the layers do not overlap. Pass '
    + 'mode="dialogue" when only the voice/background split is needed. Costs 5 credits. For a finer instrument split pass '
    + 'engine="seed-audio-1.5" with stems (1-6 of vocals, drums, bass, guitar, piano, strings, synth, sfx, other): Seed Audio 1.5 '
    + 'costs 20 credits per started input minute (default engine: 20 credits per started 30 s). Runs inline and '
    + 'returns the finished layer URLs (usually 20–90 seconds); there is nothing to poll. '
    + 'Sources up to 15 minutes long — trim longer files first. NOTE: there is no cache on the '
    + 'URL form, so calling it twice on the same file separates twice and bills twice.' + TIMEOUT_NOTE,
    {
      audio_url: z.string().optional()
        .describe('Public URL of the audio or video to separate. ' + SOURCE_HINT),
      generation_id: z.string().optional()
        .describe('ID of a Kolbo video generation to separate instead of a URL. Layers are also saved onto that generation, so a repeat call is free.'),
      project_id: projectIdField,
      engine: z.enum(['sam', 'seed-audio-1.5']).optional()
        .describe('Separation engine. Default (omit) or "sam": the standard Dialogue/Music/Ambience/Effects split. "seed-audio-1.5": Seed Audio 1.5 splits into the instrument stems named in `stems`; layer types/labels may use Seed Audio naming (speaker, bgm, sfx). Billed 20 credits per started input minute.'),
      stems: z.array(z.enum(['vocals', 'drums', 'bass', 'guitar', 'piano', 'strings', 'synth', 'sfx', 'other'])).min(1).max(6).optional()
        .describe('seed-audio-1.5 engine only: which 1-6 stems to extract, e.g. ["vocals","drums","bass"].'),
      mode: z.enum(['full', 'dialogue']).optional()
        .describe('"full" (default): Dialogue, Music, Ambience, Effects and M&E. "dialogue": one speech pass returning only Dialogue and the without-dialogue (M&E) track.'),
    },
    async ({ audio_url, generation_id, project_id, mode, engine, stems }) => {
      const body = buildBody({ audio_url, generation_id, project_id }, 'separate_audio_stems');
      if (mode) body.mode = mode;
      if (engine) body.engine = engine;
      if (stems) body.stems = stems;
      const result = await postStems(client, '/v1/audio/separate', body);
      return textResult({
        ...summarize(result),
        has_dialogue: result.has_dialogue,
        has_music: result.has_music,
        cached: result.cached || false,
        // The lane names are not self-explanatory to a caller seeing them for the first time.
        layer_guide: {
          dialogue: 'Speech only.',
          music: 'Score / song bed. Absent when the clip has no music.',
          ambience: 'Room tone / atmosphere. Present in mode="full".',
          sfx: 'Effects and Foley.',
          me: 'Everything except dialogue (M&E) — the track to dub over.',
          original: 'The untouched mix, for reference.',
        },
        next_steps: 'If voices are still faintly audible in the "me" layer, run clean_dialogue_leftovers on its URL. Ambience comes back as its own layer in mode="full"; for a dialogue-mode split, run separate_ambience on the "me" layer with source_type="me".',
      });
    },
  );

  // ─── clean_dialogue_leftovers ─────────────────────────────────
  server.tool(
    'clean_dialogue_leftovers',
    'Strip voices that are still faintly audible in a "without dialogue" (M&E) track produced '
    + 'by separate_audio_stems. Use it only when the user actually hears speech bleeding '
    + 'through — it is not part of the normal flow, and it trades fidelity to do its job '
    + '(each cleanup pass re-separates the bed, so the M&E comes back less faithful than the '
    + 'original split; it runs up to 3 passes until the voices are gone). Typical on dense crowd scenes; unnecessary on clean '
    + 'dialogue. Costs 17 credits, charged even when the track turns out to be already clean '
    + '(the analysis pass still runs) — the response says which happened. Runs inline.' + TIMEOUT_NOTE,
    {
      audio_url: z.string().optional()
        .describe('URL of the "me" / without-dialogue layer returned by separate_audio_stems.'),
      generation_id: z.string().optional()
        .describe('ID of a Kolbo video whose stems were already separated — cleans that generation\'s M&E layer in place.'),
      project_id: projectIdField,
    },
    async ({ audio_url, generation_id, project_id }) => {
      const body = buildBody({ audio_url, generation_id, project_id }, 'clean_dialogue_leftovers');
      const result = await postStems(client, '/v1/audio/clean-dialogue', body);
      return textResult({
        ...summarize(result),
        ...(result.passes !== undefined && { cleanup_passes: result.passes }),
        ...(result.already_clean !== undefined && { already_clean: result.already_clean }),
        cached: result.cached || false,
      });
    },
  );

  // ─── separate_ambience ────────────────────────────────────────
  server.tool(
    'separate_ambience',
    'Pull room tone / atmosphere out of an Effects or Music bed, leaving the hard effects '
    + 'behind. separate_audio_stems in its default "full" mode already returns an Ambience '
    + 'layer, so this is only needed for a dialogue-mode split, an older split, or a bed that '
    + 'still carries room tone. Run separate_audio_stems first '
    + 'and pass the resulting "sfx" (or "music") layer URL. Costs 17 credits, charged even '
    + 'when the bed turns out to have no separable ambience — the response reports '
    + 'skipped: true in that case. Runs inline.' + TIMEOUT_NOTE,
    {
      audio_url: z.string().optional()
        .describe('URL of the Effects ("sfx") or Music layer returned by separate_audio_stems.'),
      source_type: z.enum(['sfx', 'music', 'me']).optional()
        .describe('Which lane audio_url came from, so the leftover is labelled correctly. Default: "sfx".'),
      generation_id: z.string().optional()
        .describe('ID of a Kolbo video whose stems were already separated — picks the right source lane automatically.'),
      project_id: projectIdField,
    },
    async ({ audio_url, source_type, generation_id, project_id }) => {
      const body = buildBody({ audio_url, generation_id, project_id }, 'separate_ambience');
      if (source_type && !generation_id) body.source_type = source_type;
      const result = await postStems(client, '/v1/audio/ambience', body);
      return textResult({
        ...summarize(result),
        ...(result.skipped !== undefined && { skipped: result.skipped }),
        ...(result.levels && { levels_db: result.levels }),
        cached: result.cached || false,
      });
    },
  );
}

module.exports = { registerAudioStemTools };

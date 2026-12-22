/* ⛔ BACKWARD COMPATIBILITY: Tool names and arg names below are a PUBLIC
 * CONTRACT. Never rename, remove, or break an existing tool/arg — old cached
 * `npx @kolbo/mcp` installs in the wild will break silently. Add new tools or
 * new OPTIONAL args only. Full rules: ../index.js top-of-file and CLAUDE.md. */

const { z } = require('zod');
const { projectIdField } = require('./_shared');
const progress = require('../progress');
const { waitWindowMs } = require('../polling');

// The server answers 202 {status:'processing'} after ~85 s (Cloudflare cuts a request at 100 s) and
// keeps the run going; the SAME call again is free and returns the result once it is saved. Until
// 2026-11-29 this tool dropped that status, so the agent saw an empty result, gave up on a YouTube
// analysis that finished minutes later, or re-asked with a new prompt and paid twice.
const POLL_DEADLINE_MS = 12 * 60 * 1000;
async function postUntilReady(client, reqPath, body, { deadlineMs = POLL_DEADLINE_MS, sleep = progress.wait, now = Date.now } = {}) {
  const started = now();
  const left = () => deadlineMs - (now() - started);
  for (;;) {
    let result;
    try {
      result = await client.post(reqPath, body, { timeoutMs: Math.max(1000, Math.min(10 * 60 * 1000, left())) });
    } catch (err) {
      // We stopped listening, the server did not stop: the run goes on and is saved for the same call.
      if (err?.code !== 'REQUEST_TIMEOUT') throw err;
      return {
        status: 'processing',
        retry_after_seconds: 30,
        message: 'The analysis is still running. Make the same call again (same URL, prompt and settings) to get the result. It is charged once; the repeat call is free.',
      };
    }
    if (result?.status !== 'processing' || left() < 15000) return result;
    await progress.tick();
    const wait = Math.min(Math.max(Number(result.retry_after_seconds) || 30, 10), 60) * 1000;
    await sleep(Math.min(wait, left() - 5000)); // keep 5 s for one last look
  }
}

// Still running after the deadline: hand the agent the server's own instruction, never an empty result.
function processingText(result) {
  return JSON.stringify({ status: 'processing', retry_after_seconds: result.retry_after_seconds, message: result.message }, null, 2);
}

function registerAnalyzeTools(server, client, options = {}) {
  // The connector's host gives up after 60 s, so there the call hands back "processing" in time.
  const wait = () => ({ deadlineMs: options.apps === true ? waitWindowMs(options) : POLL_DEADLINE_MS });
  // ─── analyze_video ──────────────────────────────────────────
  // Kolbo's official video understanding. A long run answers 202 "processing"; postUntilReady repeats the call.
  server.tool(
    'analyze_video',
    'Understand a video with Kolbo\'s official video-understanding model (agentic Gemini: it navigates the timeline itself — frames, audio and transcript on demand — instead of sampling fixed frames, so long videos are cheap and timestamp / "when does X happen" / counting questions are answered directly). Pass a public https video URL or a YouTube URL plus an optional question in `prompt`; with no prompt you get an exhaustive description + verbatim transcript. Billed by the analyzer\'s real token usage. Local file → upload it first (create_upload_ticket / upload_media / media_upload_widget) and pass the returned URL. For subtitle files use transcribe_audio instead.',
    {
      video_url: z.string().optional().describe('Public https URL of the video (Kolbo media URL from upload_media / list_media, or any public file). Either this or youtube_url.'),
      youtube_url: z.string().optional().describe('A youtube.com / youtu.be link. Either this or video_url.'),
      prompt: z.string().optional().describe('The question or task about the video (e.g. "At what timestamp does the logo appear?", "Count how many people speak", "Summarize the three main arguments"). Omit for a full description + verbatim transcript.'),
      quality: z.enum(['standard', 'hq']).optional().describe('"standard" (default, Flash-Lite) or "hq" (Flash, higher accuracy, ~2.5x the token price). Use hq for short clips where precision matters.'),
      project_id: projectIdField,
    },
    async ({ video_url, youtube_url, prompt, quality, project_id }) => {
      if (!video_url && !youtube_url) {
        return { content: [{ type: 'text', text: 'Provide video_url or youtube_url. Local file? Upload it first (create_upload_ticket / upload_media / media_upload_widget) and pass the returned URL.' }], isError: true };
      }
      const result = await postUntilReady(client, '/v1/analyze/video', {
        ...(video_url ? { video_url } : {}),
        ...(youtube_url ? { youtube_url } : {}),
        ...(prompt ? { prompt } : {}),
        ...(quality ? { quality } : {}),
        ...(project_id ? { project_id } : {}),
      }, wait());
      if (result?.status === 'processing') return { content: [{ type: 'text', text: processingText(result) }] };
      return {
        content: [{
          type: 'text',
          text: JSON.stringify({
            analysis: result.analysis,
            model: result.model,
            agentic: result.agentic,
            usage: result.usage,
            credits_used: result.credits_used,
          }, null, 2),
        }],
      };
    }
  );

  // ─── analyze_audio ──────────────────────────────────────────
  // kolbo-api POST /v1/analyze/audio: same deep analyzer as analyze_video, audio only. Sync.
  server.tool(
    'analyze_audio',
    'Understand an audio track (or the sound of a video file) with Kolbo\'s media analyzer: speech, music, sound effects, mood and timing. Pass a public https audio_url (or video_url) and an optional question in `prompt`. Billed by the analyzer\'s real usage. YouTube links are not supported here; use analyze_video for those. For a subtitle file or a plain transcript use transcribe_audio.',
    {
      audio_url: z.string().optional().describe('Public https URL of the audio file. Either this or video_url.'),
      video_url: z.string().optional().describe('Public https URL of a video file whose sound to analyze. Either this or audio_url.'),
      prompt: z.string().max(2000).optional().describe('The question about the audio, e.g. "When does the music change mood?". Omit for a full analysis.'),
      project_id: projectIdField,
    },
    async ({ audio_url, video_url, prompt, project_id }) => {
      if (!audio_url && !video_url) {
        return { content: [{ type: 'text', text: 'Provide audio_url or video_url. Local file? Upload it first (create_upload_ticket / upload_media / media_upload_widget) and pass the returned URL.' }], isError: true };
      }
      const result = await postUntilReady(client, '/v1/analyze/audio', {
        ...(audio_url ? { audio_url } : {}),
        ...(video_url ? { video_url } : {}),
        ...(prompt ? { prompt } : {}),
        ...(project_id ? { project_id } : {}),
      }, wait());
      if (result?.status === 'processing') return { content: [{ type: 'text', text: processingText(result) }] };
      return {
        content: [{
          type: 'text',
          // /v1/analyze/audio returns the sections (summary, answer, music, transcript...) at the
          // top level, not under `analysis`/`audio`: picking those two fields returned only usage.
          text: JSON.stringify((({ success, ...rest }) => rest)(result || {}), null, 2),
        }],
      };
    }
  );
}

module.exports = { registerAnalyzeTools, postUntilReady };

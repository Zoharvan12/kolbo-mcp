/* ⛔ BACKWARD COMPATIBILITY: Tool names and arg names below are a PUBLIC
 * CONTRACT. Never rename, remove, or break an existing tool/arg — old cached
 * `npx @kolbo/mcp` installs in the wild will break silently. Add new tools or
 * new OPTIONAL args only. Full rules: ../index.js top-of-file and CLAUDE.md. */

'use strict';
/**
 * Meeting notes (the notetaker): read meetings, transcripts and notes, send the notetaker
 * into a call, make notes from an uploaded recording, edit, settings, minutes, and drafts.
 * SDK routes under /v1/meetings (kolbo-api docs/kolbo-notes-api.md, spec kolbo-forge T-0029).
 *
 * Registered by default; the backend answers 404 on every route while the feature is off for
 * the account. The hosted connector can pass `meetingNotes: false` to hide the tools; stdio
 * users can hide them with KOLBO_MEETING_NOTES=0. Safety hints live in src/toolAnnotations.js.
 */
const { z } = require('zod');
const { listResult } = require('../apps');

// The product name lives here only, so a rename is one line (Zohar 2026-12-13: Kolbo Notes was
// renamed Kolbo Meetings). Tool names stay neutral (meeting / notes / notetaker / booking).
const PRODUCT = 'Kolbo Meetings';
const DEFAULT_BOT_NAME = "Kolbo's Notetaker";
const PRICING = `${PRODUCT} counts every recorded or uploaded minute against the user's free monthly meeting minutes (see get_meeting_minutes), then charges 3 credits a minute.`;
const LANGUAGE = 'Notes are written in the language the meeting was held in (the user\'s Kolbo app language only when the talk has no clear one).';

const SOURCES = ['bot', 'extension', 'phone', 'upload', 'import'];
const IMPORT_SOURCES = ['fathom', 'fireflies', 'timeless'];
const DRAFT_KINDS = ['quote', 'creative_directions', 'fixes', 'follow_up_email'];
/** Same list as kolbo-api services/meetings/reminderTimes.js. */
const REMINDER_MINUTES = [15, 30, 60, 120, 180, 720, 1440, 2880, 10080];
const LIVE = new Set(['scheduled', 'joining', 'waiting_room', 'in_call', 'processing']);
const STATUS_LABEL = {
  scheduled: 'Scheduled', joining: 'Joining', waiting_room: 'Waiting room', in_call: 'Recording',
  processing: 'Writing notes', done: 'Ready', failed: 'Failed', cancelled: 'Cancelled',
};
const PLATFORM_LABEL = { meet: 'Google Meet', zoom: 'Zoom', teams: 'Teams' };
const SOURCE_LABEL = { bot: 'Notetaker', extension: 'Chrome', phone: 'Phone', upload: 'Upload', import: 'Imported' };

const meetingId = z.string().min(1).max(64).describe('Meeting id from list_meetings, send_notetaker or create_meeting_from_upload.');
const text = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });
// SDK routes answer { success, data }.
const unwrap = (r) => (r && typeof r === 'object' && 'data' in r ? r.data : r);
// Paths stay literal at each call site so scripts/check-parity.js can match them to the SDK routes.
const enc = encodeURIComponent;
const query = (o) => {
  const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]));
  return p.toString() ? `?${p}` : '';
};

function statusHint(m) {
  if (!m || !m.status) return undefined;
  if (LIVE.has(m.status)) return `Still in progress (${m.status}${m.status_message ? `: ${m.status_message}` : ''}). Call get_meeting again in a little while; the notes appear when status is "done".`;
  if (m.status === 'failed') return m.recording_url ? 'This meeting failed. retry_meeting re-runs the transcript and notes from its recording.' : 'This meeting failed and has no recording to retry from.';
  if (m.suggested_project && !m.project) return `Kobi suggests the project "${m.suggested_project.name}". Ask the user, then link it with update_meeting { project_id: "${m.suggested_project.id}" }.`;
  return undefined;
}

// A meeting without its transcript (that can run to thousands of lines): the count says it is there.
function meetingView(m) {
  if (!m || typeof m !== 'object') return m;
  const { transcript, ...rest } = m;
  const out = { ...rest };
  if (Array.isArray(transcript)) out.transcript_segments = transcript.length;
  const hint = statusHint(m);
  if (hint) out._hint = hint;
  return out;
}

const clock = (s) => {
  const t = Math.max(0, Math.floor(Number(s) || 0));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

function transcriptText(transcript, speakers) {
  const names = new Map((speakers || []).map(s => [s.label, s.name || s.label]));
  return (transcript || []).map(seg => `[${clock(seg.start)}] ${names.get(seg.speaker) || seg.speaker || 'Speaker'}: ${seg.text || ''}`).join('\n');
}

// 404 = no such meeting on this account. The feature being off is 403 FEATURE_NOT_ENABLED, whose
// message already names the connected account.
async function call(fn) {
  try { return unwrap(await fn()); } catch (err) {
    if (err && err.status === 404) err.message = `${err.message} (No such item on the connected Kolbo account. If the user can see it in the app, they may be signed in there with a different account: check_credits shows which account is connected here.)`;
    throw err;
  }
}

// ─── booking page helpers ─────────────────────────────────────
const BOOKING_GATE = 'The API answers CALENDAR_NOT_CONNECTED until Google Calendar is connected in Kolbo.';
// Every link comes twice (meet + app); the short meet.kolbo.ai one is the product's link (agents gave out the app one).
const LINK_RULE = 'Links come as meet (meet.kolbo.ai/...) and app (app.kolbo.ai/book/...): always give people the meet link.';
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/);
const INTERVAL = z.object({ start: HHMM.describe('"HH:MM"'), end: HHMM.describe('"HH:MM" (24:00 allowed)') });
const BOOKING_ID = z.string().min(1).max(64).describe('Booking id from list_bookings.');
const compact = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== undefined));
const EVENT_TYPE_FIELDS = (creating) => {
  const opt = (schema) => schema.optional();
  return {
    title: creating ? z.string().min(1).max(120).describe('Name of the call, e.g. "Intro call".') : opt(z.string().min(1).max(120)),
    slug: opt(z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(60).describe('Link part; made from the title when missing.')),
    description: opt(z.string().max(2000)),
    durations: opt(z.array(z.number().int().min(5).max(480)).min(1).max(6).describe('Lengths in minutes the guest can choose, e.g. [30] or [15, 30].')),
    default_duration: opt(z.number().int().min(5).max(480)),
    location: opt(z.object({ kind: z.enum(['google_meet', 'phone', 'in_person', 'link']), value: z.string().max(500).optional() }).describe('google_meet (default) makes a Meet link per booking; phone/in_person/link take value.')),
    buffer_before: opt(z.number().int().min(0).max(240)),
    buffer_after: opt(z.number().int().min(0).max(240)),
    min_notice_minutes: opt(z.number().int().min(0).max(43200)),
    days_ahead: opt(z.number().int().min(1).max(365)),
    daily_limit: opt(z.number().int().min(1).max(100).nullable()),
    slot_step: opt(z.number().int().min(5).max(240).nullable()),
    questions: opt(z.array(z.object({
      id: z.string().max(40).optional(), label: z.string().min(1).max(200),
      type: z.enum(['short', 'long', 'dropdown', 'phone']), required: z.boolean().optional(),
      options: z.array(z.string().min(1).max(100)).max(20).optional(),
    })).max(10).describe('Extra questions (name and email are always asked). The list replaces the current questions: to add one, send the existing ones too.')),
    notetaker: opt(z.enum(['follow', 'always', 'never']).describe('follow = the user\'s auto-join setting; always / never for these bookings.')),
    project_id: opt(z.string().max(64).nullable().describe('Project the meetings and notes go to.')),
    prep_brief: opt(z.boolean().describe('Kobi writes a prep brief before each call.')),
    reminder_minutes: opt(z.array(z.number().int()).max(3).nullable().describe(`When the reminder emails of this event type go out, in minutes before the call: up to 3 of ${REMINDER_MINUTES.join(', ')}. null = the times in the user's settings, [] = none.`)),
    hidden: opt(z.boolean()),
    active: opt(z.boolean()),
    guest_can_cancel: opt(z.boolean()),
    guest_can_reschedule: opt(z.boolean()),
    change_notice_minutes: opt(z.number().int().min(0).max(43200).describe('No guest cancel/reschedule this close to the start.')),
    cancel_reason: opt(z.enum(['optional', 'host', 'guest', 'both']).describe('Who must give a reason to cancel.')),
    max_active_bookings_per_guest: opt(z.number().int().min(1).max(20)),
  };
};

// An import job with a plain next step for the agent.
function importView(job) {
  if (!job) return { job: null, hint: 'No import yet. Start one with import_meetings.' };
  const c = job.counts || {};
  let hint;
  if (job.status === 'queued' || job.status === 'running') {
    hint = job.phase === 'counting'
      ? 'Counting the meetings in the range first. Call get_meeting_import again in a minute.'
      : `Importing: ${c.imported || 0} imported${Number.isFinite(c.total) ? ` of ${c.total}${c.total_more ? '+' : ''}` : ''}, notes written for ${c.summarized || 0}. Call get_meeting_import again in a minute.`;
    if (job.waiting_until) hint += ` The source asked us to slow down; it continues by ${job.waiting_until}.`;
  } else if (job.status === 'done') {
    hint = job.source === 'fathom' && !c.imported && !c.skipped && !c.failed
      ? 'No meetings were found. Ask the user whether recorded_by is the email they record with in Fathom, or run it again with scope "all".'
      : job.more
      ? 'This run stopped at its limit and older meetings remain. Run import_meetings again with the same key to continue; meetings already imported are skipped.'
      : 'Done. The meetings are in list_meetings { source: "import" }, and ask_meetings can answer about them (all together: the 60 meetings added last; an older one: pass its meeting_id).';
  } else if (job.status === 'failed') {
    hint = job.error ? `Failed: ${job.error}` : 'Failed. Try import_meetings again; meetings already imported are skipped.';
  } else if (job.status === 'stopped') {
    hint = 'Stopped. Meetings imported so far stay. import_meetings starts again and skips them.';
  }
  return { job, ...(hint ? { hint } : {}) };
}

function registerMeetingTools(server, client) {
  // ─── reading ────────────────────────────────────────────────
  server.tool(
    'list_meetings',
    `List the user's meetings in ${PRODUCT} (their meeting notetaker), newest first: title, status, how it was captured (notetaker bot, Chrome extension, phone or upload), platform, date, length, linked project. Filter by title (q), project_id or source. Use get_meeting for the notes and get_meeting_transcript for what was said. ${LANGUAGE}`,
    {
      page: z.number().int().min(1).optional().describe('Page, 1-based. Default 1.'),
      limit: z.number().int().min(1).max(50).optional().describe('Meetings per page, max 50. Default 20.'),
      q: z.string().max(200).optional().describe('Words from the meeting title. Titles only: it does not look in the notes, the transcript or the participants, so no result does not mean there was no such meeting. For a person or a topic use ask_meetings, or list without q and read the rows.'),
      project_id: z.string().max(64).optional().describe('Only meetings linked to this project (id from list_projects).'),
      source: z.enum(SOURCES).optional().describe('Only meetings captured this way: bot (notetaker in the call), extension (Chrome, no bot), phone, upload, import (brought in from another notetaker with import_meetings).'),
    },
    async ({ page, limit, q, project_id, source }) => {
      const search = query({ page, limit, q, project_id, source });
      const r = await call(() => client.get(`/v1/meetings${search}`)) || {};
      const meetings = r.meetings || [];
      const cur = r.page || page || 1;
      const per = r.limit || limit || 20;
      const payload = { meetings, page: cur, limit: per, total: r.total ?? meetings.length };
      const more = typeof r.total === 'number' ? cur * per < r.total : meetings.length >= per;
      return listResult(JSON.stringify(payload, null, 2), {
        widget: 'list',
        title: `${PRODUCT}: meetings`,
        ...payload,
        items: meetings.map(m => ({
          id: m.id,
          title: m.title || 'Untitled meeting',
          subtitle: [
            String(m.started_at || m.join_at || m.created_at || '').slice(0, 16).replace('T', ' '),
            PLATFORM_LABEL[m.platform] || SOURCE_LABEL[m.source],
            m.duration_seconds ? `${Math.round(m.duration_seconds / 60)} min` : null,
            m.project && m.project.name,
          ].filter(Boolean).join(' · '),
          badge: STATUS_LABEL[m.status] || m.status,
        })),
        page_tool: 'list_meetings',
        next_args: more ? { page: cur + 1, limit: per, q, project_id, source } : undefined,
      });
    }
  );

  server.tool(
    'get_meeting',
    `Read one ${PRODUCT} meeting: status, the notes (overview, keywords, outline with timestamps in seconds, decisions, action items with owner and due date), speakers with talk time, participants, linked or suggested project, the recording link, the public link when it is shared, minutes used and credits charged. The transcript is left out (transcript_segments says how long it is): call get_meeting_transcript for it. While the notetaker is still in the call or writing notes, status is not "done"; call again later. ${LANGUAGE}`,
    { meeting_id: meetingId },
    async ({ meeting_id }) => {
      const r = await call(() => client.get(`/v1/meetings/${enc(meeting_id)}`)) || {};
      return text(meetingView(r.meeting || r));
    }
  );

  server.tool(
    'get_meeting_transcript',
    `Read the full transcript of a ${PRODUCT} meeting with speaker names and timestamps. format "text" (default) gives one line per turn ("[12:04] Dana Levi: ..."), "json" gives the raw segments (speaker, start, end in seconds, text) and the speaker list. Use rename_meeting_speakers when a speaker is still "Speaker 1".`,
    {
      meeting_id: meetingId,
      format: z.enum(['text', 'json']).optional().describe('text (default, compact) or json (raw segments).'),
    },
    async ({ meeting_id, format }) => {
      const r = await call(() => client.get(`/v1/meetings/${enc(meeting_id)}/transcript`)) || {};
      if (format === 'json') return text({ transcript: r.transcript || [], speakers: r.speakers || [] });
      const speakers = (r.speakers || []).map(s => ({ label: s.label, name: s.name || null, confirmed: !!s.confirmed }));
      const body = transcriptText(r.transcript, r.speakers);
      return { content: [{ type: 'text', text: `${JSON.stringify({ speakers }, null, 2)}\n\n${body || '(no transcript yet)'}` }] };
    }
  );

  server.tool(
    'ask_meetings',
    `Ask Kobi a question about the user's ${PRODUCT} meetings ("what did Dana say about the budget?", "which deadlines did we agree last week?"). Without meeting_id it reads the notes of the 60 meetings added last, not their transcripts: never tell the user something was not said, or that no such meeting exists, from this alone. For an older meeting or for exact words, find it with list_meetings and ask again with its meeting_id. An empty answer means there are no finished meetings yet. Answers come with citations (meeting id, title and the second in the recording). Nothing is saved.`,
    {
      question: z.string().min(1).max(2000).describe('The question, in the user\'s words.'),
      meeting_id: z.string().max(64).optional().describe('Ask about this meeting only: reads its full transcript, whatever its age. Omit to ask over the notes of the 60 meetings added last.'),
    },
    async ({ question, meeting_id }) => text(await call(() => client.post('/v1/meetings/ask', { question, ...(meeting_id ? { meeting_id } : {}) })))
  );

  server.tool(
    'list_upcoming_meetings',
    `List the user's calendar meetings with a video link in the next 7 days and whether the ${PRODUCT} notetaker will join each one (enabled), whether its guests get reminder emails (reminders: available, on, minutes), with the event_id and start to pass to toggle_calendar_meeting. connected:false means no calendar is connected yet (the user connects Google Calendar in the Kolbo app). ${PRICING}`,
    {},
    async () => text(await call(() => client.get('/v1/meetings/upcoming')))
  );

  // ─── capture ────────────────────────────────────────────────
  server.tool(
    'send_notetaker',
    `Send the ${PRODUCT} notetaker into a Zoom, Google Meet or Microsoft Teams call, now or at join_at. It joins under the user's bot name (default "${DEFAULT_BOT_NAME}"), posts one chat line saying it is recording for the user, records the audio, then writes the transcript with speaker names, notes and action items and saves the meeting to Kobi's memory. ${PRICING} It needs free minutes left or at least 3 credits to start; a notetaker that is never let in costs nothing. ${LANGUAGE} Returns the meeting: follow it with get_meeting.`,
    {
      meeting_url: z.string().min(8).max(2000).describe('The meeting link (https://zoom.us/..., https://meet.google.com/..., https://teams.microsoft.com/... or teams.live.com).'),
      title: z.string().max(200).optional().describe('Meeting title. Omit to name it from the call.'),
      project_id: z.string().max(64).optional().describe('Link the meeting to this project (id from list_projects).'),
      join_at: z.string().max(40).optional().describe('ISO 8601 date-time with the timezone offset to join later, e.g. 2026-12-14T09:00:00+02:00. The offset is required: a time without one is read as UTC and the notetaker comes hours off. A time that has passed joins now. Omit to join now.'),
    },
    async ({ meeting_url, title, project_id, join_at }) => {
      if (!/^https:\/\//i.test(meeting_url)) throw new Error('meeting_url must be the full https:// meeting link.');
      const r = await call(() => client.post('/v1/meetings/bot', { meeting_url, ...(title ? { title } : {}), ...(project_id ? { project_id } : {}), ...(join_at ? { join_at } : {}) })) || {};
      return text({ meeting: meetingView(r.meeting || r) });
    }
  );

  server.tool(
    'stop_notetaker',
    `Make the ${PRODUCT} notetaker leave a call now (the recording so far is kept and turned into notes), or cancel one that has not joined yet. Confirm with the user first.`,
    { meeting_id: meetingId },
    async ({ meeting_id }) => {
      const r = await call(() => client.post(`/v1/meetings/${enc(meeting_id)}/stop`, {})) || {};
      return text({ meeting: meetingView(r.meeting || r) });
    }
  );

  server.tool(
    'create_meeting_from_upload',
    `Make ${PRODUCT} notes from a recorded meeting file (audio or video): transcript with speakers, notes, action items, saved to Kobi's memory. Pass exactly one of upload_id or media_url. upload_id: upload the file with purpose "meeting", which keeps the recording private (on a local install upload_media { source: <absolute path>, purpose: "meeting" }; with shell access create_upload_ticket { purpose: "meeting", filename, size_bytes }, PUT the parts, then finish_large_upload { action: "complete" }) and pass the upload_id it returns. media_url: a file already stored in Kolbo, such as a link from list_media; on the claude.ai connector, where local files are out of reach, have the user pick the file with media_upload_widget first and pass the link it returns. Links from other sites are refused. Sending the same upload_id or media_url again returns the same meeting. ${PRICING} ${LANGUAGE}`,
    {
      upload_id: z.string().min(1).max(64).optional().describe('upload_id of a completed upload with purpose "meeting" (purpose "transcription" also works, but puts the file in the media library). Give this or media_url, not both.'),
      media_url: z.string().url().max(2048).optional().describe('Link to a recording already stored in Kolbo (from media_upload_widget, upload_media or list_media). Give this or upload_id, not both.'),
      title: z.string().max(200).optional().describe('Meeting title.'),
      project_id: z.string().max(64).optional().describe('Link the meeting to this project (id from list_projects).'),
      started_at: z.string().max(40).optional().describe('ISO 8601 date-time the meeting took place, if known.'),
      participants: z.array(z.object({
        name: z.string().min(1).max(100),
        email: z.string().max(200).optional(),
      })).max(50).optional().describe('Who was in the meeting, if known. Helps name the speakers.'),
    },
    async ({ upload_id, media_url, title, project_id, started_at, participants }) => {
      if (!upload_id === !media_url) throw new Error('Pass exactly one of upload_id or media_url.');
      const body = { ...(upload_id ? { upload_id } : { media_url }), source: 'upload', ...(title ? { title } : {}), ...(project_id ? { project_id } : {}), ...(started_at ? { started_at } : {}), ...(participants && participants.length ? { participants } : {}) };
      const r = await call(() => client.post('/v1/meetings/upload', body)) || {};
      return text({ meeting: meetingView(r.meeting || r) });
    }
  );

  // ─── importing past meetings from another notetaker ─────────
  // The key is sent once over the API, stored encrypted only while the job runs, never returned.
  server.tool(
    'import_meetings',
    `Bring the user's past meetings from another notetaker (Fathom, Fireflies or Timeless) into ${PRODUCT}: each one arrives with its transcript, speakers and date (and its recording, except from Fathom), gets ${PRODUCT} notes, and Kobi can search and answer about it like any other meeting. Free: no meeting minutes, no credits. Needs the user's own API key from that service (Fathom: Settings, then API Access, at fathom.video/customize; Fireflies: Integrations, then Fireflies API; Timeless: my.timeless.day/api-token). Ask the user for the key and use it only here; never repeat it back, log it or store it anywhere. Kolbo keeps it encrypted only while the import runs and deletes it when the import ends. Meetings already imported are skipped, so running it again is safe. One import at a time; it runs in the background, so follow it with get_meeting_import. Leave from out to import everything, or pass a date to import only meetings since then.`,
    {
      source: z.enum(IMPORT_SOURCES).describe('The notetaker to import from: fathom, fireflies or timeless.'),
      api_key: z.string().min(8).max(500).describe("The user's API key for that service. Sent once, kept encrypted only while the import runs, never returned."),
      from: z.string().max(40).optional().describe('ISO 8601 date: import only meetings since then. Omit for all of them.'),
      project_id: z.string().max(64).optional().describe('Link every imported meeting to this project (id from list_projects).'),
      scope: z.enum(['mine', 'all']).optional().describe('Fathom only. mine (default): only meetings the user recorded, needs recorded_by. all: also meetings recorded by others in their Fathom team.'),
      recorded_by: z.string().max(254).optional().describe('Fathom only, required unless scope is all: the email the user records with in Fathom. Ask the user; do not guess it.'),
    },
    async ({ source, api_key, from, project_id, scope, recorded_by }) => {
      const body = {
        source, api_key, ...(from ? { from } : {}), ...(project_id ? { project_id } : {}),
        ...(source === 'fathom' ? { ...(scope ? { scope } : {}), ...(recorded_by && scope !== 'all' ? { recorded_by } : {}) } : {}),
      };
      const r = await call(() => client.post('/v1/meetings/import', body)) || {};
      return text(importView(r.job));
    }
  );

  server.tool(
    'get_meeting_import',
    `Progress of the user's latest ${PRODUCT} import (see import_meetings): status (queued, running, done, stopped, failed), how many meetings the range holds (counts.total, null while still counting), how many were imported, skipped as already there or failed, and how many have their notes written (counts.summarized). While it runs, call again in a minute.`,
    {},
    async () => {
      const r = await call(() => client.get('/v1/meetings/import')) || {};
      return text(importView(r.job));
    }
  );

  server.tool(
    'stop_meeting_import',
    `Stop the user's running ${PRODUCT} import. Meetings already imported stay; the stored API key is deleted. Confirm with the user first.`,
    {},
    async () => {
      const r = await call(() => client.post('/v1/meetings/import/stop', {})) || {};
      return text(importView(r.job));
    }
  );

  server.tool(
    'retry_meeting',
    `Re-run the transcript and notes for a failed ${PRODUCT} meeting that still has its recording. Its minutes count once it finishes (free monthly meeting minutes first, then 3 credits a minute). ${LANGUAGE}`,
    { meeting_id: meetingId },
    async ({ meeting_id }) => {
      const r = await call(() => client.post(`/v1/meetings/${enc(meeting_id)}/retry`, {})) || {};
      return text({ meeting: meetingView(r.meeting || r) });
    }
  );

  // ─── editing ────────────────────────────────────────────────
  server.tool(
    'update_meeting',
    `Rename a ${PRODUCT} meeting, change its project (project_id links it, also how to accept Kobi's suggested_project; null unlinks it), or keep it out of the user's Google Drive / Dropbox (save_to_storage: false).`,
    {
      meeting_id: meetingId,
      title: z.string().min(1).max(200).optional().describe('New title.'),
      project_id: z.string().max(64).nullable().optional().describe('Project id from list_projects to link, or null to unlink.'),
      save_to_storage: z.boolean().optional().describe('false = never save this meeting to the Drive / Dropbox (a copy already there stays); true = save it again.'),
    },
    async ({ meeting_id, title, project_id, save_to_storage }) => {
      const body = { ...(title !== undefined ? { title } : {}), ...(project_id !== undefined ? { project_id } : {}), ...(save_to_storage !== undefined ? { sync: save_to_storage } : {}) };
      if (!Object.keys(body).length) throw new Error('Pass title, project_id or save_to_storage.');
      const r = await call(() => client.patch(`/v1/meetings/${enc(meeting_id)}`, body)) || {};
      return text({ meeting: meetingView(r.meeting || r) });
    }
  );

  server.tool(
    'share_meeting',
    `Make a public link to one ${PRODUCT} meeting, or change what its link shows. Anyone with the link can open it without an account. It shows the summary, the transcript and the recording unless include_transcript or include_recording is false. Calling it again keeps the same link. Use it only when the user asks to share the meeting, tell them that anyone with the link can see it, and give them the url. The meeting's notes must be ready. unshare_meeting turns the link off.`,
    {
      meeting_id: meetingId,
      include_transcript: z.boolean().optional().describe('Show the transcript on the page. A new link shows it; omit to keep the current choice.'),
      include_recording: z.boolean().optional().describe('Show the recording on the page. A new link shows it; omit to keep the current choice.'),
    },
    async ({ meeting_id, include_transcript, include_recording }) => text(await call(() => client.put(`/v1/meetings/${enc(meeting_id)}/share`, compact({ enabled: true, include_transcript, include_recording }))))
  );

  server.tool(
    'unshare_meeting',
    `Turn off the public link of a ${PRODUCT} meeting. The link stops working at once; sharing again makes a new one. get_meeting shows the current link under share.`,
    { meeting_id: meetingId },
    async ({ meeting_id }) => text(await call(() => client.put(`/v1/meetings/${enc(meeting_id)}/share`, { enabled: false })))
  );

  server.tool(
    'rename_meeting_speakers',
    `Put real names on the speakers of a ${PRODUCT} meeting, e.g. { "Speaker 1": "Dana Levi" }; the names are marked confirmed and used in the transcript and notes. Speaker labels come from get_meeting or get_meeting_transcript.`,
    {
      meeting_id: meetingId,
      names: z.record(z.string(), z.string().min(1).max(100)).describe('Map of speaker label to name, e.g. {"Speaker 1": "Dana Levi", "Speaker 2": "Avi"}.'),
    },
    async ({ meeting_id, names }) => {
      if (!names || !Object.keys(names).length) throw new Error('Pass at least one speaker name.');
      const r = await call(() => client.patch(`/v1/meetings/${enc(meeting_id)}/speakers`, { names })) || {};
      return text({ meeting: meetingView(r.meeting || r) });
    }
  );

  server.tool(
    'delete_meeting',
    `Delete a ${PRODUCT} meeting with its recording, transcript, notes and the memory entry Kobi saved from it. Treat it as permanent: ALWAYS ask the user to confirm first.`,
    { meeting_id: meetingId },
    async ({ meeting_id }) => text(await call(() => client.delete(`/v1/meetings/${enc(meeting_id)}`)))
  );

  // ─── settings and minutes ───────────────────────────────────
  server.tool(
    'get_notes_settings',
    `Read the user's ${PRODUCT} settings: bot_name (the name the notetaker shows in calls), auto_join (all = every calendar meeting with a video link, organizer = only meetings they organize, manual = only when sent), email_recap, save_to_memory (Kobi's memory), suggest_project, reminders (the emails before a call: minutes, email_me, calendar_meetings), and where meetings are saved: drive_sync, dropbox_sync, sync_include and the picked folders. get_meeting_storage tells how the saving is going.`,
    {},
    async () => text(await call(() => client.get('/v1/meetings/settings')))
  );

  server.tool(
    'update_notes_settings',
    `Change the user's ${PRODUCT} settings; pass only what changes. auto_join decides which calendar meetings the notetaker joins on its own (all, organizer or manual), and every joined meeting uses minutes: ${PRICING} Confirm with the user before changing auto_join, and before turning on reminders.calendar_meetings: it emails other people.`,
    {
      bot_name: z.string().min(1).max(60).optional().describe(`Name the notetaker shows in the call (plain text, max 60). Default "${DEFAULT_BOT_NAME}".`),
      auto_join: z.enum(['all', 'organizer', 'manual']).optional().describe('all = every calendar meeting with a video link; organizer = only meetings the user organizes; manual = only when sent with send_notetaker.'),
      email_recap: z.boolean().optional().describe('Email the user a recap after each meeting.'),
      drive_sync: z.boolean().optional().describe('Save every new meeting as a Google Doc in the user\'s Google Drive, in a folder per project (needs the Drive connection, made in the Kolbo app).'),
      dropbox_sync: z.boolean().optional().describe('Save every new meeting as a Word file in the user\'s Dropbox, in a folder per project (needs the Dropbox connection, made in the Kolbo app).'),
      sync_dropbox_folder: z.object({ path: z.string().max(1000) }).nullable().optional().describe('Dropbox folder to save into, e.g. {"path": "/Work/Calls"} (list them with list_dropbox_folders; "" = the top). null = a "Kolbo Meetings" folder. The Google Drive folder is picked in the Kolbo app, because Google only opens folders picked there.'),
      sync_include: z.object({ transcript: z.boolean().optional(), summary: z.boolean().optional(), recording: z.boolean().optional() }).optional().describe('What a saved meeting holds; at least one stays on. Default: the full transcript only.'),
      reminders: z.object({
        minutes: z.array(z.number().int()).max(3).optional().describe(`Minutes before the call, up to 3 of ${REMINDER_MINUTES.join(', ')} (1440 = a day). [] = no reminders. Default [1440, 60].`),
        email_me: z.boolean().optional().describe('The user gets the reminders too (default true).'),
        calendar_meetings: z.boolean().optional().describe('Also email the guests of other calendar meetings the user organizes that have a video link (default false). Calls booked through the booking page are always reminded.'),
      }).optional().describe('Email reminders to the guests, and to the user, before a call.'),
      save_to_memory: z.boolean().optional().describe('Save every finished meeting to Kobi\'s memory (and the project brain when a project is linked).'),
      suggest_project: z.boolean().optional().describe('Let Kobi suggest a project for each meeting.'),
    },
    async (args) => {
      const body = Object.fromEntries(Object.entries(args || {}).filter(([, v]) => v !== undefined));
      if (!Object.keys(body).length) throw new Error('Pass at least one setting to change.');
      return text(await call(() => client.put('/v1/meetings/settings', body)));
    }
  );

  server.tool(
    'toggle_calendar_meeting',
    `Change one upcoming calendar meeting: whether the ${PRODUCT} notetaker joins it (enabled), overriding auto_join, and whether its guests get reminder emails (reminders). Pass event_id and start exactly as list_upcoming_meetings returns them, and at least one of the two. Turning reminders on emails the guests, so confirm it with the user. ${PRICING}`,
    {
      event_id: z.string().min(1).max(1024).describe('event_id from list_upcoming_meetings.'),
      enabled: z.boolean().optional().describe('true = the notetaker joins this meeting, false = it skips it.'),
      reminders: z.boolean().optional().describe('true = email its guests before the meeting at the times in the settings, false = do not. Only for a meeting whose reminders.available is true.'),
      start: z.string().min(1).max(40).describe('The event start (ISO 8601) from list_upcoming_meetings.'),
    },
    async ({ event_id, enabled, reminders, start }) => {
      if (enabled === undefined && reminders === undefined) throw new Error('Pass enabled, reminders or both.');
      return text(await call(() => client.post(`/v1/meetings/upcoming/${enc(event_id)}/toggle`, { ...(enabled === undefined ? {} : { enabled }), ...(reminders === undefined ? {} : { reminders }), start })));
    }
  );

  // ─── saving to the user's own Google Drive / Dropbox ─────────
  server.tool(
    'get_meeting_storage',
    `Where the user's ${PRODUCT} meetings are saved: for drive and dropbox whether it is connected and on, the folder, how many are saved, pending, failed or not saved yet (past), and a problem only the user can fix (reconnect, storage full, folder gone). Turn a place on with update_notes_settings.`,
    {},
    async () => text(await call(() => client.get('/v1/meetings/sync')))
  );

  server.tool(
    'save_meeting_to_storage',
    `Save finished ${PRODUCT} meetings to the Google Drive and / or Dropbox that is switched on: pass meeting_id for one meeting (this also brings back a file the user deleted), or past: true for every finished meeting that is not saved yet (can be hundreds of files, so confirm with the user). Runs in the background; follow it with get_meeting_storage.`,
    {
      meeting_id: z.string().min(1).max(64).optional().describe('One meeting.'),
      past: z.literal(true).optional().describe('Every finished meeting that is not saved yet.'),
    },
    async ({ meeting_id, past }) => {
      if (!meeting_id === !past) throw new Error('Pass either meeting_id or past: true.');
      return text(await call(() => client.post(past ? '/v1/meetings/sync/past' : `/v1/meetings/${enc(meeting_id)}/sync`, {})));
    }
  );

  server.tool(
    'list_dropbox_folders',
    `List the folders inside one folder of the user's connected Dropbox, to pick where ${PRODUCT} saves meetings (update_notes_settings sync_dropbox_folder).`,
    { path: z.string().max(1000).optional().describe('The folder to look in, e.g. "/Work". Omit for the top.') },
    async ({ path }) => text(await call(() => client.get(`/v1/meetings/sync/dropbox/folders${query({ path })}`)))
  );

  server.tool(
    'get_meeting_minutes',
    `How many free ${PRODUCT} meeting minutes the user has this month: free_minutes, used_minutes, remaining_minutes, when they reset (resets_at, with the billing cycle) and credits_per_minute after that (3). chrome_store_url is where to add the free Chrome recorder (${PRODUCT} for Chrome): it records the meeting tab and the microphone, with no bot in the call; give this link when the user asks how to install it. Every capture path counts the same: notetaker, Chrome extension, phone or upload.`,
    {},
    async () => text(await call(() => client.get('/v1/meetings/minutes')))
  );

  // ─── create from a meeting ──────────────────────────────────
  server.tool(
    'draft_from_meeting',
    `Draft something from a ${PRODUCT} meeting using the meeting and Kobi's memory. kind: quote (items and quantities that were discussed; a price is filled only when it was said in the meeting or Kobi knows it, otherwise left empty), creative_directions (a brief), fixes (every change that was asked for, as a checklist), follow_up_email (recap, decisions, next steps). Returns markdown (and items for a quote) for the user to edit; nothing is sent or saved. Written in the meeting's language. To keep it, save it with create_doc.`,
    {
      meeting_id: meetingId,
      kind: z.enum(DRAFT_KINDS).describe('quote | creative_directions | fixes | follow_up_email'),
    },
    async ({ meeting_id, kind }) => text(await call(() => client.post(`/v1/meetings/${enc(meeting_id)}/drafts`, { kind })))
  );

  // ─── booking pages (a free cal.com-style page: meet.kolbo.ai/<handle>) ─────
  // SDK routes /v1/meetings/booking/* (kolbo-api docs/kolbo-meetings-booking-api.md).
  server.tool(
    'get_booking_page',
    `Read the user's ${PRODUCT} booking page setup: whether Google Calendar is connected, the handle, profile (name, welcome line, time zone, weekly hours, date overrides, busy calendars, the calendar bookings go to), whether paid branding is allowed, and the public links (meet.kolbo.ai/<handle>, also app.kolbo.ai/book/<handle>). ${LINK_RULE} Guests pick a free time there and the meeting lands on the user's Google Calendar with a Meet link; the notetaker and a Kobi prep brief follow. ${BOOKING_GATE}`,
    {},
    async () => text(await call(() => client.get('/v1/meetings/booking')))
  );

  server.tool(
    'check_booking_handle',
    `Check whether a handle is free for the user's booking page link (lowercase letters, digits and dashes, 3+ characters). Answers available plus a reason: invalid, taken, reserved or yours. (${PRODUCT} booking pages)`,
    { handle: z.string().min(1).max(60).describe('The handle to check, e.g. "dana".') },
    async ({ handle }) => text(await call(() => client.get(`/v1/meetings/booking/handle/check${query({ handle })}`)))
  );

  server.tool(
    'update_booking_profile',
    `Set up the user's ${PRODUCT} booking page; pass only what changes. The handle is the public link name (also the community profile name); changing it later breaks links already shared. Needs Google Calendar connected.`,
    {
      handle: z.string().min(3).max(60).optional().describe('Public link name (meet.kolbo.ai/<handle>). Check it first with check_booking_handle; changing it breaks links already shared.'),
      display_name: z.string().min(1).max(80).optional().describe('Name guests see.'),
      welcome: z.string().max(500).optional().describe('Short welcome line on the page.'),
      time_zone: z.string().min(1).max(64).optional().describe('IANA time zone of the weekly hours, e.g. "Asia/Jerusalem".'),
      busy_calendar_ids: z.array(z.string().min(1).max(256)).max(20).optional().describe('Google calendar ids whose events count as busy (list_booking_calendars). The list replaces the current one.'),
      target_calendar_id: z.string().min(1).max(256).optional().describe('Google calendar id that receives new bookings.'),
    },
    async (args) => text(await call(() => client.put('/v1/meetings/booking/profile', compact(args))))
  );

  server.tool(
    'update_booking_availability',
    `Set the weekly hours and date overrides of the user's booking page; pass only what changes: weekdays and dates you leave out stay as they are. weekly maps sun..sat to lists of {start, end} in 24 h "HH:MM" (an empty list = closed that weekday). overrides set single dates: {date: "YYYY-MM-DD", intervals: [...]} (empty intervals = off that day, null = remove the date so the weekly hours apply again). Guests only ever see free times, never what is on the calendar. (${PRODUCT} booking pages)`,
    {
      time_zone: z.string().min(1).max(64).optional().describe('IANA time zone the hours are in.'),
      weekly: z.object(Object.fromEntries(WEEKDAYS.map((d) => [d, z.array(INTERVAL).max(10).optional()]))).optional().describe('Weekly hours per weekday (sun, mon, tue, wed, thu, fri, sat).'),
      overrides: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), intervals: z.array(INTERVAL).max(10).nullable().describe('Hours on that date; [] = day off, null = remove the override.') })).max(200).optional().describe('Dates to add, change or remove; other dates stay.'),
    },
    async (args) => text(await call(() => client.put('/v1/meetings/booking/availability', compact(args))))
  );

  server.tool(
    'update_booking_branding',
    `Brand the user's booking page (paid plans, Starter and up): logo_url and cover_url (https images already uploaded to Kolbo), accent_color (hex, paints the main button and the picked time), theme (light or dark) and hide_powered_by. On the free plan the API answers FEATURE_REQUIRES_PLAN and the page keeps the Kolbo look. (${PRODUCT} booking pages)`,
    {
      logo_url: z.string().url().max(2048).nullable().optional().describe('Kolbo-hosted image URL, or null to remove.'),
      cover_url: z.string().url().max(2048).nullable().optional().describe('Kolbo-hosted image URL, or null to remove.'),
      accent_color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional().describe('Hex colour like "#8b5cf6", or null for the Kolbo default.'),
      theme: z.enum(['light', 'dark']).nullable().optional().describe('Page theme; null follows the guest\'s device.'),
      hide_powered_by: z.boolean().optional().describe('Hide "Powered by Kolbo".'),
    },
    async (args) => text(await call(() => client.put('/v1/meetings/booking/branding', compact(args))))
  );

  server.tool(
    'list_booking_calendars',
    `List the Google calendars the user can use for the booking page (id, name, primary, access), to pick which count as busy and which receives bookings. (${PRODUCT} booking pages)`,
    {},
    async () => text(await call(() => client.get('/v1/meetings/booking/calendars')))
  );

  server.tool(
    'list_booking_event_types',
    `List the user's booking event types (one per kind of call: title, slug, durations, location, limits, cancel and reschedule rules, hidden/active, and the public links). ${LINK_RULE} (${PRODUCT} booking pages)`,
    {},
    async () => text(await call(() => client.get('/v1/meetings/booking/event-types')))
  );

  server.tool(
    'create_booking_event_type',
    `Create a ${PRODUCT} booking event type (a kind of call guests can book). Only title is needed; the rest has sensible defaults (30 min, Google Meet, 2 h notice, 60 days ahead, guests may cancel and reschedule). Answers the event type with its public links. ${BOOKING_GATE}`,
    EVENT_TYPE_FIELDS(true),
    async (args) => text(await call(() => client.post('/v1/meetings/booking/event-types', compact(args))))
  );

  server.tool(
    'get_booking_event_type',
    `Read one ${PRODUCT} booking event type with all its settings and public links.`,
    { event_type_id: z.string().min(1).max(64).describe('id from list_booking_event_types.') },
    async ({ event_type_id }) => text(await call(() => client.get(`/v1/meetings/booking/event-types/${enc(event_type_id)}`)))
  );

  server.tool(
    'get_booking_slots',
    `The user's own free times for one ${PRODUCT} booking event type, exactly what a guest would see on the page (weekly hours, date overrides, buffers, notice, daily limit, Google Calendar busy times and other bookings all applied). Use it to propose times in a message ("I'm free Tue 10:00 or Wed 14:30"), then share_booking_link so the guest books one. Up to 42 days per call; times come back in the time_zone you pass.`,
    {
      event_type_id: z.string().min(1).max(64).describe('id from list_booking_event_types.'),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('First day, YYYY-MM-DD.'),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('Last day, YYYY-MM-DD (at most 42 days after from).'),
      time_zone: z.string().min(1).max(64).optional().describe('IANA time zone for the answer (default the user\'s booking time zone).'),
      duration: z.number().int().min(5).max(480).optional().describe('Minutes; one of the event type\'s durations (default its default).'),
    },
    async ({ event_type_id, from, to, time_zone, duration }) => text(await call(() => client.get(`/v1/meetings/booking/event-types/${enc(event_type_id)}/slots${query({ from, to, time_zone, duration })}`)))
  );

  server.tool(
    'update_booking_event_type',
    `Change a booking event type; pass only what changes (set active false to pause it, hidden true to keep it off the profile page but bookable by link). (${PRODUCT} booking pages)`,
    { event_type_id: z.string().min(1).max(64).describe('id from list_booking_event_types.'), ...EVENT_TYPE_FIELDS(false) },
    async ({ event_type_id, ...rest }) => text(await call(() => client.patch(`/v1/meetings/booking/event-types/${enc(event_type_id)}`, compact(rest))))
  );

  server.tool(
    'delete_booking_event_type',
    `Delete a booking event type. Its link stops working; bookings already made stay. Confirm with the user first. (${PRODUCT} booking pages)`,
    { event_type_id: z.string().min(1).max(64).describe('id from list_booking_event_types.') },
    async ({ event_type_id }) => text(await call(() => client.delete(`/v1/meetings/booking/event-types/${enc(event_type_id)}`)))
  );

  server.tool(
    'share_booking_link',
    `Get the user's booking link to send someone: the profile link, or one event type's link (event_type_id or slug). With single_use {name, email} it makes a one-time link with the guest's name and email filled in that works once and expires (expires_in_days, default 30). Nothing is sent: give the link to the user or paste it into the message they are writing. ${LINK_RULE} (${PRODUCT} booking pages)`,
    {
      event_type_id: z.string().min(1).max(64).optional().describe('Event type id (or pass slug).'),
      slug: z.string().min(1).max(60).optional().describe('Event type slug (or pass event_type_id). Omit both for the profile link.'),
      single_use: z.object({ name: z.string().min(1).max(120), email: z.string().email().max(254) }).optional().describe('Make a one-time link for this guest.'),
      expires_in_days: z.number().int().min(1).max(90).optional().describe('Single-use link lifetime in days (1-90, default 30).'),
    },
    async (args) => text(await call(() => client.post('/v1/meetings/booking/share-link', compact(args))))
  );

  server.tool(
    'list_bookings',
    `List bookings guests made on the user's booking page: view upcoming (default), past or cancelled. Each has the guest, time, answers, Meet link, the Kobi prep brief and, after the call, the meeting id for its notes. (${PRODUCT} booking pages)`,
    {
      view: z.enum(['upcoming', 'past', 'cancelled']).optional().describe('upcoming | past | cancelled'),
      limit: z.number().int().min(1).max(100).optional(),
      cursor: z.string().max(200).optional().describe('next_cursor from the previous page.'),
    },
    async ({ view, limit, cursor }) => text(await call(() => client.get(`/v1/meetings/booking/bookings${query({ view, limit, cursor })}`)))
  );

  server.tool(
    'get_booking',
    `Read one booking: guest, time, answers, location or Meet link, prep brief, reschedule and cancel history. (${PRODUCT} booking pages)`,
    { booking_id: BOOKING_ID },
    async ({ booking_id }) => text(await call(() => client.get(`/v1/meetings/booking/bookings/${enc(booking_id)}`)))
  );

  server.tool(
    'cancel_booking',
    `Cancel a booking as the host. The Google Calendar event is removed and the guest is emailed (with reason when given). Confirm with the user first; it cannot be undone (the guest would have to book again). (${PRODUCT} booking pages)`,
    { booking_id: BOOKING_ID, reason: z.string().max(1000).optional().describe('Message to the guest (required when the event type asks the host for a reason).') },
    async ({ booking_id, reason }) => text(await call(() => client.post(`/v1/meetings/booking/bookings/${enc(booking_id)}/cancel`, compact({ reason }))))
  );

  server.tool(
    'request_booking_reschedule',
    `Ask the guest to pick a new time. The booking keeps its time until they do; the guest is emailed a link to reschedule. Confirm with the user first. (${PRODUCT} booking pages)`,
    { booking_id: BOOKING_ID, message: z.string().max(1000).optional().describe('Note to the guest.') },
    async ({ booking_id, message }) => text(await call(() => client.post(`/v1/meetings/booking/bookings/${enc(booking_id)}/request-reschedule`, compact({ message }))))
  );

  server.tool(
    'move_booking',
    `Move a booking to a new time the host picks (ISO 8601 start). The Google event moves and the guest is told. Fails with SLOT_TAKEN when the calendar is busy then. Confirm the new time with the user first. (${PRODUCT} booking pages)`,
    {
      booking_id: BOOKING_ID,
      start: z.string().min(10).max(40).describe('New start, ISO 8601 with the timezone offset (or Z). The offset is required: a time without one is read as UTC and the guest is emailed the wrong hour.'),
      duration: z.number().int().min(5).max(480).optional().describe('Minutes; default the booking\'s length.'),
    },
    async ({ booking_id, ...rest }) => text(await call(() => client.post(`/v1/meetings/booking/bookings/${enc(booking_id)}/move`, compact(rest))))
  );
}

module.exports = { registerMeetingTools, PRODUCT, meetingView, transcriptText };

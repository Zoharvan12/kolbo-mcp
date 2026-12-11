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

// The product name lives here only, so a rename is one line (Zohar 2026-12-11: "Kolbo Notes",
// "Kolbo Notetaker" still possible). Tool names stay neutral (meeting / notes / notetaker).
const PRODUCT = 'Kolbo Notes';
const DEFAULT_BOT_NAME = "Kolbo's Notetaker";
const PRICING = `${PRODUCT} counts every recorded or uploaded minute against the user's free monthly meeting minutes (see get_meeting_minutes), then charges 3 credits a minute.`;
const LANGUAGE = 'Notes are written in the user\'s Kolbo app language, whatever language was spoken.';

const SOURCES = ['bot', 'extension', 'phone', 'upload'];
const DRAFT_KINDS = ['quote', 'creative_directions', 'fixes', 'follow_up_email'];
const LIVE = new Set(['scheduled', 'joining', 'waiting_room', 'in_call', 'processing']);
const STATUS_LABEL = {
  scheduled: 'Scheduled', joining: 'Joining', waiting_room: 'Waiting room', in_call: 'Recording',
  processing: 'Writing notes', done: 'Ready', failed: 'Failed', cancelled: 'Cancelled',
};
const PLATFORM_LABEL = { meet: 'Google Meet', zoom: 'Zoom', teams: 'Teams' };
const SOURCE_LABEL = { bot: 'Notetaker', extension: 'Chrome', phone: 'Phone', upload: 'Upload' };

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

// 404 on these routes means the meeting is not the caller's, or the feature is off for the account.
async function call(fn) {
  try { return unwrap(await fn()); } catch (err) {
    if (err && err.status === 404) err.message = `${err.message} (${PRODUCT} answers "not found" when the meeting does not exist or ${PRODUCT} is not turned on for this account yet.)`;
    throw err;
  }
}

function registerMeetingTools(server, client) {
  // ─── reading ────────────────────────────────────────────────
  server.tool(
    'list_meetings',
    `List the user's meetings in ${PRODUCT} (their meeting notetaker), newest first: title, status, how it was captured (notetaker bot, Chrome extension, phone or upload), platform, date, length, linked project. Filter by text (q), project_id or source. Use get_meeting for the notes and get_meeting_transcript for what was said. ${LANGUAGE}`,
    {
      page: z.number().int().min(1).optional().describe('Page, 1-based. Default 1.'),
      limit: z.number().int().min(1).max(50).optional().describe('Meetings per page, max 50. Default 20.'),
      q: z.string().max(200).optional().describe('Search titles, notes and participants.'),
      project_id: z.string().max(64).optional().describe('Only meetings linked to this project (id from list_projects).'),
      source: z.enum(SOURCES).optional().describe('Only meetings captured this way: bot (notetaker in the call), extension (Chrome, no bot), phone, upload.'),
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
    `Read one ${PRODUCT} meeting: status, the notes (overview, keywords, outline with timestamps in seconds, decisions, action items with owner and due date), speakers with talk time, participants, linked or suggested project, the recording link, minutes used and credits charged. The transcript is left out (transcript_segments says how long it is): call get_meeting_transcript for it. While the notetaker is still in the call or writing notes, status is not "done"; call again later. ${LANGUAGE}`,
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
    `Ask Kobi a question about the user's ${PRODUCT} meetings ("what did Dana say about the budget?", "which deadlines did we agree last week?"). Searches all meetings, or only one with meeting_id. Answers come with citations (meeting id, title and the second in the recording). Nothing is saved.`,
    {
      question: z.string().min(1).max(2000).describe('The question, in the user\'s words.'),
      meeting_id: z.string().max(64).optional().describe('Ask about this meeting only. Omit to search every meeting.'),
    },
    async ({ question, meeting_id }) => text(await call(() => client.post('/v1/meetings/ask', { question, ...(meeting_id ? { meeting_id } : {}) })))
  );

  server.tool(
    'list_upcoming_meetings',
    `List the user's calendar meetings with a video link in the next 7 days and whether the ${PRODUCT} notetaker will join each one (enabled), with the event_id and start to pass to toggle_calendar_meeting. connected:false means no calendar is connected yet (the user connects Google Calendar in the Kolbo app). ${PRICING}`,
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
      join_at: z.string().max(40).optional().describe('ISO 8601 date-time to join later, e.g. 2026-12-14T09:00:00+02:00. Omit to join now.'),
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
    `Make ${PRODUCT} notes from a recorded meeting file (audio or video): transcript with speakers, notes, action items, saved to Kobi's memory. Pass exactly one of upload_id or media_url. upload_id: upload the file with purpose "transcription" (on a local install upload_media { source: <absolute path>, purpose: "transcription" }; with shell access create_upload_ticket { purpose: "transcription", filename, size_bytes }, PUT the parts, then finish_large_upload { action: "complete" }) and pass the upload_id it returns. media_url: a file already stored in Kolbo, such as a link from list_media; on the claude.ai connector, where local files are out of reach, have the user pick the file with media_upload_widget first and pass the link it returns. Links from other sites are refused. Sending the same upload_id or media_url again returns the same meeting. ${PRICING} ${LANGUAGE}`,
    {
      upload_id: z.string().min(1).max(64).optional().describe('upload_id of a completed upload with purpose "transcription". Give this or media_url, not both.'),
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
    `Rename a ${PRODUCT} meeting or change its project: pass a project_id to link it (also how to accept Kobi's suggested_project), null to unlink it.`,
    {
      meeting_id: meetingId,
      title: z.string().min(1).max(200).optional().describe('New title.'),
      project_id: z.string().max(64).nullable().optional().describe('Project id from list_projects to link, or null to unlink.'),
    },
    async ({ meeting_id, title, project_id }) => {
      const body = { ...(title !== undefined ? { title } : {}), ...(project_id !== undefined ? { project_id } : {}) };
      if (!Object.keys(body).length) throw new Error('Pass title and/or project_id.');
      const r = await call(() => client.patch(`/v1/meetings/${enc(meeting_id)}`, body)) || {};
      return text({ meeting: meetingView(r.meeting || r) });
    }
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
    `Read the user's ${PRODUCT} settings: bot_name (the name the notetaker shows in calls), auto_join (all = every calendar meeting with a video link, organizer = only meetings they organize, manual = only when sent), email_recap, drive_sync (a Google Doc per meeting), save_to_memory (Kobi's memory) and suggest_project.`,
    {},
    async () => text(await call(() => client.get('/v1/meetings/settings')))
  );

  server.tool(
    'update_notes_settings',
    `Change the user's ${PRODUCT} settings; pass only what changes. auto_join decides which calendar meetings the notetaker joins on its own (all, organizer or manual), and every joined meeting uses minutes: ${PRICING} Confirm a change to auto_join with the user.`,
    {
      bot_name: z.string().min(1).max(60).optional().describe(`Name the notetaker shows in the call (plain text, max 60). Default "${DEFAULT_BOT_NAME}".`),
      auto_join: z.enum(['all', 'organizer', 'manual']).optional().describe('all = every calendar meeting with a video link; organizer = only meetings the user organizes; manual = only when sent with send_notetaker.'),
      email_recap: z.boolean().optional().describe('Email the user a recap after each meeting.'),
      drive_sync: z.boolean().optional().describe('Save a Google Doc per meeting to the user\'s Google Drive (needs the Drive connection).'),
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
    `Turn the ${PRODUCT} notetaker on or off for one upcoming calendar meeting, overriding the auto_join setting for that meeting only. Pass event_id and start exactly as list_upcoming_meetings returns them. ${PRICING}`,
    {
      event_id: z.string().min(1).max(1024).describe('event_id from list_upcoming_meetings.'),
      enabled: z.boolean().describe('true = the notetaker joins this meeting, false = it skips it.'),
      start: z.string().min(1).max(40).describe('The event start (ISO 8601) from list_upcoming_meetings.'),
    },
    async ({ event_id, enabled, start }) => text(await call(() => client.post(`/v1/meetings/upcoming/${enc(event_id)}/toggle`, { enabled, start })))
  );

  server.tool(
    'get_meeting_minutes',
    `How many free ${PRODUCT} meeting minutes the user has this month: free_minutes, used_minutes, remaining_minutes, when they reset (resets_at, with the billing cycle) and credits_per_minute after that (3). Every capture path counts the same: notetaker, Chrome extension, phone or upload.`,
    {},
    async () => text(await call(() => client.get('/v1/meetings/minutes')))
  );

  // ─── create from a meeting ──────────────────────────────────
  server.tool(
    'draft_from_meeting',
    `Draft something from a ${PRODUCT} meeting using the meeting and Kobi's memory. kind: quote (items and quantities that were discussed; a price is filled only when it was said in the meeting or Kobi knows it, otherwise left empty), creative_directions (a brief), fixes (every change that was asked for, as a checklist), follow_up_email (recap, decisions, next steps). Returns markdown (and items for a quote) for the user to edit; nothing is sent or saved. Written in the user's Kolbo app language. To keep it, save it with create_doc.`,
    {
      meeting_id: meetingId,
      kind: z.enum(DRAFT_KINDS).describe('quote | creative_directions | fixes | follow_up_email'),
    },
    async ({ meeting_id, kind }) => text(await call(() => client.post(`/v1/meetings/${enc(meeting_id)}/drafts`, { kind })))
  );
}

module.exports = { registerMeetingTools, PRODUCT, meetingView, transcriptText };

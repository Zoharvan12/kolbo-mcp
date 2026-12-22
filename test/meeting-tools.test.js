'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { registerMeetingTools, PRODUCT } = require('../src/tools/meetings');
const { createServer, TOOL_WIDGETS } = require('../src/index.js');
const { TOOL_ANNOTATIONS } = require('../src/toolAnnotations');
const KolboClient = require('../src/client');

const MEETING_TOOLS = [
  'list_meetings', 'get_meeting', 'get_meeting_transcript', 'ask_meetings', 'list_upcoming_meetings',
  'send_notetaker', 'stop_notetaker', 'create_meeting_from_upload', 'retry_meeting',
  'import_meetings', 'get_meeting_import', 'stop_meeting_import',
  'update_meeting', 'share_meeting', 'unshare_meeting', 'rename_meeting_speakers', 'delete_meeting',
  'get_notes_settings', 'update_notes_settings', 'toggle_calendar_meeting', 'get_meeting_minutes',
  'get_meeting_storage', 'save_meeting_to_storage', 'list_dropbox_folders',
  'draft_from_meeting',
  'get_booking_page', 'check_booking_handle', 'update_booking_profile', 'update_booking_availability',
  'update_booking_branding', 'list_booking_calendars', 'list_booking_event_types', 'create_booking_event_type',
  'update_booking_event_type', 'delete_booking_event_type', 'share_booking_link', 'list_bookings', 'get_booking',
  'cancel_booking', 'request_booking_reschedule', 'move_booking', 'get_booking_event_type', 'get_booking_slots',
];

function harness(reply = () => ({ success: true, data: {} })) {
  const tools = new Map();
  const calls = [];
  const client = Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map(method => [method, async (...args) => {
    calls.push([method, ...args]);
    return reply(method, ...args);
  }]));
  registerMeetingTools({ tool(name, description, schema, handler) { tools.set(name, { description, schema, handler }); } }, client);
  const run = (name, args = {}) => tools.get(name).handler(args);
  return { tools, calls, run };
}

const parse = (res) => JSON.parse(res.content[0].text);

test('every meeting tool calls its SDK route with snake_case bodies', async () => {
  const { calls, run } = harness();
  const id = 'm/1?x';
  const enc = 'm%2F1%3Fx';
  const cases = [
    ['list_meetings', { page: 2, limit: 10, q: 'cafe', project_id: 'p1', source: 'bot' }, ['get', '/v1/meetings?page=2&limit=10&q=cafe&project_id=p1&source=bot']],
    ['list_meetings', {}, ['get', '/v1/meetings']],
    ['get_meeting', { meeting_id: id }, ['get', `/v1/meetings/${enc}`]],
    ['get_meeting_transcript', { meeting_id: id }, ['get', `/v1/meetings/${enc}/transcript`]],
    ['ask_meetings', { question: 'budget?' }, ['post', '/v1/meetings/ask', { question: 'budget?' }]],
    ['ask_meetings', { question: 'budget?', meeting_id: 'm1' }, ['post', '/v1/meetings/ask', { question: 'budget?', meeting_id: 'm1' }]],
    ['list_upcoming_meetings', {}, ['get', '/v1/meetings/upcoming']],
    ['send_notetaker', { meeting_url: 'https://meet.google.com/abc-defg-hij', project_id: 'p1', join_at: '2026-12-14T09:00:00Z' },
      ['post', '/v1/meetings/bot', { meeting_url: 'https://meet.google.com/abc-defg-hij', project_id: 'p1', join_at: '2026-12-14T09:00:00Z' }]],
    ['stop_notetaker', { meeting_id: id }, ['post', `/v1/meetings/${enc}/stop`, {}]],
    ['create_meeting_from_upload', { upload_id: 'u1', title: 'Kickoff', participants: [{ name: 'Dana' }] },
      ['post', '/v1/meetings/upload', { upload_id: 'u1', source: 'upload', title: 'Kickoff', participants: [{ name: 'Dana' }] }]],
    ['create_meeting_from_upload', { media_url: 'https://cdn.kolbo.ai/media/standup.mp4', project_id: 'p1' },
      ['post', '/v1/meetings/upload', { media_url: 'https://cdn.kolbo.ai/media/standup.mp4', source: 'upload', project_id: 'p1' }]],
    ['retry_meeting', { meeting_id: id }, ['post', `/v1/meetings/${enc}/retry`, {}]],
    ['update_meeting', { meeting_id: id, project_id: null }, ['patch', `/v1/meetings/${enc}`, { project_id: null }]],
    ['update_meeting', { meeting_id: id, title: 'New' }, ['patch', `/v1/meetings/${enc}`, { title: 'New' }]],
    ['share_meeting', { meeting_id: id }, ['put', `/v1/meetings/${enc}/share`, { enabled: true }]],
    ['share_meeting', { meeting_id: id, include_transcript: false, include_recording: true }, ['put', `/v1/meetings/${enc}/share`, { enabled: true, include_transcript: false, include_recording: true }]],
    ['unshare_meeting', { meeting_id: id }, ['put', `/v1/meetings/${enc}/share`, { enabled: false }]],
    ['rename_meeting_speakers', { meeting_id: id, names: { 'Speaker 1': 'Dana Levi' } }, ['patch', `/v1/meetings/${enc}/speakers`, { names: { 'Speaker 1': 'Dana Levi' } }]],
    ['delete_meeting', { meeting_id: id }, ['delete', `/v1/meetings/${enc}`]],
    ['get_notes_settings', {}, ['get', '/v1/meetings/settings']],
    ['update_notes_settings', { auto_join: 'manual', email_recap: false }, ['put', '/v1/meetings/settings', { auto_join: 'manual', email_recap: false }]],
    ['toggle_calendar_meeting', { event_id: 'ev/1', enabled: false, start: '2026-12-14T09:00:00Z' },
      ['post', '/v1/meetings/upcoming/ev%2F1/toggle', { enabled: false, start: '2026-12-14T09:00:00Z' }]],
    ['toggle_calendar_meeting', { event_id: 'e1', reminders: true, start: 's' }, ['post', '/v1/meetings/upcoming/e1/toggle', { reminders: true, start: 's' }]],
    ['update_notes_settings', { reminders: { minutes: [1440, 120] }, sync_dropbox_folder: null }, ['put', '/v1/meetings/settings', { reminders: { minutes: [1440, 120] }, sync_dropbox_folder: null }]],
    ['update_meeting', { meeting_id: id, save_to_storage: false }, ['patch', `/v1/meetings/${enc}`, { sync: false }]],
    ['get_meeting_storage', {}, ['get', '/v1/meetings/sync']],
    ['save_meeting_to_storage', { meeting_id: id }, ['post', `/v1/meetings/${enc}/sync`, {}]],
    ['save_meeting_to_storage', { past: true }, ['post', '/v1/meetings/sync/past', {}]],
    ['list_dropbox_folders', {}, ['get', '/v1/meetings/sync/dropbox/folders']],
    ['list_dropbox_folders', { path: '/A b' }, ['get', '/v1/meetings/sync/dropbox/folders?path=%2FA+b']],
    ['get_meeting_minutes', {}, ['get', '/v1/meetings/minutes']],
    ['draft_from_meeting', { meeting_id: id, kind: 'follow_up_email' }, ['post', `/v1/meetings/${enc}/drafts`, { kind: 'follow_up_email' }]],
  ];
  for (const [name, args, expected] of cases) {
    await run(name, args);
    assert.deepEqual(calls.pop(), expected, name);
  }
});

test('get_meeting leaves the transcript out and says how to continue', async () => {
  const meeting = { id: 'm1', status: 'in_call', status_message: 'Recording', transcript: [{ speaker: 'Speaker 1', start: 1, end: 2, text: 'hi' }], notes: null };
  const { run } = harness(() => ({ success: true, data: { meeting } }));
  const out = parse(await run('get_meeting', { meeting_id: 'm1' }));
  assert.equal(out.transcript, undefined);
  assert.equal(out.transcript_segments, 1);
  assert.match(out._hint, /get_meeting again/);
});

test('get_meeting_transcript prints named, timestamped turns', async () => {
  const data = {
    transcript: [{ speaker: 'Speaker 1', start: 724.2, end: 730, text: 'The budget is 40k.' }, { speaker: 'Speaker 2', start: 3725, end: 3730, text: 'Agreed.' }],
    speakers: [{ label: 'Speaker 1', name: 'Dana Levi', confirmed: true }, { label: 'Speaker 2', name: null }],
  };
  const { run } = harness(() => ({ success: true, data }));
  const out = (await run('get_meeting_transcript', { meeting_id: 'm1' })).content[0].text;
  assert.match(out, /\[12:04\] Dana Levi: The budget is 40k\./);
  assert.match(out, /\[1:02:05\] Speaker 2: Agreed\./);
  const json = parse(await run('get_meeting_transcript', { meeting_id: 'm1', format: 'json' }));
  assert.deepEqual(json, data);
});

test('list_meetings ships the full rows to the model and a paged list card', async () => {
  const meetings = [{ id: 'm1', title: 'Kickoff', status: 'done', source: 'bot', platform: 'zoom', started_at: '2026-12-10T09:00:00Z', duration_seconds: 2822 }];
  const { run } = harness(() => ({ success: true, data: { meetings, page: 1, limit: 1, total: 3 } }));
  const res = await run('list_meetings', { limit: 1 });
  assert.deepEqual(parse(res).meetings, meetings);
  const sc = res.structuredContent;
  assert.deepEqual(sc.meetings, meetings, 'structuredContent shadows the text block, so it must carry the rows');
  assert.equal(sc.items[0].badge, 'Ready');
  assert.match(sc.items[0].subtitle, /Zoom · 47 min/);
  assert.deepEqual(sc.next_args, { page: 2, limit: 1, q: undefined, project_id: undefined, source: undefined });
  assert.equal(sc.page_tool, 'list_meetings');
});

test('inputs are checked before any request', async () => {
  const { tools, calls, run } = harness();
  await assert.rejects(run('send_notetaker', { meeting_url: 'meet.google.com/abc' }), /https/);
  await assert.rejects(run('update_meeting', { meeting_id: 'm1' }), /title/);
  await assert.rejects(run('update_notes_settings', {}), /at least one/);
  await assert.rejects(run('rename_meeting_speakers', { meeting_id: 'm1', names: {} }), /speaker/);
  await assert.rejects(run('create_meeting_from_upload', {}), /exactly one of upload_id or media_url/);
  await assert.rejects(run('create_meeting_from_upload', { upload_id: 'u1', media_url: 'https://cdn.kolbo.ai/a.mp4' }), /exactly one/);
  await assert.rejects(run('toggle_calendar_meeting', { event_id: 'e', start: 's' }), /enabled, reminders/);
  await assert.rejects(run('save_meeting_to_storage', {}), /either/);
  await assert.rejects(run('save_meeting_to_storage', { meeting_id: 'm1', past: true }), /either/);
  assert.equal(calls.length, 0);
  assert.equal(tools.get('update_notes_settings').schema.reminders.safeParse({ minutes: [15, 30, 60, 120] }).success, false);
  assert.equal(tools.get('draft_from_meeting').schema.kind.safeParse('invoice').success, false);
  assert.equal(tools.get('update_notes_settings').schema.bot_name.safeParse('x'.repeat(61)).success, false);
  assert.equal(tools.get('update_notes_settings').schema.auto_join.safeParse('always').success, false);
});

test('descriptions name the product, the price and the notes language', () => {
  const { tools } = harness();
  assert.deepEqual([...tools.keys()].sort(), [...MEETING_TOOLS].sort());
  for (const [name, t] of tools) {
    assert.ok(t.description.includes(PRODUCT), `${name} names ${PRODUCT}`);
    assert.doesNotMatch(t.description, /Kobi Notes/, `${name}: the product is ${PRODUCT}`);
  }
  for (const name of ['send_notetaker', 'create_meeting_from_upload']) {
    assert.match(tools.get(name).description, /free monthly meeting minutes.*3 credits a minute/, name);
    assert.match(tools.get(name).description, /language the meeting was held in/, name);
  }
});

test('a 404 points at the connected account, not at the feature being off', async () => {
  const { run } = harness(() => { const e = new Error('Not found'); e.status = 404; throw e; });
  await assert.rejects(run('get_meeting_minutes'), (e) => /check_credits shows which account/.test(e.message) && !/not turned on/.test(e.message));
});

test('registration, safety hints, widget and the meetingNotes switch', () => {
  const on = createServer({ apiKey: 'test-key', apps: true })._registeredTools;
  for (const name of MEETING_TOOLS) {
    assert.ok(on[name], `${name} registered`);
    assert.ok(TOOL_ANNOTATIONS[name], `${name} has safety hints`);
  }
  for (const name of ['list_meetings', 'get_meeting', 'get_meeting_transcript', 'list_upcoming_meetings', 'get_notes_settings', 'get_meeting_minutes', 'ask_meetings', 'draft_from_meeting']) {
    assert.equal(TOOL_ANNOTATIONS[name].readOnlyHint, true, `${name} is read-only`);
  }
  assert.equal(TOOL_ANNOTATIONS.delete_meeting.destructiveHint, true);
  assert.equal(TOOL_ANNOTATIONS.send_notetaker.openWorldHint, true);
  assert.ok(TOOL_WIDGETS.list_meetings);
  const off = createServer({ apiKey: 'test-key', apps: true, meetingNotes: false })._registeredTools;
  for (const name of MEETING_TOOLS) assert.equal(off[name], undefined, `${name} hidden with meetingNotes:false`);
});

test('the client reads { error: { code, message } } error bodies', async (t) => {
  t.mock.method(global, 'fetch', async () => ({
    ok: false, status: 409, statusText: 'Conflict', headers: { get: () => null },
    json: async () => ({ success: false, error: { code: 'BOT_ALREADY_SENT', message: 'The notetaker is already in this call.' } }),
  }));
  const client = new KolboClient({ apiKey: 'test-key', apiBase: 'https://example.test/api' });
  await assert.rejects(client.post('/v1/meetings/bot', {}), (error) => {
    assert.equal(error.message, 'The notetaker is already in this call. [BOT_ALREADY_SENT]');
    assert.equal(error.code, 'BOT_ALREADY_SENT');
    assert.deepEqual(error.data, { code: 'BOT_ALREADY_SENT' });
    return true;
  });
});

test('booking tools call their SDK routes with snake_case bodies (Kolbo Meetings booking pages)', async () => {
  const { calls, run } = harness();
  const cases = [
    ['get_booking_page', {}, ['get', '/v1/meetings/booking']],
    ['check_booking_handle', { handle: 'dana' }, ['get', '/v1/meetings/booking/handle/check?handle=dana']],
    ['update_booking_profile', { handle: 'dana', time_zone: 'Asia/Jerusalem' }, ['put', '/v1/meetings/booking/profile', { handle: 'dana', time_zone: 'Asia/Jerusalem' }]],
    ['update_booking_availability', { weekly: { mon: [{ start: '09:00', end: '17:00' }] } }, ['put', '/v1/meetings/booking/availability', { weekly: { mon: [{ start: '09:00', end: '17:00' }] } }]],
    ['update_booking_availability', { overrides: [{ date: '2028-03-01', intervals: null }] }, ['put', '/v1/meetings/booking/availability', { overrides: [{ date: '2028-03-01', intervals: null }] }]],
    ['update_booking_branding', { accent_color: '#8b5cf6' }, ['put', '/v1/meetings/booking/branding', { accent_color: '#8b5cf6' }]],
    ['list_booking_calendars', {}, ['get', '/v1/meetings/booking/calendars']],
    ['list_booking_event_types', {}, ['get', '/v1/meetings/booking/event-types']],
    ['create_booking_event_type', { title: 'Intro call', durations: [30] }, ['post', '/v1/meetings/booking/event-types', { title: 'Intro call', durations: [30] }]],
    ['update_booking_event_type', { event_type_id: 'e/1', active: false }, ['patch', '/v1/meetings/booking/event-types/e%2F1', { active: false }]],
    ['delete_booking_event_type', { event_type_id: 'e1' }, ['delete', '/v1/meetings/booking/event-types/e1']],
    ['get_booking_event_type', { event_type_id: 'e1' }, ['get', '/v1/meetings/booking/event-types/e1']],
    ['get_booking_slots', { event_type_id: 'e1', from: '2026-12-14', to: '2026-12-20', time_zone: 'Asia/Jerusalem' }, ['get', '/v1/meetings/booking/event-types/e1/slots?from=2026-12-14&to=2026-12-20&time_zone=Asia%2FJerusalem']],
    ['share_booking_link', { slug: 'intro-call', single_use: { name: 'Ann', email: 'ann@x.com' } }, ['post', '/v1/meetings/booking/share-link', { slug: 'intro-call', single_use: { name: 'Ann', email: 'ann@x.com' } }]],
    ['list_bookings', { view: 'past', limit: 5 }, ['get', '/v1/meetings/booking/bookings?view=past&limit=5']],
    ['get_booking', { booking_id: 'b1' }, ['get', '/v1/meetings/booking/bookings/b1']],
    ['cancel_booking', { booking_id: 'b1', reason: 'Sick' }, ['post', '/v1/meetings/booking/bookings/b1/cancel', { reason: 'Sick' }]],
    ['request_booking_reschedule', { booking_id: 'b1' }, ['post', '/v1/meetings/booking/bookings/b1/request-reschedule', {}]],
    ['move_booking', { booking_id: 'b1', start: '2026-12-20T09:00:00Z' }, ['post', '/v1/meetings/booking/bookings/b1/move', { start: '2026-12-20T09:00:00Z' }]],
  ];
  for (const [name, args, expected] of cases) {
    calls.length = 0;
    await run(name, args);
    assert.deepEqual(calls[0], expected, name);
  }
});

test('import: sends the key once, never returns it, and explains the next step', async () => {
  const calls = [];
  const job = (o) => ({ id: 'j1', source: 'fireflies', status: 'running', phase: 'importing', more: false,
    counts: { total: 40, total_more: false, imported: 12, summarized: 9, skipped: 0, failed: 0, found: 12, with_audio: 12 }, ...o });
  const { run } = harness((method, path, body) => { calls.push({ method, path, body }); return { success: true, data: { job: job() } }; });
  const out = JSON.parse((await run('import_meetings', { source: 'fireflies', api_key: 'ff-secret-key-123', from: '2026-01-01' })).content[0].text);
  assert.deepEqual(calls[0], { method: 'post', path: '/v1/meetings/import', body: { source: 'fireflies', api_key: 'ff-secret-key-123', from: '2026-01-01' } });
  assert.doesNotMatch(JSON.stringify(out), /ff-secret-key-123/);
  assert.match(out.hint, /12 imported of 40/);
  await run('get_meeting_import');
  await run('stop_meeting_import');
  assert.deepEqual(calls.slice(1).map((c) => `${c.method} ${c.path}`), ['get /v1/meetings/import', 'post /v1/meetings/import/stop']);
  const { tools } = harness();
  assert.equal(tools.get('import_meetings').schema.source.safeParse('otter').success, false);
  assert.equal(tools.get('list_meetings').schema.source.safeParse('import').success, true);
  assert.equal(TOOL_ANNOTATIONS.get_meeting_import.readOnlyHint, true);
  assert.equal(TOOL_ANNOTATIONS.import_meetings.openWorldHint, true);
});

test('import: Fathom sends scope and the recording email, the other sources never do', async () => {
  const calls = [];
  const { run, tools } = harness((method, path, body) => {
    calls.push(body);
    return { success: true, data: { job: { id: 'j1', source: body.source, status: 'done', more: false, counts: { total: 0, imported: 0, skipped: 0, failed: 0, summarized: 0 } } } };
  });
  const schema = tools.get('import_meetings').schema;
  for (const s of ['fathom', 'fireflies', 'timeless']) assert.equal(schema.source.safeParse(s).success, true, s);
  assert.equal(schema.scope.safeParse('team').success, false);
  const key = 'a-secret-key-123';
  const out = JSON.parse((await run('import_meetings', { source: 'fathom', api_key: key, recorded_by: 'me@example.com' })).content[0].text);
  await run('import_meetings', { source: 'fathom', api_key: key, scope: 'all', recorded_by: 'me@example.com' });
  const other = JSON.parse((await run('import_meetings', { source: 'timeless', api_key: key, scope: 'mine', recorded_by: 'me@example.com' })).content[0].text);
  assert.deepEqual(calls, [
    { source: 'fathom', api_key: key, recorded_by: 'me@example.com' },
    { source: 'fathom', api_key: key, scope: 'all' },
    { source: 'timeless', api_key: key },
  ]);
  assert.match(out.hint, /recorded_by/);
  assert.doesNotMatch(other.hint, /recorded_by/);
});

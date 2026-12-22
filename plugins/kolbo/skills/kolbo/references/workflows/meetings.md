# Kolbo Meetings: notetaker, meeting notes and what comes after

Load this file when the user wants a **meeting recorded or summarized**, asks what was said or
agreed in a meeting, wants notes, action items or a transcript, wants to turn a meeting into a
quote, brief, fix list or follow-up email, brings meetings over from Fathom, Fireflies or
Timeless, wants meetings saved to their own **Google Drive or Dropbox**, wants **reminder emails** before
calls, or changes how the notetaker joins their calendar. For **booking pages** (guests pick
a time on the user's calendar) read `booking.md`.

Kolbo Meetings writes a transcript with speaker names, notes (overview, outline with
timestamps, decisions, action items with owner and due date) and saves each meeting to Kobi's
memory, so later questions and drafts can use it. Notes are written in the language the meeting
was held in.

**Be proactive.** When the user mentions an upcoming call, offer to send the notetaker. After a
meeting, offer the draft that fits (follow-up email, quote, brief, fix list).

## Access, cost and refusals

- **Minutes:** every recorded or uploaded minute counts against the user's free monthly meeting
  minutes, then costs 3 credits a minute. Every capture path counts the same (notetaker, Chrome
  extension, phone, upload). `get_meeting_minutes` shows what is left and when it resets.
  A notetaker needs free minutes left or at least 3 credits to start; one that is never let in
  costs nothing. **Imports from another notetaker are free.**
- `FEATURE_NOT_ENABLED` (403): Kolbo Meetings, the import, or sharing by link is not turned on for
  the connected account (the message names it). Tell the user; do not retry.
- `FEATURE_CHECK_FAILED` (503): retry after a few seconds.
- `API_KEY_READ_ONLY`: the connected key cannot write.

## What needs the user's yes

| Action | Why |
|---|---|
| `send_notetaker` | It joins the call as a visible participant under the user's bot name, posts one chat line saying it records for the user, and uses minutes. Confirm the link and the time. |
| `update_notes_settings` with `auto_join` | Decides which calendar meetings the notetaker joins on its own; each one uses minutes. |
| `toggle_calendar_meeting` | Turns the notetaker, or the reminder emails to the guests, on or off for one calendar meeting. |
| `update_notes_settings` with `reminders.calendar_meetings: true` | From then on the guests of every calendar meeting the user organizes get emails. |
| `save_meeting_to_storage` with `past: true` | Can write hundreds of files to the user's Drive or Dropbox. Say how many (`past` in `get_meeting_storage`). |
| `create_meeting_from_upload`, `retry_meeting` | Use minutes (or credits). Say the length and the cost. |
| `share_meeting` | Anyone with the link sees the summary, and by default the transcript and the recording. Say so when you give the link. |
| `stop_notetaker`, `stop_meeting_import`, `unshare_meeting` | Only on their request. |
| `delete_meeting` | Permanent: recording, transcript, notes and the memory entry. Always confirm. |
| `import_meetings` | Needs the user's own API key from the other service (below). |

## Tool inventory

| Area | Tool | What it does |
|---|---|---|
| Capture | `send_notetaker` | Send the notetaker into a Zoom, Google Meet or Microsoft Teams call now, or at `join_at`. Returns the meeting: follow it with `get_meeting`. |
| | `stop_notetaker` | Make it leave now (the recording so far becomes notes) or cancel one that has not joined. |
| | `list_upcoming_meetings` | Calendar meetings with a video link in the next 7 days and whether the notetaker joins each one. `connected: false` = no calendar yet (the user connects Google Calendar in the Kolbo app). |
| | `toggle_calendar_meeting` | For one of them (`event_id` + `start` exactly as listed): `enabled` = the notetaker joins, `reminders` = its guests get reminder emails (only when `reminders.available` is true). |
| | `create_meeting_from_upload` | Notes from a recorded audio or video file (`upload_id` or `media_url`, not both). Sending the same file again returns the same meeting. |
| | `get_meeting_minutes` | Free minutes used and left, reset date, credits per minute after that, and `chrome_store_url`: the free Chrome recorder (records the meeting tab and the microphone, no bot in the call). |
| Read | `list_meetings` | Meetings newest first; filter by `q`, `project_id` or `source` (bot, extension, phone, upload, import). |
| | `get_meeting` | Status and the notes, speakers with talk time, linked or suggested project, recording link, public link when shared, minutes and credits. Not `done` yet = still in the call or writing notes: call again later. |
| | `get_meeting_transcript` | Full transcript with speaker names and timestamps (`format: "text"` default, `"json"` for raw segments). |
| | `ask_meetings` | A question across all meetings (or one, with `meeting_id`); the answer cites meeting, title and second. Nothing is saved. |
| Use | `draft_from_meeting` | `kind`: `quote` (items and quantities; a price only when it was said or Kobi knows it), `creative_directions` (a brief), `fixes` (every change asked for, as a checklist), `follow_up_email` (recap, decisions, next steps). Returns markdown to edit; nothing is sent or saved. Keep it with `create_doc`. |
| Tidy | `rename_meeting_speakers` | Real names for "Speaker 1" and the rest; used in the transcript and notes. |
| | `update_meeting` | Rename, or link to a project (`project_id`; also how to accept Kobi's `suggested_project`), `null` to unlink. `save_to_storage: false` keeps this meeting out of the user's Drive / Dropbox. |
| | `share_meeting` / `unshare_meeting` | Public link (no account needed); `include_transcript` / `include_recording` choose what it shows. Calling again keeps the same link. The notes must be ready. |
| | `retry_meeting` | Redo the transcript and notes of a FAILED meeting that still has its recording. |
| | `delete_meeting` | Delete the meeting and everything saved from it. |
| Settings | `get_notes_settings` / `update_notes_settings` | `bot_name`, `auto_join` (`all` = every calendar meeting with a video link, `organizer` = only meetings the user organizes, `manual` = only when sent), `email_recap`, `save_to_memory`, `suggest_project`, `reminders`, and the saving settings `drive_sync`, `dropbox_sync`, `sync_dropbox_folder`, `sync_include`. Pass only what changes. |
| Storage | `get_meeting_storage` | For `drive` and `dropbox`: connected, on, folder, how many meetings are saved, pending, failed or not saved yet (`past`), and a problem only the user can fix. |
| | `save_meeting_to_storage` | Save one meeting now (`meeting_id`), or every finished meeting that is not saved yet (`past: true`). |
| | `list_dropbox_folders` | Folders inside one Dropbox folder, to pick where meetings go. |
| Import | `import_meetings` | Bring past meetings from Fathom, Fireflies or Timeless with transcript, speakers and date (and recording, except Fathom), then notes. Runs in the background. |
| | `get_meeting_import` / `stop_meeting_import` | Progress of the latest import; stop it (meetings already imported stay). |

## Flows

**A live call**

```
send_notetaker({ meeting_url, title?, project_id?, join_at? })   ← after the user's yes
  → get_meeting(meeting_id) until status is "done"
  → rename_meeting_speakers if any speaker is still "Speaker N"
  → draft_from_meeting({ kind }) → the user edits → create_doc to keep it
```

**Every calendar meeting**: `get_notes_settings` → confirm → `update_notes_settings({ auto_join })`.
Skip or add one meeting with `list_upcoming_meetings` → `toggle_calendar_meeting`. No calendar
connected: the user connects Google Calendar in the Kolbo app first.

**Reminder emails**: `update_notes_settings({ reminders: { minutes: [1440, 60] } })`. Up to three
times out of 15, 30, 60, 120, 180, 720, 1440 (a day), 2880 and 10080 (a week) minutes before the
call. Calls booked through the user's booking page are always reminded; other calendar meetings
only with `calendar_meetings: true` or the per-meeting switch. `email_me: false` = only the guests
get them. One booking type can have its own times (`booking.md`).

**Save every meeting to Google Drive or Dropbox**

1. `get_meeting_storage`. Not connected, or `needs_reconnect`: the user connects it in the Kolbo app
   (Meetings, then Settings). You cannot connect it for them.
2. Folder: meetings go to a "Kolbo Meetings" folder, with a sub-folder for each Kolbo project. For
   another Dropbox folder: `list_dropbox_folders` → `update_notes_settings({ sync_dropbox_folder: { path } })`.
   The Google Drive folder is picked in the Kolbo app only.
3. `update_notes_settings({ drive_sync: true })` or `dropbox_sync: true`. It covers new meetings.
   Drive gets a Google Doc, Dropbox a Word file, with the full transcript; add the summary or the
   recording with `sync_include`.
4. Offer the older ones: `save_meeting_to_storage({ past: true })` after the user's yes.

**A recorded file**

- Local install: `upload_media({ source: <absolute path>, purpose: "meeting" })` → `upload_id`.
- With a shell: `create_upload_ticket({ purpose: "meeting", filename, size_bytes })`, PUT the
  parts, `finish_large_upload({ upload_id, action: "complete" })` → `upload_id`. Any size; the
  recording stays private and does not enter the media library.
- claude.ai (no local files): `media_upload_widget` → pass the link it returns as `media_url`.
- Already in Kolbo: its link from `list_media` as `media_url`. Links from other sites are refused.

Then `create_meeting_from_upload({ upload_id | media_url, title?, participants?, started_at?,
project_id? })` → `get_meeting`. Passing `participants` helps name the speakers.

**Questions about past meetings**: `ask_meetings({ question })` first (it searches every meeting
and cites the moment). For one meeting's detail use `get_meeting`, and
`get_meeting_transcript` for the exact words.

**Import from another notetaker**

1. Ask the user for their API key from that service: Fathom (Settings, then API Access, at
   fathom.video/customize), Fireflies (Integrations, then Fireflies API), Timeless
   (my.timeless.day/api-token).
2. Use the key only in this call. Never repeat it back, log it or save it anywhere. Kolbo keeps
   it encrypted only while the import runs and deletes it at the end.
3. Fathom: `scope: "mine"` (default) needs `recorded_by`, the email the user records with in
   Fathom; ask, do not guess. `scope: "all"` also brings meetings others in their team recorded.
4. `import_meetings({ source, api_key, from?, project_id? })` → `get_meeting_import` every
   minute or so until `done`. Running it again is safe: meetings already imported are skipped.
   One import at a time.

## Common mistakes

- Saying that meetings are saved to Drive or Dropbox without checking `get_meeting_storage`.
- Sending the notetaker on your own initiative, or turning on `auto_join: "all"` without the
  user's yes: both join real calls and use minutes.
- Reading `get_meeting` once, seeing it is not `done`, and reporting failure. It is still working.
- Asking for the whole transcript to answer one question. Use `ask_meetings`.
- Treating a `draft_from_meeting` result as sent. Nothing is sent; give it to the user to edit.
- Inventing prices in a quote. Leave a price empty unless it was said or Kobi knows it.
- Uploading a recording to the media library when it only needs notes: use `purpose: "meeting"`,
  which keeps it private.
- Sharing a meeting without saying that anyone with the link can see the transcript and the
  recording.

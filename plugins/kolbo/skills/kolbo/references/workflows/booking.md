# Kolbo Meetings booking pages: let people book time with the user

Load this file when the user wants a **booking link** ("send them a link to book a call"), wants
to set up or change their **booking page**, hours, event types (kinds of call) or branding,
wants to **propose free times** in a message, or wants to see, move or cancel **bookings**.
Booking pages are part of Kolbo Meetings: guests pick a free time on the public page, the call
lands on the user's Google Calendar with a Meet link, and the notetaker and a Kobi prep brief
follow. For the notetaker and meeting notes read `meetings.md`.

**Always give people the `meet` link** (`meet.kolbo.ai/<handle>`), never the `app` one.

## Access and refusals

| Code | Meaning | Do |
|---|---|---|
| `CALENDAR_NOT_CONNECTED` | Google Calendar is not connected in Kolbo. | The user connects it in the Kolbo app. You cannot do it for them. |
| `HANDLE_REQUIRED` | No link name yet. | `check_booking_handle`, then `update_booking_profile({ handle })`. |
| `PROFILE_REQUIRED` | No booking page or hours yet. | `update_booking_profile` and `update_booking_availability` first. |
| `HANDLE_TAKEN` / `SLUG_TAKEN` | The name is used. | Offer another. |
| `EVENT_TYPE_OFF` | The event type is paused. | `update_booking_event_type({ active: true })` if the user wants it back. |
| `SLOT_TAKEN` | The calendar is busy at that time. | `get_booking_slots` and offer free times. |
| `REASON_REQUIRED` | This event type asks the host for a reason to cancel. | Ask the user for one. |
| `FEATURE_REQUIRES_PLAN` | Branding needs a paid plan (Starter and up). | Say so; the page keeps the Kolbo look. |
| `FEATURE_NOT_ENABLED` | Booking pages are not on for this account. | Tell the user; do not retry. |

Booking itself is free. Calls the notetaker records use meeting minutes like any meeting
(`meetings.md`).

## What needs the user's yes

| Action | Why |
|---|---|
| `cancel_booking` | The calendar event is removed and the guest is emailed. Cannot be undone. |
| `move_booking` | The event moves and the guest is told. Confirm the new time. |
| `request_booking_reschedule` | The guest is emailed a link to pick a new time. |
| `update_booking_profile` with a new `handle` | Changing it breaks every link already shared. |
| `delete_booking_event_type` | Its link stops working (bookings already made stay). |

`share_booking_link` and `get_booking_slots` send nothing: hand the result to the user or put it
in the message they are writing.

## Tool inventory

| Area | Tool | What it does |
|---|---|---|
| Page | `get_booking_page` | Calendar connected or not, handle, profile (name, welcome line, time zone, weekly hours, date overrides, busy calendars, the calendar bookings go to), paid branding allowed, public links. Start here. |
| | `check_booking_handle` | Is a link name free (lowercase letters, digits and dashes, 3+ characters): available + reason (invalid, taken, reserved, yours). |
| | `update_booking_profile` | `handle`, `display_name`, `welcome`, `time_zone`, `busy_calendar_ids` (replaces the list), `target_calendar_id`. Pass only what changes. |
| | `list_booking_calendars` | The user's Google calendars, to pick which count as busy and which receives bookings. |
| | `update_booking_availability` | `weekly` hours per weekday (`sun`..`sat`, lists of `{start, end}` in `HH:MM`; empty list = closed) and `overrides` for single dates (empty intervals = off that day, `null` = back to the weekly hours). Days you leave out stay as they are. |
| | `update_booking_branding` | Logo, cover, accent colour, light or dark theme, hide "Powered by Kolbo". Images must already be in Kolbo. Paid plans only. |
| Event types | `list_booking_event_types` / `get_booking_event_type` | Kinds of call: title, slug, durations, location, limits, cancel and reschedule rules, hidden / active, public links. |
| | `create_booking_event_type` | Only `title` is needed. Defaults: 30 min, Google Meet, 2 h notice, 60 days ahead, guests may cancel and reschedule. Options: durations, location (`google_meet`, phone, in person, link), buffers, daily limit, extra `questions`, `notetaker` (`follow` the auto-join setting, `always`, `never`), `project_id` for the notes, `prep_brief`, `reminder_minutes` (when the reminder emails go out, up to three times, e.g. `[1440, 120]`; `null` = the user's settings, a day and an hour before unless changed; `[]` = none). |
| | `update_booking_event_type` | Change one; `active: false` pauses it, `hidden: true` keeps it off the profile page but bookable by link. `questions` replaces the whole list: send the existing ones too. |
| | `delete_booking_event_type` | Delete one. |
| Times and links | `get_booking_slots` | The user's free times for one event type, exactly what a guest sees (hours, overrides, buffers, notice, daily limit, calendar busy times and other bookings). Up to 42 days per call, in the `time_zone` you pass. |
| | `share_booking_link` | The profile link or one event type's link. With `single_use: { name, email }` a one-time link with the guest's details filled in (expires after `expires_in_days`, default 14). |
| Bookings | `list_bookings` | `view`: `upcoming` (default), `past`, `cancelled`. Each has the guest, time, answers, Meet link, prep brief and, after the call, the meeting id for its notes. |
| | `get_booking` | One booking with its full history. |
| | `move_booking` | The host moves it to a new start. |
| | `request_booking_reschedule` | Ask the guest to pick a new time; the booking keeps its time until they do. |
| | `cancel_booking` | Cancel as the host (with `reason` to the guest). |

## Set up a booking page (first time)

```
get_booking_page                          ← calendar connected? handle? hours?
  → (not connected) the user connects Google Calendar in the Kolbo app, then continue
  → check_booking_handle({ handle }) → update_booking_profile({ handle, display_name, time_zone })
  → update_booking_availability({ time_zone, weekly })
  → list_booking_calendars → update_booking_profile({ busy_calendar_ids, target_calendar_id }) if not the defaults
  → create_booking_event_type({ title, durations })
  → share_booking_link → give the user the meet link
```

## Common jobs

- **"Send Dana a link to book a call"**: `list_booking_event_types` → pick the type →
  `share_booking_link({ event_type_id, single_use: { name, email } })` when you know the guest,
  otherwise the plain link. Give the user the `meet` link to send.
- **"When am I free next week?"**: `get_booking_slots({ event_type_id, from, to, time_zone })`,
  write two or three times in the message, then add `share_booking_link` so the guest books one.
- **"Move my 3pm with Avi"**: `list_bookings` → `get_booking_slots` for the new day → confirm →
  `move_booking`. If the user would rather the guest choose: `request_booking_reschedule`.
- **"Take Friday off"**: `update_booking_availability({ overrides: [{ date, intervals: [] }] })`.
- **After the call**: the booking's meeting id leads to the notes (`get_meeting`).

## Common mistakes

- Giving the `app.kolbo.ai/book/...` link instead of the `meet` link.
- Creating an event type before the handle exists (`HANDLE_REQUIRED`).
- Sending only the new question in `questions`, which deletes the others.
- Changing the handle without warning that links already shared stop working.
- Telling the user a link or a times message was sent. These tools send nothing.
- Moving or cancelling a booking without the user's yes: the guest is emailed at once.

# Kolbo Social Planner: publish, schedule, answer and automate

Load this file when the user wants to **post or schedule** to their social accounts (Instagram,
Facebook Pages, Threads, TikTok, YouTube, LinkedIn, X, Bluesky, Pinterest), post the same
piece to several accounts, see the posting calendar, **answer comments or direct messages**,
set up a **comment-to-DM automation**, send a **broadcast**, tag contacts, or read
**post and account analytics**. Social Planner is Kolbo's own publisher: the user's accounts
connect once in Kolbo, and every post, reply and automation goes out from there.

**Be proactive.** When you deliver a finished video or image that is meant for social, offer
to publish or schedule it (and to write the caption) on a platform that is open (see Access).
Most users do not know Kolbo can post for them. Never post without their explicit yes.

## Access, cost and refusals

- Social Planner is in beta and opens step by step, per platform and per account. **Before you
  offer a platform, an automation, the inbox, a DM or a broadcast, call
  `get_social_capabilities`** (free). Its `coming_soon` block names what this account cannot use
  yet: `platforms`, and under `engage` the platforms whose comments, inbox, DMs, automations,
  broadcasts and contacts are still waiting. Posting can already be open there.
- Whatever is in `coming_soon`, call it "coming soon", in its own words: give no date, never say
  "not supported", do not plan it, retry or offer a workaround. The same goes for a "coming soon"
  error. A 404 from every social tool means no platform is open to this account yet: the Social
  Planner is coming soon for them.
- Posting is free on every platform except **X**: each X post costs credits (a post with a link
  costs more). The credits are held when it sends, charged when X confirms it and returned when
  it fails. Tell the user before an X post.
- `suggest_social_captions` and `draft_social_automation` are free (30 requests an hour).
- `ACCOUNT_LIMIT_REACHED`: the plan's account limit. `get_social_account_quota` says which
  add-on or plan adds accounts; tell the user, do not retry.
- `API_KEY_READ_ONLY`: the connected key cannot write. The user needs a key with write permission.
- `AWAITING_PLATFORM_APPROVAL`: the platform is still approving this feature for Kolbo, so it is
  coming soon. `NOT_SUPPORTED`: the platform or account type cannot do it. The `engage` block
  on each account in `list_social_accounts` shows the state of comments, inbox, automations, triggers, steps,
  broadcast, reviews and live delivery.

## What needs the user's yes

| Action | Show them first |
|---|---|
| `publish_social_post`, `cross_post_social` | Account(s), format, media, caption, title, time. "Make a post" is not permission to publish. |
| `reply_social_comment`, `send_social_message` | The exact text and who receives it. |
| `create_social_automation`, `update_social_automation` | The trigger, every text and every link. It messages real people as the account. |
| `create_social_broadcast` | Call once WITHOUT `confirm` (preview), show the numbers and the exact text, then call with `confirm: true` only after their yes. |
| `delete_published_social_post` | Irreversible: only when they ask. |
| `cancel_social_post`, `stop_social_post_repeat`, `cancel_social_broadcast`, `moderate_social_comment`, `delete_social_automation`, `disconnect_social_account`, `set_social_queue`, `create_social_calendar_feed`, `revoke_social_calendar_feed` | Only on their request. |

## Tool inventory

| Area | Tool | What it does |
|---|---|---|
| Accounts | `list_social_accounts` | Connected accounts with `status`, follower stats, `engage` (what each can do) and `suggested_platforms` (not connected yet, each with `connect_page_url`). Start here. |
| | `connect_social_account` | Connect or reconnect a platform. Give the user `connect_page_url` as a markdown link named "Connect <Platform>"; you cannot finish the sign-in yourself. Bluesky: handle + an app password on that page (pass `identifier` + `app_password` only if the user handed you both). |
| | `check_social_account` | Health check now (renews the token if due). `needs_reconnect` means a new `connect_social_account` link. |
| | `get_social_account_quota` | How many accounts the plan allows and uses; the add-on or plan that adds more. Read it before connecting when the user may be at the limit. |
| | `disconnect_social_account` | Disconnect and delete stored tokens. Published posts stay on the platform. |
| Publishing | `get_social_capabilities` | Formats and settings per platform (Instagram reel / image / carousel / story, trial reels, collaborators, cover; TikTok privacy and interaction switches; YouTube title, privacy, made_for_kids, publish_at). Read before publishing. |
| | `get_tiktok_creator_info` | REQUIRED before a TikTok post: creator nickname, allowed privacy levels, disabled comment / duet / stitch, max video length. |
| | `list_pinterest_boards` | Boards of a Pinterest account. Every Pinterest post needs `settings.board_id`; ask which board when there is more than one. |
| | `suggest_social_captions` | Up to 3 caption ideas from the user's words and/or the prompts behind attached Kolbo media, cut to the shortest limit of the platforms given. Nothing is posted. |
| | `publish_social_post` | ONE post to ONE account, now or at `scheduled_at`, optionally `repeat`. |
| | `cross_post_social` | The same content to up to 20 accounts in one call. Top-level fields are defaults; each target can override format, caption, title, settings, media or time. Each account succeeds or fails on its own; results share a `group_id`. |
| | `get_social_post` | One post's live status, permalink and error. Checking a `processing` post moves it forward. |
| | `retry_social_post` | Send a FAILED post again as a new post. An `unconfirmed` post only with `confirm_not_live: true` after the user checked the account. |
| | `update_social_post` / `cancel_social_post` | Change or cancel a QUEUED post. A post that is sending or done cannot change. |
| | `stop_social_post_repeat` | Stop a repeating post on every account of the series. To skip one run, `cancel_social_post` on that run. |
| | `delete_published_social_post` | Delete a PUBLISHED post from YouTube, Facebook, Threads or LinkedIn. Instagram and TikTok do not allow it. |
| Calendar and queue | `list_social_posts` | The calendar: posts whose time falls in `[from, to)`, up to 500. |
| | `get_social_queue` / `set_social_queue` | The account's weekly posting slots (day 0 = Sunday, `HH:MM`, IANA timezone). `scheduled_at: "next_slot"` fills the next free one. `set_social_queue` replaces all slots. |
| | `get_social_best_times` | Best weekday and hour from the account's own posts (last 120 days), with confidence. Read before `set_social_queue`. |
| | `create_social_calendar_feed` / `revoke_social_calendar_feed` | A private .ics link of queued, scheduled and published posts for Google, Outlook or Apple Calendar. A new link turns the old one off. Treat it like a password. |
| Comments | `list_social_account_posts` | The account's latest posts straight from the platform, including posts made outside Kolbo. Gives the `platform_post_id`. |
| | `list_social_comments` | Comments and replies on a post (`post_id`, or `account_id` + `platform_post_id`). TikTok does not expose comments. |
| | `reply_social_comment` | Reply to a comment (`reply_to`) or add a top-level comment. Posts publicly as the account. |
| | `moderate_social_comment` | `hide` / `unhide` / `delete`. LinkedIn can only delete; Threads and YouTube delete only the account's own comments. |
| Inbox | `list_social_conversations` | Instagram Direct and Facebook Messenger inbox with `window_open` / `window_closes_at`. |
| | `get_social_conversation` | The latest 50 messages of one conversation (marks it read). |
| | `send_social_message` | A DM to `recipient_id` within 24 h of their last message, or a private reply to a comment's author (`comment_id`, once per comment, within 7 days). |
| Contacts | `list_social_contacts` / `tag_social_contact` | People who commented or wrote, with tags, follow state and reply window. Tags stay in Kolbo. Threads and LinkedIn contacts are comment-only (no DMs or broadcasts). |
| | `list_social_reviews` | Ratings and recommendations on a Facebook Page. Read-only. |
| Automations | `list_social_automation_templates` | Ready-made automations (comment a word to get a link, follow to unlock, thank story replies, welcome a new DM, thank story mentions, answer a DM keyword) with the fields the user must fill. |
| | `draft_social_automation` | Plain words in, an automation draft out (same shape `create_social_automation` takes) plus `fill` (what the user still has to give). Nothing is saved. |
| | `create_social_automation` / `update_social_automation` / `delete_social_automation` | Save, change, pause (`active: false`) or delete an automation. |
| | `list_social_automations` / `get_social_automation` | Automations with trigger, steps, stats, last run and last error. |
| | `get_social_automation_hits` | Each run: who triggered it, each step's status (sent, waiting, skipped with a reason, failed). |
| | `get_social_automation_logs` | What it saw over the last days: totals per outcome (matched, keyword_miss, repeat_blocked, window_closed, ...) and samples. Answers "why didn't it reply to this comment?". |
| Broadcasts | `create_social_broadcast` | One DM to many contacts of an Instagram or Facebook Page account. Preview without `confirm`, send with `confirm: true`. |
| | `get_social_broadcast` / `cancel_social_broadcast` | Status and counts of one broadcast (or the newest 50); stop one that is still sending. |
| Analytics | `get_social_post_metrics` | Views, reach, likes, comments, shares, saves, watch time where the platform gives them. Stored every 6 h; `refresh: true` reads now. |
| | `get_social_account_metrics` | Followers, reach, views, profile activity. Stored every 12 h; `refresh: true` reads now. |

## Publish flow

```
list_social_accounts                     ← pick account_id; needs_reconnect → connect_social_account
  → get_social_capabilities({ platform }) ← format + settings
  → platform requirement:
      TikTok    get_tiktok_creator_info → show the nickname, the user picks settings.privacy_level (no default)
      YouTube   title is required
      Pinterest list_pinterest_boards → settings.board_id
  → media ids (below)
  → suggest_social_captions (optional) → the user picks or edits
  → show account, format, media, caption, time → explicit yes
  → publish_social_post (one account) or cross_post_social (several)
  → read the status
```

**Media** are Kolbo media library ids, never a link. Anything generated in Kolbo is already in
the library: find its id with `list_media` / `get_media`. A local file goes in first
(`upload_media` on a local install, `create_upload_ticket` with a shell, `media_upload_widget`
on claude.ai; see `media-library.md`). A file over 500 MB (up to 5 GB): `create_upload_ticket`
with `purpose: "social-publish"`, `filename` and `size_bytes`, PUT the parts, then
`finish_large_upload` with `action: "complete"`, and pass the `upload_id` as the media id. That
file never enters the library and is deleted 7 days after the post; the post comes back
`queued` and moves on within a minute.

**Status after sending:**

| Status | Meaning | Do |
|---|---|---|
| `published` | Live. `permalink` is the link. | Give the user the link. |
| `queued` | Scheduled, or a large file sending in the background. | Nothing. `list_social_posts` shows it. |
| `processing` | The platform is still preparing it. | `get_social_post` later. |
| `failed` | Did not go out. `error` says why. | Fix the cause, then `retry_social_post`. |
| `unconfirmed` | Outcome unknown: it may be live. | Do NOT retry. Ask the user to check the account; retry only with `confirm_not_live: true` after they say it is not there. |

**Scheduling.** `scheduled_at` is ISO 8601 with a timezone offset, up to 180 days ahead, or
`"next_slot"` for the account's next free queue slot. `repeat: { every: "week" | "2weeks" |
"month", vary_caption }` repeats until `stop_social_post_repeat` (`vary_caption` writes a fresh
caption each run: Instagram and X can flag identical reposts). Cross-posting names formats per
platform: Instagram `reel`, TikTok `video`, YouTube `short`.

## Comments and inbox

```
list_social_account_posts → platform_post_id
  → list_social_comments({ account_id, platform_post_id })
  → reply_social_comment (text approved) / moderate_social_comment (on request)
list_social_conversations → get_social_conversation → send_social_message (text approved)
```

Platform messaging rules decide what can be sent, not Kolbo:
- A DM goes out only within 24 h of the person's last message or button tap. Outside it the
  answer is `WINDOW_CLOSED`: the person has to write first. Do not retry.
- A comment allows ONE private reply to its author (within 7 days) until they answer.

## Automations (comment-to-DM and more)

```
get_social_capabilities → coming_soon.engage names the platform? Say coming soon and stop
  → list_social_accounts → engage.automations / engage.triggers / engage.steps for the account
  → list_social_automation_templates (one fits?) or draft_social_automation({ prompt })
  → drop steps the account lacks (engage.steps), complete every fill field with the user
  → confirm trigger, texts and links → create_social_automation
  → later: get_social_automation_hits / get_social_automation_logs
```

- **Triggers:** `comment_keyword` (comments on the account's posts; only comments written
  after the automation exists count, up to 7 days old), `dm_keyword`, `story_reply`,
  `story_mention` (Instagram). DM and story triggers need live delivery (`engage.live`).
  `post_ids` binds it to posts: a `platform_post_id`, or a scheduled Planner post id (it starts
  when that post goes live).
- **Steps** run in order: `send_dm` (up to 3 link buttons, up to 4 variations), `public_reply`,
  `like_comment` (Facebook Pages only), `follow_gate` (Instagram only), `delay` (1-1380 minutes),
  "add_tag" (puts a tag on the person), `notify_owner`. Texts may use `{first_name}`, `{username}`, `{account}`.
- **Platforms (where open):** Instagram and Facebook Pages do everything. Threads and LinkedIn Company Pages
  run comment automations only (public_reply, add_tag, notify_owner, delay; no DMs). Personal
  LinkedIn profiles are not supported.
- **repeat_policy:** `once_per_person` (default), `once_per_post` (comment triggers), `every_time`.
- Links in DMs are click-tracked and get UTM tags unless they already have `utm_` parameters.
- **Editing:** `trigger` and `steps` each replace the whole value. Read the automation first and
  send every step you keep with its `id`, or the others are deleted. Pause with `active: false`
  instead of deleting.

## Broadcasts

Only people who wrote to the account (or tapped a button) in the last 24 hours receive it.
Up to 150 messages an hour and 5,000 people, one broadcast per account at a time; `tags` with
`tag_match` narrows it.

1. `create_social_broadcast` without `confirm`: returns who can receive it now, who is skipped
   and how long it takes. Sends nothing.
2. Show those numbers and the exact text. Wait for the user's yes.
3. Call again with `confirm: true`.
4. Sending is not idempotent. If the confirm call errors or times out, call
   `get_social_broadcast` with `account_id` and check the newest broadcast before anything else.
   Never send a second one: people would get the message twice.

## Common mistakes

- Publishing a post the user only asked you to prepare. Prepare, show, then publish on their yes.
- Retrying an `unconfirmed` post or a broadcast that timed out: both can double-post.
- Passing a public link as media. Social Planner takes Kolbo media ids only.
- A TikTok post without `get_tiktok_creator_info` and the user's own privacy choice; a YouTube
  post without `title`; a Pinterest post without `board_id`.
- `update_social_automation` with only the changed step: the other steps are deleted.
- Saving a drafted automation that includes a step the account cannot run (answers
  `NOT_SUPPORTED`): check `engage.steps` first.
- Promising to delete a published Instagram or TikTok post: their API does not allow it.
- Treating a closed 24-hour window as an error to retry.

'use strict';
/**
 * Social Planner. Registered by default; the backend decides which platforms each account may use
 * (and its account limit) and answers 404 when it has none. The hosted connector passes
 * `socialPlanner: false` for those accounts; stdio users can hide the tools with KOLBO_SOCIAL_PLANNER=0.
 *
 * Their safety hints live in src/toolAnnotations.js with every other tool (the ANN values below match it).
 */
const { z } = require('zod');
const { REMOTE_WAIT_MS } = require('../polling');

const id = z.string().regex(/^[a-f0-9]{24}$/i);
const result = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
const qs = (o) => {
  const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]));
  return p.toString() ? `?${p}` : '';
};
// Comments work on a Planner post (post_id) or on any recent post of the account, also one made outside Kolbo.
const commentTarget = {
  post_id: id.optional().describe('A Social Planner post id; or pass account_id + platform_post_id instead'),
  account_id: id.optional(),
  platform_post_id: z.string().min(1).max(300).optional().describe("With account_id: the platform's own post id from list_social_account_posts"),
};
const commentsPath = ({ post_id, account_id, platform_post_id }) => {
  if (post_id) return `/v1/social/posts/${post_id}/comments`;
  if (account_id && platform_post_id) return `/v1/social/accounts/${account_id}/posts/${encodeURIComponent(platform_post_id)}/comments`;
  throw new Error('Pass post_id, or account_id with platform_post_id.');
};
// The API posts at once when scheduled_at has passed (a public post nobody can take back on Instagram or
// TikTok), so a time that is clearly over is refused here. It reads a time without an offset as UTC: same here.
const PAST_GRACE_MS = 5 * 60000;
const postTime = (v) => new Date(/^\d{4}-\d\d-\d\d[T ][\d:.]+$/.test(v) ? `${v}Z` : v).getTime();
const refusePast = (times) => {
  const past = times.find((v) => typeof v === 'string' && postTime(v) < Date.now() - PAST_GRACE_MS);
  return past && {
    content: [{ type: 'text', text: `scheduled_at ${past} has already passed (it is ${new Date().toISOString()} now), so nothing was posted. To post now, leave scheduled_at out. To post later, pass a future time with its timezone offset, e.g. ...T18:00:00+02:00; a time without an offset is read as UTC.` }],
    isError: true,
  };
};
const WHEN = 'ISO 8601 with the timezone offset, e.g. 2027-01-15T18:00:00+02:00. The offset is required: a time without one is read as UTC and goes out hours off. A time that has just passed posts at once; one more than 5 minutes in the past is refused';
// Sending a video uploads it to the platform inside the request, which can outlast the 60 s many hosts give a
// tool. Answer before that, and never with the client's generic timeout text: an agent that posts again puts
// the same video on the account twice. The API keeps sending, and its post row exists before the upload starts.
const SEND = { timeoutMs: REMOTE_WAIT_MS };
/** Sent, but no answer: a dropped connection, a gateway page, a time-out. It may be public already. */
const lostAnswer = (err) => err?.mayHaveStarted || err?.code === 'REQUEST_TIMEOUT';
async function send(post) {
  try {
    return result(await post());
  } catch (err) {
    if (!lostAnswer(err)) throw err;
    const from = new Date(Date.now() - 3600000).toISOString();
    return result({
      pending: true, status: 'submitting',
      message: `Kolbo is still sending this to the platform; it is not confirmed yet. Do not call this tool again: that would post it twice. In a minute call list_social_posts with from "${from}" to see the post and its status. If the post is not in that list, it was not created and may be sent again.`,
    });
  }
}
/** A reply or message: the client's own advice is about generations, which never list it. */
async function sendMessage(sent, look) {
  try {
    return result(await sent);
  } catch (err) {
    if (lostAnswer(err)) err.message = `No answer arrived, so it may already have been sent. Check ${look} before sending it again.`;
    throw err;
  }
}
const PLATFORMS = ['instagram', 'facebook', 'threads', 'tiktok', 'youtube', 'linkedin', 'x', 'bluesky', 'pinterest'];
// A recurring post: every run is its own post; the next one is queued when a run goes out or is skipped.
const repeat = z.object({
  every: z.enum(['week', '2weeks', 'month']),
  vary_caption: z.boolean().optional().describe('Write a fresh caption from the original for every run (Instagram and X can flag identical reposts as spam)'),
}).optional().describe('Repeat this post every week, every 2 weeks or every month until stopped with stop_social_post_repeat');
const ANN = {
  read: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  readRemote: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
  write: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  writePrivate: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  destroy: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
};

// Automations: one trigger plus ordered steps (Instagram, Facebook Pages, Threads, LinkedIn Company Pages). Shapes mirror the SDK body.
const keywords = z.array(z.string().max(100)).max(20);
const postIds = z.array(z.string().max(300)).max(50);
const trigger = z.object({
  type: z.enum(['comment_keyword', 'dm_keyword', 'story_reply', 'story_mention']),
  keywords: keywords.optional().describe('Case-insensitive; omit or [] = everyone. Not allowed on story_mention'),
  match: z.enum(['contains', 'exact', 'word']).optional().describe('word = whole words (default for new keyword rules); contains = anywhere in the text; exact = the whole comment'),
  exclude_keywords: keywords.optional().describe('Any of these blocks the trigger, also when keywords is empty. Not allowed on story_mention'),
  typo_tolerance: z.boolean().optional().describe('Accept one wrong, missing, extra or swapped letter in words of 5+ letters. Not allowed on story_mention'),
  post_ids: postIds.optional().describe('comment_keyword only: platform post ids (platform_post_id, also from list_social_account_posts), or the Planner post id of a scheduled post (it starts working when that post goes live); omit = any post'),
  include_replies: z.boolean().optional().describe('comment_keyword only: also answer replies to comments'),
  first_message_only: z.boolean().optional().describe("dm_keyword only: answer only a person's first message to the account"),
});
const button = z.object({
  title: z.string().min(1).max(20),
  url: z.string().max(2000).regex(/^https:\/\/\S+$/, 'must be an https:// link'),
});
const stepId = z.string().regex(/^[\w-]{1,24}$/).optional().describe('Keep the id when editing an existing step; omit for new steps');
const variations = z.array(z.string().min(1).max(1000)).max(4).describe('Up to 4 more texts; one of text + variations is picked at random (640 characters each when buttons are set)');
const step = z.discriminatedUnion('type', [
  z.object({ id: stepId, type: z.literal('send_dm'), text: z.string().min(1).max(1000).describe('Up to 640 characters when buttons are set'), buttons: z.array(button).max(3).optional(), variations: variations.optional() }),
  z.object({ id: stepId, type: z.literal('public_reply'), replies: z.array(z.string().min(1).max(2200)).min(1).max(5).describe('comment_keyword only: public replies under the comment, one picked at random') }),
  z.object({ id: stepId, type: z.literal('follow_gate'), text: z.string().min(1).max(640).optional(), button_title: z.string().min(1).max(20).optional(), max_checks: z.number().int().min(1).max(3).optional() }),
  z.object({ id: stepId, type: z.literal('delay'), minutes: z.number().int().min(1).max(1380) }),
  z.object({ id: stepId, type: z.literal('add_tag'), tag: z.string().min(1).max(40) }),
  z.object({ id: stepId, type: z.literal('notify_owner'), title: z.string().max(120).optional() }),
  z.object({ id: stepId, type: z.literal('like_comment') }).describe('Facebook Pages, comment_keyword only, at most one: likes the comment as the Page'),
]);
// A refine, not .regex(): the \p{} escapes would land in the JSON schema as `pattern`, and
// OpenAI's plugin scanner compiles patterns with a non-ECMAScript engine, so the whole
// ChatGPT scan failed on them (2026-11-23 to 12-11). Hosts still get min/max length.
const TAG_RE = /^[\p{L}\p{N} _-]+$/u;
const tag = z.string().min(1).max(40).refine((s) => TAG_RE.test(s), 'letters, numbers, spaces, _ and - only');
const linkTracking = z.object({
  enabled: z.boolean().optional().describe('Default true: links in DMs go through a Kolbo redirect that counts clicks'),
  click_tag: tag.nullable().optional().describe('Tag added to a person on their first click'),
  utm_campaign: z.string().regex(/^[\w.-]{1,60}$/).nullable().optional().describe('utm_campaign value; omit = derived from the name'),
});
const AUTOMATION_RULES = 'Works on Instagram and Facebook Pages, plus Threads and LinkedIn Company Pages for comments only (comment_keyword, checked every 5 minutes; steps public_reply, add_tag, notify_owner, delay; no DMs on those two; personal LinkedIn profiles are not supported). Triggers: comment_keyword (a comment on the account\'s posts: instant when live delivery is on, otherwise checked every 5 minutes; only comments written after the automation is created count, up to 7 days old), dm_keyword (a direct message; on Facebook that is Messenger), story_reply and story_mention (Instagram). DM and story triggers need live delivery (engage.live in list_social_accounts). repeat_policy: once_per_person (default: each person triggers it once ever, across all posts), once_per_post (comment triggers only: once per person per post), every_time (every comment or message, never twice for the same one). Keyword matching: match word (default for new keyword rules), contains or exact; exclude_keywords block it; typo_tolerance accepts one letter off in words of 5+ letters. Steps run in order: send_dm (up to 3 link buttons, up to 4 variations: one text is picked at random), public_reply (comment triggers only, one reply picked at random), like_comment (Facebook Pages only, comment triggers), follow_gate (Instagram only: asks the person to follow, then re-checks), delay (1-1380 minutes), add_tag, notify_owner. Links in DMs are click-tracked through a Kolbo redirect (link_tracking, on by default; click_tag tags people who click) and get UTM tags unless the link already has utm_ parameters. A comment allows ONE private message until the person replies; after that a message can only go out within 24 h of their last message or button tap. Texts may use {first_name}, {username} and {account}.';

// Drops the add-on and upgrade fields (addon, addon_accounts, addon_price_cents, upgrade...).
function withoutOffers(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !/^(addon|upgrade)/i.test(key))
    .map(([key, inner]) => [key, withoutOffers(inner)]));
}

function registerSocialTools(server, client, options = {}) {
  const tool = (name, annotations, ...rest) => {
    server.tool(name, ...rest);
    server._registeredTools[name].annotations = annotations;
  };

  tool('list_social_accounts', ANN.read,
    'Social Planner (beta): list the social accounts connected to this Kolbo account (Instagram, Facebook Pages, Threads, TikTok, YouTube, LinkedIn) with status and latest follower stats. engage shows what each account can do (state available, reconnect, awaiting_approval or not_supported, with an optional reason): comments, inbox, automations, triggers, steps (send_dm, public_reply, follow_gate, like_comment, delay, add_tag, notify_owner), broadcast (Instagram, Facebook Pages), reviews (Facebook Pages) and live delivery. Threads and LinkedIn Company Pages support comment automations; personal LinkedIn profiles do not. status "needs_reconnect" means the user must reconnect it with connect_social_account before posting. suggested_platforms lists platforms not connected yet, each with its connect_page_url.',
    {}, async () => result(await client.get('/v1/social/accounts')));

  tool('check_social_account', ANN.readRemote,
    'Social Planner (beta): health check of one account right now: renews the token if due and makes one authenticated read. status "needs_reconnect" means give the user a link from connect_social_account. Kolbo also checks every account daily and renews tokens before they expire.',
    { account_id: id },
    async ({ account_id }) => result(await client.post(`/v1/social/accounts/${account_id}/check`, {})));

  tool('create_social_calendar_feed', ANN.write,
    'Social Planner (beta): a private calendar link (.ics) with every queued, scheduled and published post (30 days back, 180 ahead), for Google Calendar (Other calendars > From URL), Outlook or Apple Calendar. It refreshes on its own. Creating a new link turns the previous one off. Treat it like a password.',
    {}, async () => result(await client.post('/v1/social/calendar-feed', {})));

  tool('revoke_social_calendar_feed', ANN.destroy,
    'Social Planner (beta): turn off the private calendar link.',
    {}, async () => result(await client.delete('/v1/social/calendar-feed')));

  // `commerce: false` (the ChatGPT app): OpenAI forbids selling plans or add-ons there, so the
  // prices and the upgrade offer are left out of both the description and the answer.
  const sells = options.commerce !== false;
  tool('get_social_account_quota', ANN.read,
    'Social Planner (beta): how many social accounts this plan may connect (limit; null = no limit) and how many are connected (used). ' +
    (sells ? 'When the user is at the limit: addon names the add-on that adds accounts (addon_accounts per add-on, addon_price_cents a month), or upgrade names the plan to move to. ' : '') +
    'Read it before connect_social_account when the user may already be at the limit.',
    {}, async () => {
      const quota = await client.get('/v1/social/account-quota');
      return result(sells ? quota : withoutOffers(quota));
    });

  tool('connect_social_account', ANN.write,
    'Social Planner (beta): connect or reconnect a social account. Returns connect_page_url (the Kolbo Connectors page with that platform ready: one click for a signed-in user, works any time) and connect_url (a raw one-time platform login, 10 minutes). Give the user connect_page_url as a markdown link named "Connect <Platform>"; use connect_url only when they cannot open the Kolbo app. You cannot complete the sign-in yourself. Instagram connects with its own login (Business or Creator account, no Facebook Page needed); Facebook connects Pages. Bluesky has no platform login: connect_url is null; the user enters their handle and an app password on connect_page_url. Pass identifier + app_password only if the user handed you both; never ask for their main Bluesky password. Pinterest posts need a board: list_pinterest_boards. Offer this whenever the user wants to post somewhere that is not connected yet, then call list_social_accounts.',
    {
      platform: z.enum(PLATFORMS),
      identifier: z.string().max(253).optional().describe('Bluesky only: handle, e.g. name.bsky.social'),
      app_password: z.string().max(40).optional().describe('Bluesky only: an app password (xxxx-xxxx-xxxx-xxxx) the user created in Bluesky settings'),
    },
    async (args) => result(await client.post('/v1/social/accounts/connect', args)));

  tool('list_pinterest_boards', ANN.readRemote,
    'Social Planner (beta): the boards of a connected Pinterest account. Every Pinterest post needs settings.board_id from this list; ask the user which board when there is more than one.',
    { account_id: id },
    async ({ account_id }) => result(await client.get(`/v1/social/accounts/${account_id}/boards`)));

  tool('disconnect_social_account', ANN.destroy,
    'Social Planner (beta): disconnect a social account and delete its stored tokens. Only when the user explicitly asks. Posts already published stay on the platform.',
    { account_id: id },
    async ({ account_id }) => result(await client.delete(`/v1/social/accounts/${account_id}`)));

  tool('get_social_capabilities', ANN.read,
    'Social Planner (beta): formats (media count and types) and settings each platform accepts, e.g. Instagram reel/image/carousel/story with trial reels, collaborators, cover; TikTok privacy and interaction switches; YouTube title, privacy, made_for_kids, publish_at. A YouTube upload stays PRIVATE unless settings.privacy is public or unlisted. Read before publish_social_post.',
    { platform: z.enum(PLATFORMS).optional() },
    async ({ platform }) => {
      const r = await client.get('/v1/social/capabilities');
      if (!platform) return result(r);
      // A platform this account cannot connect yet has no entry: say so instead of returning nothing.
      const soon = r.coming_soon?.platforms?.find(x => x.platform === platform && !x.surface);
      return result({
        success: true, platforms: { [platform]: r.platforms?.[platform] },
        ...(soon ? { message: `${soon.name} is coming soon to the Social Planner.` } : {}),
        ...(r.coming_soon ? { coming_soon: r.coming_soon } : {}),
      });
    });

  tool('get_tiktok_creator_info', ANN.readRemote,
    'Social Planner (beta): REQUIRED before posting to TikTok. Returns the creator nickname, the privacy levels this creator may use, whether comment/duet/stitch are disabled, and the max video length. Show the nickname to the user, and ask them to choose privacy_level: there is no default.',
    { account_id: id },
    async ({ account_id }) => result(await client.get(`/v1/social/accounts/${account_id}/creator-info`)));

  tool('suggest_social_captions', ANN.readRemote,
    "Social Planner (beta): up to 3 caption ideas for a post, written from the user's own words (text) and/or the prompts behind Kolbo media they attach (media_ids from their own library), cut to the shortest caption limit of the platforms given. Needs text or media_ids. Nothing is posted or saved: show the ideas and let the user pick or edit one before publish_social_post. Free; 30 requests an hour, shared with the app.",
    {
      text: z.string().max(2200).optional().describe('What the post is about, or a draft caption to improve'),
      media_ids: z.array(id).max(10).optional().describe('Kolbo media ids (list_media); their prompts give the AI context'),
      platforms: z.array(z.enum(PLATFORMS)).max(PLATFORMS.length).optional().describe('Captions fit the shortest limit among these'),
      language: z.string().regex(/^[a-z]{2}(-[A-Za-z]{2})?$/).optional().describe('Language code used when there is no text, e.g. en, he; default en. With text, captions follow its language'),
    },
    async (args) => result(await client.post('/v1/social/caption-ideas', args)));

  tool('publish_social_post', ANN.write,
    'Social Planner (beta): publish now, or schedule with scheduled_at, ONE post to ONE connected account. Cross-posting = one call per account. media_ids are Kolbo media library ids (list_media), or the upload_id of a social-publish large upload (files over 500 MB, up to 5 GB: create_upload_ticket / upload_media with purpose social-publish). A large file is sent from the Kolbo queue in the background: the post comes back "queued" and moves on within a minute. This posts publicly on the user\'s real account: get the user\'s explicit approval of the account, media, caption and time first, never post on your own initiative. status "processing" means the platform is still preparing it: check get_social_post. "unconfirmed" means the outcome is unknown: do NOT retry, ask the user to check the account. If this call times out or answers pending, look in list_social_posts before calling it again: the post may already be going out. Posting to X spends Kolbo credits (more when the text has a link); the other platforms are free: tell the user before you post there. TikTok needs settings.privacy_level from get_tiktok_creator_info. YouTube needs title, and the upload stays PRIVATE unless settings.privacy is public or unlisted: ask the user which one first, and never call a private video live (its status still says published). settings.publish_at is the other way: YouTube makes it public at that time.',
    {
      account_id: id,
      format: z.string().min(1).max(40).describe('From get_social_capabilities, e.g. reel, image, carousel, story, video, short, text, document'),
      media_ids: z.array(id).max(35).optional().describe('Kolbo media ids in display order; omit for text posts'),
      caption: z.string().max(5000).optional(),
      title: z.string().max(200).optional().describe('YouTube title, TikTok photo title, LinkedIn document/article title'),
      settings: z.record(z.any()).optional().describe('Platform options from get_social_capabilities, e.g. {"trial":"SS_PERFORMANCE"} for an Instagram trial reel, {"privacy_level":"PUBLIC_TO_EVERYONE"} for TikTok'),
      scheduled_at: z.string().optional().describe(`${WHEN}. Up to 180 days ahead, or "next_slot" for the account's next free queue slot (set_social_queue). Omit to post now`),
      repeat,
    },
    async (args) => refusePast([args.scheduled_at]) || send(() => client.post('/v1/social/posts', args, SEND)));

  tool('cross_post_social', ANN.write,
    'Social Planner (beta): the same content to several accounts in ONE call (up to 25), e.g. a Reel to Instagram + TikTok + YouTube Short + Threads. Top-level fields are defaults; each target can override format, caption, title, settings, media_ids or scheduled_at (platforms name formats differently: Instagram "reel", TikTok "video", YouTube "short"). Every account succeeds or fails on its own; results come back per account with a shared group_id. If this call times out or answers pending, look in list_social_posts before calling it again: the posts may already be going out. Posting to X spends Kolbo credits (more when the text has a link); the other platforms are free: tell the user before you post there. A YouTube upload stays PRIVATE unless settings.privacy is public or unlisted: ask the user which one first. Needs the user\'s explicit approval first, like publish_social_post.',
    {
      targets: z.array(z.object({
        account_id: id,
        format: z.string().max(40).optional(),
        caption: z.string().max(5000).optional(),
        title: z.string().max(200).optional(),
        settings: z.record(z.any()).optional(),
        media_ids: z.array(id).max(35).optional(),
        scheduled_at: z.string().optional().describe(`This account only, instead of the shared time. ${WHEN}`),
      })).min(1).max(25), // kolbo-api MAX_PLAN_ACCOUNTS: the biggest plan's account limit
      format: z.string().max(40).optional(),
      media_ids: z.array(id).max(35).optional(),
      caption: z.string().max(5000).optional(),
      title: z.string().max(200).optional(),
      settings: z.record(z.any()).optional().describe('Shared settings, merged under each target\'s own (e.g. first_comment)'),
      scheduled_at: z.string().optional().describe(`${WHEN}. Or "next_slot" per account; omit to post now`),
      repeat: repeat.describe('Repeat on every account; one stop_social_post_repeat on any of the posts stops them all'),
    },
    async (args) => refusePast(args.targets.map((t) => t.scheduled_at ?? args.scheduled_at)) || send(() => client.post('/v1/social/posts/batch', args, SEND)));

  tool('retry_social_post', ANN.write,
    'Social Planner (beta): send a FAILED post again as a new post (the failed one stays as history). An "unconfirmed" post may already be live: retry it only after the user checked the account, with confirm_not_live=true. A retry on X spends Kolbo credits like any X post: tell the user first.',
    { post_id: id, confirm_not_live: z.boolean().optional() },
    async ({ post_id, confirm_not_live }) => send(() => client.post(`/v1/social/posts/${post_id}/retry`, { confirm_not_live }, SEND)));

  tool('delete_published_social_post', ANN.destroy,
    'Social Planner (beta): delete a PUBLISHED post from the platform itself (Facebook, Threads, LinkedIn, X, Bluesky, Pinterest). Instagram, TikTok and YouTube do not allow it from Kolbo: the user deletes those in the platform\'s own app. Irreversible: only when the user explicitly asks.',
    { post_id: id },
    async ({ post_id }) => result(await client.delete(`/v1/social/posts/${post_id}/published`)));

  tool('list_social_account_posts', ANN.readRemote,
    "Social Planner (beta): an account's latest posts straight from the platform, including posts made outside Kolbo (Instagram, Facebook, Threads, LinkedIn). Use platform_post_id to bind an automation to one (trigger.post_ids) or to read and answer its comments. Pass next as after for older posts.",
    { account_id: id, limit: z.number().int().min(1).max(50).optional(), after: z.string().max(1000).optional().describe('next from the previous page') },
    async ({ account_id, limit, after }) => result(await client.get(`/v1/social/accounts/${account_id}/recent-posts` + qs({ limit, after }))));

  tool('list_social_comments', ANN.readRemote,
    'Social Planner (beta): comments and replies on a published post (Instagram, Facebook, Threads, LinkedIn), newest first, with parent_id for replies and hidden state. Pass next as after for more. Comments on TikTok, YouTube and the other platforms cannot be read here.',
    { ...commentTarget, after: z.string().max(500).optional() },
    async ({ after, ...target }) => result(await client.get(commentsPath(target) + qs({ after }))));

  tool('reply_social_comment', ANN.write,
    'Social Planner (beta): reply to a comment (reply_to = comment id) or add a new top-level comment on the post (omit reply_to). Posts publicly as the account: show the user the exact text and get approval first.',
    { ...commentTarget, text: z.string().min(1).max(2200), reply_to: z.string().max(300).optional() },
    async ({ post_id, account_id, platform_post_id, ...body }) => sendMessage(client.post(commentsPath({ post_id, account_id, platform_post_id }), body), 'list_social_comments'));

  tool('moderate_social_comment', ANN.destroy,
    'Social Planner (beta): hide, unhide or delete a comment on the account\'s post. Instagram, Facebook and Threads can hide; LinkedIn only delete; Threads deletes only the account\'s own comments. Not available on the other platforms. Only on the user\'s request.',
    { ...commentTarget, comment_id: z.string().min(1).max(300), action: z.enum(['hide', 'unhide', 'delete']) },
    async ({ post_id, account_id, platform_post_id, ...body }) => result(await client.post(commentsPath({ post_id, account_id, platform_post_id }) + '/moderate', body)));

  tool('get_social_queue', ANN.read,
    'Social Planner (beta): the account\'s weekly posting slots (day 0 = Sunday, time HH:MM, timezone). scheduled_at "next_slot" fills the next free one.',
    { account_id: id },
    async ({ account_id }) => result(await client.get(`/v1/social/accounts/${account_id}/queue`)));

  tool('set_social_queue', ANN.write,
    'Social Planner (beta): replace the account\'s weekly posting slots. Tip: get_social_best_times first.',
    {
      account_id: id,
      timezone: z.string().max(64).describe('IANA zone, e.g. Asia/Jerusalem'),
      slots: z.array(z.object({ day: z.number().int().min(0).max(6).describe('0 = Sunday'), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) })).max(50),
    },
    async ({ account_id, ...body }) => result(await client.put(`/v1/social/accounts/${account_id}/queue`, body)));

  tool('get_social_best_times', ANN.read,
    'Social Planner (beta): best weekday + hour to post on this account, ranked by average views of its own published posts (last 120 days), with sample size and confidence.',
    { account_id: id },
    async ({ account_id }) => result(await client.get(`/v1/social/accounts/${account_id}/best-times`)));

  tool('list_social_conversations', ANN.readRemote,
    "Social Planner (beta): the DM inbox (Instagram Direct and Facebook Messenger), newest first, with participant, snippet, unread count, tags and whether the 24-hour reply window is open (window_open, window_closes_at). With account_id: that account's conversations; pass next as after for more. Without account_id: every account's inbox merged, with each account's state (accounts) and its own next cursor; after works only together with account_id.",
    { account_id: id.optional(), after: z.string().max(500).optional() },
    async ({ account_id, after }) => {
      if (!account_id) {
        if (after) return { content: [{ type: 'text', text: 'after needs account_id: pass that account id with its cursor from the merged inbox next.' }], isError: true };
        return result(await client.get('/v1/social/inbox'));
      }
      return result(await client.get(`/v1/social/accounts/${account_id}/conversations` + qs({ after })));
    });

  tool('get_social_conversation', ANN.readRemote,
    'Social Planner (beta): the latest 50 messages of one DM conversation from list_social_conversations (Instagram Direct or Facebook Messenger), with the contact and whether the 24-hour reply window is open. Reading it marks the conversation read.',
    { account_id: id, conversation_id: z.string().min(1).max(300) },
    async ({ account_id, conversation_id }) => result(await client.get(`/v1/social/accounts/${account_id}/conversations/${encodeURIComponent(conversation_id)}/messages`)));

  tool('send_social_message', ANN.write,
    "Social Planner (beta): send a direct message on Instagram or Facebook Messenger. recipient_id = a participant id from list_social_conversations, allowed only within 24 h of that person's last message (otherwise it fails with WINDOW_CLOSED: the platform does not allow it, so the person has to write again first), OR comment_id = a private reply to that comment's author (one per comment, within 7 days of the comment). Sends as the account: show the user the exact text and get approval first.",
    { account_id: id, text: z.string().min(1).max(1000), recipient_id: z.string().max(300).optional(), comment_id: z.string().max(300).optional() },
    async ({ account_id, ...body }) => sendMessage(client.post(`/v1/social/accounts/${account_id}/messages`, body), 'get_social_conversation'));

  tool('list_social_reviews', ANN.readRemote,
    'Social Planner (beta): ratings and recommendations people left on a connected Facebook Page, newest first (read-only: they cannot be answered here). Pass next as after for more. Answers 403 AWAITING_PLATFORM_APPROVAL until Facebook approves this permission for Kolbo; engage.reviews in list_social_accounts shows the state.',
    { account_id: id, after: z.string().max(500).optional() },
    async ({ account_id, after }) => result(await client.get(`/v1/social/accounts/${account_id}/reviews` + qs({ after }))));

  tool('get_social_automation', ANN.read,
    'Social Planner (beta): one automation with its trigger, steps, repeat_policy, active state, stats, last run and last error.',
    { automation_id: id },
    async ({ automation_id }) => result(await client.get(`/v1/social/automations/${automation_id}`)));

  tool('draft_social_automation', ANN.readRemote,
    'Social Planner (beta): Kobi turns a plain description, e.g. "when someone comments GUIDE, DM them the link to my guide", into an automation draft for this account: name, trigger, steps and repeat_policy, the same shape create_social_automation takes. fill lists the fields the user still has to give (for example a button link they did not mention, left blank on purpose). Pass draft (an earlier draft or automation) to change it instead of starting over. The draft can include a step this account cannot run (e.g. like_comment, which works on Facebook Pages only): check each step against engage.steps in list_social_accounts and drop the ones it lacks, or saving answers NOT_SUPPORTED. Nothing is saved: show the draft, complete every fill field with the user, then call create_social_automation (or update_social_automation). Free; 30 requests an hour. Not open on every account yet (404).',
    {
      account_id: id,
      prompt: z.string().min(1).max(1000).describe('What the automation should do, in plain words'),
      draft: z.record(z.any()).optional().describe('An earlier draft or automation to change: name, trigger, steps, repeat_policy'),
    },
    async (args) => result(await client.post('/v1/social/automations/draft', args)));

  tool('list_social_automations', ANN.read,
    'Social Planner (beta): automations (trigger, steps, active, stats, last run and last error), newest first. account_id narrows to one account. Older rules also show keywords, post_ids, dm_text and reply_text.',
    { account_id: id.optional() },
    async ({ account_id }) => result(await client.get('/v1/social/automations' + qs({ account_id }))));

  tool('list_social_automation_templates', ANN.read,
    'Social Planner (beta): ready-made automations (comment a word to get a link, follow to unlock, thank story replies, welcome a new DM, thank story mentions, answer a DM keyword) with their platforms, trigger and steps. fill lists the fields the user must fill in (such as a button url) before create_social_automation.',
    {}, async () => result(await client.get('/v1/social/automations/templates')));

  const automationFields = {
    name: z.string().max(120).optional(),
    active: z.boolean().optional(),
    trigger: trigger.optional(),
    steps: z.array(step).min(1).max(10).optional().describe('Run in order; on update replaces all steps'),
    dm_text: z.string().min(1).max(1000).optional().describe('Older form: one private reply to a comment. Prefer trigger + steps'),
    keywords: keywords.optional().describe('Older form: comment keywords. Prefer trigger.keywords'),
    post_ids: postIds.optional().describe('Older form: platform post ids. Prefer trigger.post_ids'),
    repeat_policy: z.enum(['once_per_person', 'once_per_post', 'every_time']).optional().describe('Default once_per_person on create; once_per_post only with comment_keyword'),
    link_tracking: linkTracking.optional(),
  };

  tool('create_social_automation', ANN.write,
    `Social Planner (beta): create an automation that answers people who engage with the account. ${AUTOMATION_RULES} Pass trigger + steps (start from list_social_automation_templates when one fits), or the older comment-to-DM form dm_text (+ keywords, post_ids, reply_text). It messages real people as the account: confirm the trigger, every text and every link with the user before creating.`,
    {
      account_id: id,
      ...automationFields,
      template: z.string().max(60).optional().describe('Key of the template it was built from (list_social_automation_templates)'),
      reply_text: z.string().max(2200).optional().describe('Older form: public reply under the comment. Prefer a public_reply step'),
    },
    async (args) => {
      if (!args.steps && !args.dm_text) {
        return { content: [{ type: 'text', text: 'Give steps (with a trigger), or dm_text for a simple comment-to-DM rule. list_social_automation_templates has ready-made ones.' }], isError: true };
      }
      return result(await client.post('/v1/social/automations', args));
    });

  tool('update_social_automation', ANN.write,
    `Social Planner (beta): change an automation, or pause/resume it with active. trigger and steps each replace the whole value: read it with list_social_automations first and send every step you keep, with its id. ${AUTOMATION_RULES} Confirm changed texts and links with the user first.`,
    {
      automation_id: id,
      ...automationFields,
      template: z.string().max(60).nullable().optional(),
      reply_text: z.string().max(2200).nullable().optional().describe('Older form; null removes the public reply'),
    },
    async ({ automation_id, ...body }) => result(await client.patch(`/v1/social/automations/${automation_id}`, body)));

  tool('delete_social_automation', ANN.destroy,
    'Social Planner (beta): delete an automation and its run history. Only when the user asks.',
    { automation_id: id },
    async ({ automation_id }) => result(await client.delete(`/v1/social/automations/${automation_id}`)));

  tool('get_social_automation_hits', ANN.read,
    "Social Planner (beta): an automation's runs, newest first: who triggered it, the comment or message, each step's status (sent, waiting, skipped with a reason such as window_closed or not_following, failed), what it is waiting for, and any error. Pass next as before for older runs.",
    { automation_id: id, limit: z.number().int().min(1).max(200).optional(), before: z.string().max(40).optional().describe('ISO time: runs created before it (next)') },
    async ({ automation_id, limit, before }) => result(await client.get(`/v1/social/automations/${automation_id}/hits` + qs({ limit, before }))));

  tool('get_social_automation_logs', ANN.read,
    "Social Planner (beta): what an automation saw over the last days (default 7, up to 30): totals per outcome (matched, keyword_miss, excluded, own_account, repeat_blocked, window_closed, rate_limited, not_supported, error), counts per day and up to 100 recent samples (author, text, outcome, reason). Use it to answer \"why didn't it reply to this comment?\".",
    { automation_id: id, days: z.number().int().min(1).max(30).optional() },
    async ({ automation_id, days }) => result(await client.get(`/v1/social/automations/${automation_id}/logs` + qs({ days }))));

  tool('create_social_broadcast', ANN.write,
    'Social Planner (beta): send one direct message to many contacts of an Instagram or Facebook Page account at once (Instagram and Facebook Pages only). It messages real people as the account. Only people who wrote to the account (or tapped a button) in the last 24 hours receive it (platform rule); everyone else is skipped. Up to 150 messages go out per hour, up to 5,000 people, one broadcast per account at a time. tags filters contacts (tag_match any or all; no tags = everyone who wrote to the account). Without confirm: true this only previews: it returns how many people can receive it now, how many are skipped and how long it takes, and sends nothing. Always preview first, show the numbers and the exact text to the user, and call again with confirm: true only after their explicit yes. Sending is not idempotent: if a confirm: true call errors or times out, call get_social_broadcast with account_id and check the newest broadcast before trying again; never resend one that exists (people would get the message twice). Links are click-tracked and get UTM tags (link_tracking), and one of text + variations is picked at random per person.',
    {
      account_id: id,
      name: z.string().max(120).optional(),
      text: z.string().min(1).max(1000).describe('Up to 640 characters when buttons are set; may use {first_name}, {username}, {account}'),
      variations: variations.optional(),
      buttons: z.array(button).max(3).optional(),
      tags: z.array(tag).max(10).optional(),
      tag_match: z.enum(['any', 'all']).optional(),
      link_tracking: linkTracking.optional(),
      confirm: z.boolean().optional().describe('true sends it; omit to preview only'),
    },
    async ({ confirm, ...body }) => {
      if (confirm !== true) {
        const preview = await client.post('/v1/social/broadcasts/preview', { account_id: body.account_id, tags: body.tags, tag_match: body.tag_match });
        return result({ ...preview, note: 'Nothing was sent. Show these numbers to the user and call again with confirm: true after they agree.' });
      }
      return sendMessage(client.post('/v1/social/broadcasts', body), 'get_social_broadcast with this account_id');
    });

  tool('get_social_broadcast', ANN.read,
    'Social Planner (beta): with broadcast_id, one broadcast with its status (preparing, sending, done, cancelled, failed), counts (eligible, sent, failed, skipped, pending, link clicks) and skip reasons. Without it, the newest 50 broadcasts, narrowed to account_id when given.',
    { broadcast_id: id.optional(), account_id: id.optional() },
    async ({ broadcast_id, account_id }) => result(broadcast_id
      ? await client.get(`/v1/social/broadcasts/${broadcast_id}`)
      : await client.get('/v1/social/broadcasts' + qs({ account_id }))));

  tool('cancel_social_broadcast', ANN.destroy,
    'Social Planner (beta): stop a broadcast that is still sending. Messages already sent stay sent; nobody else receives it. Only when the user asks.',
    { broadcast_id: id },
    async ({ broadcast_id }) => result(await client.post(`/v1/social/broadcasts/${broadcast_id}/cancel`, {})));

  tool('list_social_contacts', ANN.read,
    'Social Planner (beta): people who commented on or messaged the account (Instagram, Facebook Pages; Threads and LinkedIn Company Page commenters too), most recent first, with tags, unread count, whether they follow (Instagram, once checked) and whether the 24-hour reply window is open. Threads and LinkedIn contacts are comment-only: they cannot receive send_social_message or a broadcast. Filter by account_id, tag or q (username or name). Pass next as before for more.',
    {
      account_id: id.optional(),
      tag: z.string().max(40).optional(),
      q: z.string().max(100).optional(),
      limit: z.number().int().min(1).max(100).optional(),
      before: z.string().max(40).optional().describe('ISO time from next'),
    },
    async (args) => result(await client.get('/v1/social/contacts' + qs(args))));

  tool('tag_social_contact', ANN.writePrivate,
    'Social Planner (beta): add or remove tags on a contact from list_social_contacts (stored lowercase, up to 20 per contact). Tags stay in Kolbo; nothing is sent to the person or the platform.',
    { contact_id: id, add_tags: z.array(tag).max(20).optional(), remove_tags: z.array(tag).max(20).optional() },
    async ({ contact_id, add_tags, remove_tags }) => {
      if (!add_tags?.length && !remove_tags?.length) {
        return { content: [{ type: 'text', text: 'Give add_tags or remove_tags.' }], isError: true };
      }
      return result(await client.patch(`/v1/social/contacts/${contact_id}`, { add_tags, remove_tags }));
    });

  tool('list_social_posts', ANN.read,
    'Social Planner (beta): the calendar. Posts (queued, processing, published, failed, ...) whose scheduled or created time falls in [from, to). Without from, to or limit it returns up to 500 full posts, too much for one answer: pass a date range, or limit for the newest ones.',
    {
      from: z.string().optional().describe('ISO date'), to: z.string().optional().describe('ISO date'),
      limit: z.number().int().min(1).max(500).optional().describe('Only the newest N by scheduled time, or created time for posts sent at once. Posts scheduled for later count as newest: add to = now to leave them out. has_more: true means older ones were cut off.'),
    },
    async ({ limit, ...args }) => {
      const r = await client.get('/v1/social/posts' + qs(args));
      if (!limit || !Array.isArray(r?.posts) || r.posts.length <= limit) return result(r);
      const when = (p) => Date.parse(p.scheduled_at || p.created_at) || 0;
      return result({ ...r, posts: [...r.posts].sort((a, b) => when(b) - when(a)).slice(0, limit), has_more: true });
    });

  tool('get_social_post', ANN.readRemote,
    'Social Planner (beta): one post with its live status, permalink and error. Checking a processing post moves it forward.',
    { post_id: id },
    async ({ post_id }) => result(await client.get(`/v1/social/posts/${post_id}`)));

  tool('update_social_post', ANN.write,
    'Social Planner (beta): change a QUEUED (scheduled, not yet sent) post: move scheduled_at, edit caption, title or settings. A post that is sending or done cannot change.',
    {
      post_id: id,
      scheduled_at: z.string().optional().describe('ISO 8601 with the timezone offset (a time without one is read as UTC); a past time sends it within a minute'),
      caption: z.string().max(5000).optional(),
      title: z.string().max(200).optional(),
      settings: z.record(z.any()).optional(),
    },
    async ({ post_id, ...body }) => result(await client.patch(`/v1/social/posts/${post_id}`, body)));

  tool('stop_social_post_repeat', ANN.destroy,
    'Social Planner (beta): stop a recurring post (one that has repeat). Every upcoming run on every account of the series is cancelled; posts already published stay. To skip only the next run, use cancel_social_post on it instead.',
    { post_id: id },
    async ({ post_id }) => result(await client.post(`/v1/social/posts/${post_id}/stop-repeat`, {})));

  tool('cancel_social_post', ANN.destroy,
    'Social Planner (beta): cancel a QUEUED post so it is never sent. On a repeating post (repeat is not null) this skips only this run and the next one is queued: to end the series use stop_social_post_repeat. Cannot remove a post that is already published.',
    { post_id: id },
    async ({ post_id }) => result(await client.delete(`/v1/social/posts/${post_id}`)));

  tool('get_social_post_metrics', ANN.readRemote,
    'Social Planner (beta): analytics for a published post (views, reach, likes, comments, shares, saves, watch time where the platform gives them) plus snapshot history. refresh=true reads the platform now; otherwise the latest stored snapshot (taken every 6 h).',
    { post_id: id, refresh: z.boolean().optional() },
    async ({ post_id, refresh }) => result(await client.get(`/v1/social/posts/${post_id}/metrics` + qs({ refresh: refresh ? 1 : undefined }))));

  tool('get_social_account_metrics', ANN.readRemote,
    'Social Planner (beta): account analytics (followers, reach, views, profile activity) plus snapshot history. refresh=true reads the platform now; otherwise the latest stored snapshot (taken every 12 h).',
    { account_id: id, refresh: z.boolean().optional() },
    async ({ account_id, refresh }) => result(await client.get(`/v1/social/accounts/${account_id}/metrics` + qs({ refresh: refresh ? 1 : undefined }))));
}

module.exports = { registerSocialTools };

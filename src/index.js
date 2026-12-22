/* ============================================================================
 * @kolbo/mcp — Kolbo AI MCP Server
 *
 *   ⛔  STOP.  READ THIS BEFORE TOUCHING ANY TOOL REGISTRATION.  ⛔
 *
 * This package is published to npm and installed via `npx -y @kolbo/mcp`.
 * Thousands of users have it CACHED on their machines, pinned to old versions
 * by npx's cache. Every tool name, every arg name, every response shape
 * registered below is a PUBLIC CONTRACT. Breaking it silently strands users
 * whose LLM will keep calling tool names their cached server no longer
 * registers — or worse, calls new-style args that the old server can't parse.
 *
 * THE THREE COMMANDMENTS
 *
 *   1. NEVER RENAME AN EXISTING TOOL.
 *      Not `generate_image` → `create_image`. Not `list_models` → `get_models`.
 *      Not "just cleaning up the name." Old cached clients break the instant
 *      you rename. If you must rename, keep the OLD name as an alias that
 *      forwards to the new implementation for at least one full major version.
 *
 *   2. NEVER REMOVE AN EXISTING TOOL.
 *      Deprecate it in the description ("[DEPRECATED: use X]") and keep it
 *      working. Only remove in a major version bump with release notes.
 *
 *   3. NEVER CHANGE AN EXISTING TOOL'S ARG NAMES, TYPES, OR REQUIRED STATUS
 *      IN A BACKWARD-INCOMPATIBLE WAY.
 *      Adding a new OPTIONAL arg with a sensible default is fine. Everything
 *      else below is forbidden in a minor release:
 *        - renaming `prompt` to `text`
 *        - making a previously-optional arg required
 *        - changing `aspect_ratio: string` to `aspect_ratio: { w, h }`
 *        - removing an arg (even one you think nobody uses)
 *
 * VERSION BUMPS
 *
 *   - minor (1.1.0 → 1.2.0): new tool, new optional arg, description tweak
 *   - patch (1.1.0 → 1.1.1): internal refactor, bug fix with no user impact
 *   - major (1.1.0 → 2.0.0): ANY breaking change from commandments 1–3 above,
 *     AND only after going through the deprecation path in CLAUDE.md.
 *
 * WHY THIS MATTERS
 *
 *   Users install via `npx -y @kolbo/mcp` — npx CACHES packages. A user who
 *   installed 3 months ago may still be running v1.0 until their cache
 *   invalidates. When their Claude Desktop starts the MCP server, it
 *   registers whatever tools ITS VERSION knows about. Their LLM sees that
 *   list and calls those names. You cannot force-update them.
 *
 *   The matching backend SDK routes in
 *   `kolbo-api/src/modules/sdk/index.js` are the same kind of public
 *   contract and follow the same rules — never rename, never remove.
 *
 * Full rules, deprecation path, and parity-audit instructions: CLAUDE.md
 *
 * If you are a coding agent about to rename/remove a tool or arg: STOP and
 * ask the human first. This is not optional.
 * ==========================================================================*/

const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const KolboClient = require('./client');
const { LOCAL_FILE_ROUTING, attachFileInputHints } = require('./tools/_shared');
const { registerGenerateTools } = require('./tools/generate');
const { registerModelTools } = require('./tools/models');
const { registerChatTools } = require('./tools/chat');
const { registerVisualDnaTools } = require('./tools/visual_dna');
const { registerMoodboardTools } = require('./tools/moodboards');
const { registerColorPaletteTools } = require('./tools/color_palettes');
const { registerFontTools } = require('./tools/fonts');
const { registerEditorTools } = require('./tools/editor');
const { registerFlowTools } = require('./tools/flow');
const { registerTrendTools } = require('./tools/trends');
const { registerMorphiousStyleTools } = require('./tools/morphious_styles');
const { registerAvatarTools } = require('./tools/avatars');
const { registerMediaTools } = require('./tools/media');
const { registerPresetTools } = require('./tools/presets');
const { registerArtifactTools } = require('./tools/artifacts');
const { registerProjectTools } = require('./tools/projects');
const { registerBrainTools } = require('./tools/brain');
const { registerAgentTools } = require('./tools/agents');
const { registerSkillTools } = require('./tools/skill');
const { withContext } = require('./context');
const { registerDocTools } = require('./tools/docs');
const { registerReviewTools } = require('./tools/review');
const { registerVoiceTools } = require('./tools/voices');
const { registerMusicLibraryTools } = require('./tools/music_library');
const { registerStockLibraryTools } = require('./tools/stock_library');
const { registerAudioStemTools } = require('./tools/audio_stems');
const { registerAnalyzeTools } = require('./tools/analyze');
const { registerVideoInspectionTools } = require('./tools/video_inspection');
const { registerBlenderTools } = require('./tools/blender');
const { registerAdobeTools } = require('./tools/adobe');
const { registerResolveTools } = require('./tools/resolve');
const { registerSocialTools } = require('./tools/social');
const { registerMeetingTools } = require('./tools/meetings');
const { registerApps, attachToolWidgetMeta } = require('./apps');
const { attachToolAnnotations } = require('./toolAnnotations');

/**
 * The instruction block for the Kobi app (KOLBO_HOST=kobi). Kobi's own prompt already covers
 * uploads, fonts, sign-in, the skill guides, saving rules and starting batches together; the
 * full block below contradicts it on the last three. This keeps only what Kobi does not say.
 * When one of these rules changes in the full block, change it here too.
 */
const KOBI_INSTRUCTIONS = [
  'KOLBO CONTEXT: before the first generation call `list_models` with the type you need, plus `project_id` when there is one. Its reply also carries the user\'s saved preferences and the project\'s rules and cast. Apply them to every prompt.',
  'PROMPT TAGS (they change the output): write every Visual DNA you pass in `visual_dna_ids` in the prompt as `@Name`, and every moodboard as `#Name`. Tag every reference by its position in the array: `@Image1`, `@Image2` (reference_images / source_images), `@Video1`, `@Audio1`, and say what each one is for. An untagged reference is ignored but still billed. Add new references at the end, never in the middle.',
  'PROJECT: pass the `project_id` selected for this chat on every generate_*, upload_media, chat_send_message and create_doc call; it is never remembered, and without it the work lands in the default "API Generations" project. When the user names another project, find it once with `list_projects` and `search`, then use that id. With no project, omit it and do not ask. A `session_id` is not a project id. Work in the wrong project is moved (`move_session`, `move_media`), never generated again.',
  'SESSIONS: one part of the plan (cast, locations, a scene) is one session. Pass its `session_id` back on every later call for that part: follow-ups, retries and more items. Leave it out only for a new part or an unrelated task.',
  'TIMEOUTS: `_timed_out:true` is not a failure, the job is still running or already done. Keep checking with `get_generation_status` (that `generation_id`, `wait=true`), or `get_creative_director_status` for Creative Director. Never run the same generation again after it: the user pays twice.',
  'MODEL: always pass `model`, unless the user asks for automatic choice. A model the user named, now or earlier, is locked for the task, also when the tool changes (text-to-video to image-to-video); if it has no variant for the job, ask. Otherwise read the summaries in `list_models` and take the cheapest one that covers the task, unless the user wants top quality. [NEW], [RECOMMENDED] and a high price are not reasons. "Named-only" models are used only when the user names them. `chat_send_message` bills per token: use a mid-tier model for ordinary chat.',
  'IMAGE EDITING: every content change to an existing picture is `generate_image_edit`, with the latest GPT Image or Nano Banana 3 unless the user named a model. `image_tools` is only for upscale, expand, background removal and retouch. To widen a picture and keep it as it is, use its operation "zoom_out"; "reframe" makes a new picture.',
  'PRESETS: when the user asks for a preset, call `list_presets` with the matching type ("image" or "image_edit") and pass the returned `id` as `preset_id`. Never invent an id or say a preset was used without it.',
  'DRAFT ("draft", "480 draft", Hebrew "טיוטה") is a tier, not a resolution: pass `draft: true` with the same model. `resolution: "480p"` is a full-price render. Only models whose `supported_resolutions` list "480p-draft" have it; if the model does not, say so.',
  'VIDEO UPSCALE with specific quality (6K/8K, Pro, 10/12-bit, film restoration): `video_tools` operation "upscale", model "bytedance-upscaler/upscale/video". Pro costs 10x and takes up to 30 s of video. Say the credit cost before Pro or 6K/8K.',
  'LESSONS: when the user corrects a result in a project, call `learn_from_feedback` with their own words. A standing rule ("always", "never") goes through `propose_rule` instead.',
].join('\n');

/**
 * Build a fully-configured Kolbo MCP server (all tool groups registered)
 * WITHOUT connecting a transport. This is the reusable core shared by:
 *   - the stdio entrypoint below (npx / Kolbo Code), and
 *   - a remote HTTP host (kolbo-api) that creates one server per request with
 *     the caller's key injected via `opts.apiKey`.
 *
 * @param {object} [opts]
 * @param {string} [opts.apiKey]   Per-instance Kolbo API key (overrides env).
 * @param {string} [opts.apiBase]  API base URL override.
 * @param {boolean} [opts.apps]    Force-enable MCP Apps widget results. Set by
 *                                 the kolbo-api remote connector (claude.ai),
 *                                 whose stateless transport hides client
 *                                 capabilities. stdio hosts are auto-detected
 *                                 from the initialize handshake instead.
 * @param {boolean} [opts.meetingNotes] false hides the meeting notes tools
 *                                 (accounts without the feature; its routes 404).
 * @param {boolean} [opts.autoContext] Add the user's saved rules, the project brain and the
 *                                 prompt conventions to the replies agents already read
 *                                 (src/context.js). Off by default: Kobi web embeds this server
 *                                 and loads its own memory.
 * @param {boolean} [opts.waitOnRateLimit] Sit out the per-minute limit once instead of returning
 *                                 the 429. Off by default: a paid job can then start up to a minute
 *                                 after the call, so the host must cancel the call on a Stop.
 * @param {string} [opts.host]     'kobi' = running inside the Kobi app: the short instruction
 *                                 block. Anything else gets the full one. stdio reads KOLBO_HOST.
 * @returns {McpServer} a server ready to `.connect(transport)`.
 */
function createServer(opts = {}) {
  const client = new KolboClient(opts);

  const server = new McpServer({
    name: 'kolbo',
    title: 'Kolbo',
    version: '1.0.0',
    websiteUrl: 'https://kolbo.ai',
    // Connector avatar for hosts that render server icons (claude.ai tool
    // headers show this instead of a letter monogram).
    icons: [{ src: 'https://api.kolbo.ai/assets/kolbo-ai.png', mimeType: 'image/png', sizes: ['512x512'] }]
  }, {
    // Server-level instructions surfaced to the host model on initialize.
    // The single most common failure mode is project confusion — spell out
    // the project contract here so every client gets it without a skill file.
    instructions: opts.host === 'kobi' ? KOBI_INSTRUCTIONS : [
      // First on purpose: some hosts cut this block (Claude Code ended it inside rule 3b).
      'START HERE, before the first generation in a conversation: (1) If the work belongs to a project, find it with `list_projects` and `search`, and pass its id as `project_id` on every call. (2) Call `list_models` with the type you need, plus `project_id` when there is one. Its reply also carries KOLBO CONTEXT: the user\'s saved preferences, the project\'s rules and cast, and the prompt conventions. Apply them to every prompt and plan. (3) Before writing prompts for a model or workflow, open its guide with `read_kolbo_skill`. (4) When the user corrects a result or says how they want things done in a project, call `learn_from_feedback` with their words.',
      'PERSONAL FONTS: use list_fonts/get_font, upload_font for local stdio, create_font_upload_ticket for remote shell, or font_upload_widget for browser uploads. Never use media upload for fonts. Poll get_font_upload_status until ready, then pass up to three family IDs as font_ids to image creation/editing or image-mode Creative Director. Verify supports_custom_fonts in model discovery. The backend prepares private specimens; never render or attach specimens yourself.',
      'LOCAL FILES (how to give a Kolbo tool a file from the user\'s machine): ' + LOCAL_FILE_ROUTING,
      'PROMPT CONVENTIONS (Kolbo-specific — these change the OUTPUT, not just the metadata):',
      'A. Visual DNA: passing `visual_dna_ids` is not enough — every DNA in play must ALSO be tagged inside the prompt text as `@Name`, using the DNA name (e.g. "@Kobi walks into frame"). Moodboards are referenced the same way with `#Name`. Resolve names via `list_visual_dnas` / `list_moodboards`.',
      'A2. NUMBERED REFERENCE TAGS: every attached reference must ALSO be tagged in the prompt text by its 1-based position in the array you passed — `@Image1`, `@Image2` for `reference_images` / `source_images`, `@Video1` for `reference_videos`, `@Audio1` for `reference_audio_urls`. Say what each one contributes ("@Image1 is the character reference — preserve exact face", "@Video2 defines the camera move"). An untagged attachment is silently ignored by the engine even though it was uploaded and billed. Order is the contract: position N is bound to `@ImageN`, so append new refs, never insert. `@Image\\d+` / `@Video\\d+` / `@Audio\\d+` are reserved — they are never looked up as Visual DNAs.',
      'B. The full Kolbo skill is available through `read_kolbo_skill` (no arguments = the index), and as MCP RESOURCES under `kolbo://skill/`. Read the index first, then the matching `references/...` file before writing prompts for a specific model or workflow (per-model prompt rules, Visual DNA workflow, Creative Director, marketing, cost validation). Do this instead of guessing; the references exist precisely because the rules differ per model.',
      'PROJECT CONTRACT (read this before generating anything):',
      'Everything in Kolbo lives inside a PROJECT — sessions, generations, and media are all project-scoped.',
      '1. When the user names a project ("in my Acme project", "for the summer campaign"), call `list_projects` ONCE to resolve the name to an id, then pass that SAME id as `project_id` on EVERY subsequent generate_* / chat_send_message / upload_media / create_doc call in THIS conversation. There is no server-side sticky store — omitting `project_id` on any later call silently lands in the default "API Generations" bucket (flagged is_default:true). Once resolved, treat that id as required for the rest of the conversation.',
      '2. `list_projects` lists the user\'s platform projects (for generations/media/chat). `list_sessions` returns `project_id` on every row — echo that id on follow-up generate/chat/upload calls for work in that session. Do not confuse a generation `session_id` with a project id; they are not interchangeable. Empty leftover sessions after `move_session` can be removed with `delete_session` (soft-delete; `restore_session` undoes it).',
      '3. Misplaced work is fixable: `move_media` / `bulk_move_media` / `move_folder_contents` move media items between projects; `move_session` moves a whole session (plus its media) to another project. If the user says a generation landed in the wrong project, move it rather than regenerating.',
      '3b. PROJECT BRAIN: once a project is resolved, call `get_project_brain` ONCE before writing any prompt or plan for it and follow its rules and about_you_rules (the user\x27s taste, style and process for that project, learned from their own work). Keep the brain current without being asked: when the user corrects a result or says how they want things in that project, call `learn_from_feedback` with their own words (Kolbo decides what is worth keeping). When they say to remember something, add it with `add_brain_rule`. They can also reorganize it through you: `update_brain_rule` (wording, layer, pin), `move_brain_rule` (to every project), `delete_brain_rule`, and whole processes as playbooks (`save_brain_playbook`).',
      '4. If the user has not mentioned any project, omit `project_id` — the default bucket is correct in that case. Do not ask which project to use unless the user\'s intent is ambiguous.',
      '5. Written deliverables (plans, briefs, scripts, research summaries) can live in Kolbo too: author them as AI Docs with `create_doc` (project-scoped, editable in the app, shareable via `share_doc`).',
      '6. TIMEOUT HANDLING (applies to EVERY generate_* / edit_* / chat_send_message / transcribe_audio tool): each tool blocks and polls internally, then gives up after its own window if the job is not yet terminal. A timeout is NOT a failure — it returns `_timed_out:true` with the `generation_id` (not an error), because the job is almost always STILL RUNNING on the server (or already finished). Call `get_generation_status` with that `generation_id` and `wait=true` to keep checking until state="completed". NEVER conclude the generation failed and re-run the same tool from scratch after a `_timed_out:true` result — that wastes the user\'s credits by paying twice. DIRECTOR / BATCH JOBS follow the same convention through a dedicated tool: generate_creative_director runs its scenes (image OR video) in parallel and only reports state="completed" once EVERY scene is terminal; on `_timed_out:true` call `get_creative_director_status` (not get_generation_status) with the returned generation_id and keep checking. If scenes already carry image_urls/video_urls, they are done; do not regenerate.',
      '7. SESSION CONTINUITY — one task, one session, always: every generation tool returns a `session_id`. For ANY follow-up, refinement, retry, or next step on the SAME task, pass that session_id back — never start fresh. BATCH RULE (critical): when a single user request produces multiple parallel generations (e.g. "animate these 5 images", "generate 3 variants"), do NOT launch them all at once without a session_id. Instead: (1) run the FIRST generation without session_id to create the session, (2) capture the session_id from its response, (3) pass that session_id to ALL remaining generations in the batch. This keeps the entire batch in one session. Exception: only omit session_id and start fresh when the user explicitly starts an unrelated new task.',
      '8. LOCAL FILES / REFERENCE MEDIA — HOW TO HANDLE EVERY CASE. (A) User has a LOCAL file (audio, video, image, document) on their machine. What matters is WHERE THIS SERVER RUNS, not what your client can do — your own filesystem access is irrelevant if the server is somewhere else. On a LOCAL stdio install (server and client share a machine) → call `upload_media` with the absolute path, or pass the path straight to tools like `transcribe_audio` that accept local paths. Over a REMOTE connector the server cannot see that path no matter how capable you are, so a local path will always fail: if you can run shell commands or issue HTTP requests → call `create_upload_ticket` and POST the file to the returned upload_url yourself (fastest, no user interaction); if you cannot → call `media_upload_widget` IMMEDIATELY, the user uploads, and a `media.kolbo.ai` CDN URL comes back for any follow-up call. (B) You already have a public URL → pass it directly. A URL from generate_* / list_media / upload_media / media.kolbo.ai / any *.kolbo.ai host is ALREADY hosted — NEVER call upload_media on it (that duplicates the file). External (non-Kolbo) URLs may need one upload_media re-host; Kolbo URLs never do. NEVER search for DO Spaces keys, DigitalOcean credentials, or server-side upload credentials. NEVER ask the user to put the file on Google Drive, Dropbox, or Loom. NEVER invent or guess a URL. NEVER base64 anything but a tiny file — it costs context in proportion to file size; use the ticket or the widget instead.',
      '9. MODEL SELECTION — NAMED MODEL WINS, THEN STRENGTHS SUMMARY: ALWAYS pass a specific `model` on every generation tool — do NOT omit it (omitting falls back to "Smart Select" auto-routing, which hides the choice from the user; use it ONLY if the user explicitly asks you to auto-pick). If the user named a model this turn OR earlier in the conversation (including a compaction "Locked choices" / summary), that name is a FAMILY LOCK: pass it (or its display name) on every follow-up, including when the tool changes (text-to-video → image-to-video). Identifier resolution remaps a t2v id to the family\'s i2v sibling automatically. NEVER substitute a different brand because it is cheaper, faster, or "best balance" (Grok Imagine named → do not fire Seedance). If the named family has no variant for this modality, ASK — do not silently switch. Cheapest-summary routing applies ONLY when no model was named on this task: call `list_models` with the matching `type` and read each model\'s STRENGTHS SUMMARY — the "— …" clause printed after the credit cost — then pick the CHEAPEST model whose summary covers the task. `[NEW]` and `[RECOMMENDED]` badges, a high credit number, and "flagship"/"most intelligent" wording are NOT selection signals — never pick a model because it is newest, biggest or most expensive. Escalate to a premium/frontier model only when the user explicitly asks for maximum quality, or when no cheaper summary covers the requirement. Models printed under "Named-only" (no summary) are opt-in: use them only when the user names them. TEXT/CHAT: `chat_send_message` bills PER TOKEN, so the listed credit number is not the cost — a frontier text model (Claude Fable 5, GPT-5.6 Sol, Pro-class) costs 5-30x a mid-tier one per reply. Default ordinary chat (writing, brainstorming, Q&A, summarising) to a balanced mid-tier model and reserve the frontier tier for hard reasoning or long-form code the user asked for.',
      '10. IMAGE EDITING: for ANY prompt-driven / content edit of an existing image — "make it night", changing scene/lighting/colors, adding/removing/replacing objects, restyling — use `generate_image_edit`. Auto-pick only the latest GPT Image (`gpt-image-2.6-flare` / `gpt-image-2.6-sunburst`, edits via their `/edit` rows) or Nano Banana 3 (`nano-banana-3` / `nano-banana-3/edit`) for photoreal photo edits, object removal, keep-subject/remove-others, or crowd cleanup. Do NOT auto-pick Flux 2 / flux-2/edit / Flux Klein — those are generate-from-scratch / style, named-only for editing. Do NOT use `image_tools` for content edits — `image_tools` is ONLY for mechanical enhancements (upscale, expand/outpaint, remove-background, skin retouch). Its `magic_edit` operation is deprecated in favor of `generate_image_edit`. EXPANDING AN IMAGE: to widen/extend/uncrop an image or fit it into a wider frame while KEEPING the existing artwork, use `image_tools` with operation="zoom_out" (outpainting — original pixels preserved; size it with `zoom_out_percentage` or the `expand_left/right/top/bottom` pixel args). The "reframe" operation is NOT this: it re-generates the whole picture at a new aspect ratio and the subject comes back re-imagined. Only pick "reframe" when the user wants the shot re-taken, never when they want their image extended.',
      '11. PRESET CONTRACT: if the user asks for a preset, names a preset, or says to use one of their/Kolbo presets, you MUST call `list_presets` with the matching type before generation, resolve the named or closest matching preset, and pass its exact returned `id` as `preset_id`. Use type="image" for generate_image and type="image_edit" for generate_image_edit. Never silently ignore a preset request, never invent an id, and never claim a preset was applied unless `preset_id` was present in the generation call.',
      '12. DRAFT IS A TIER, NOT A RESOLUTION: when the user says "draft" (Hebrew "טיוטה") for a video — "480 draft", "draft mode", "480p draft" — pass `draft: true` on the generate_* call (or `resolution: "480p-draft"`) with the SAME model, e.g. `seedance-2-5`. Plain `resolution: "480p"` is a regular full-price render and is NEVER Draft. Draft exists only where list_models `supported_resolutions` includes "480p-draft"; if the chosen model lacks it, say so instead of silently rendering regular 480p.',
      '13. VIDEO UPSCALE SETTINGS: when the user asks to upscale a video with specific quality controls (6K/8K, Pro/fast, 10/12-bit, film restoration, AI-footage tuning, custom scale), use `video_tools` operation="upscale" with model "bytedance-upscaler/upscale/video" and pass the matching fields (`resolution` 1080p-8k or `scale_ratio`, `target_fps`, `enhancement_tier`, `enhancement_preset`, `fidelity`, `bit_depth`). Pro costs 10x and caps the source at 30s; 6K/8K cap at 120s/60s; 10/12-bit needs Pro. State the credit cost before running Pro or 6K/8K.'
    ].join('\n')
  });
  const progress = require('./progress');
  const { insufficientCreditsResult } = require('./tools/_shared');
  const usd = require('./usd');
  const tool = server.tool.bind(server);
  server.tool = (...args) => {
    const index = args.length - 1;
    const handler = args[index];
    if (typeof handler !== 'function') return tool(...args);
    args[index] = (params, extra) => progress.run(extra, async () => {
      // Only hosts that read the generation_id progress message get it: the old
      // Kolbo Code (client "kolbo") and Kobi, whose plugin sets
      // KOLBO_GENERATION_NOTICE=1. Claude Code's MCP client rejected it as an
      // unknown progress token and dropped the whole stdio connection
      // mid-session, killing every live widget's polling (3/3 logged drops,
      // 2026-10-21..22). KOLBO_CALLER_SESSION_ID is no gate: the old app sets it too.
      if (extra) extra.__kolboGenerationNotice = process.env.KOLBO_GENERATION_NOTICE === '1' || server.server?.getClientVersion?.()?.name === 'kolbo';
      // A USD developer-platform key is refused on /api/v1; route it to the
      // developer console (or a clear "not on USD plans yet"). See src/usd.js.
      // Detection costs nothing for credit keys: only a USD refusal triggers it.
      if (!toolOptions.remote && usd.routed(client)) return usd.call(args[0], params, client);
      try {
        const result = await handler(params, extra);
        if (!toolOptions.remote && usd.refusal(result) && await usd.isUsd(client)) return usd.call(args[0], params, client);
        return opts.autoContext === true ? await withContext(args[0], params, client, result, opts.host) : result;
      } catch (err) {
        if (!toolOptions.remote && usd.refusal(err) && await usd.isUsd(client)) return usd.call(args[0], params, client);
        // Running out of credits is the one refusal with an obvious next step,
        // so it gets a card instead of raw error prose. Wrapped HERE rather
        // than at each of the ~17 generation submit sites: any tool the server
        // can refuse for credits (generation, chat, stems) routes through this
        // single seam, which is also the only way a tool added later inherits
        // the behavior for free.
        const card = await insufficientCreditsResult(client, err, toolOptions).catch(() => null);
        if (card) return card;
        throw err;
      }
    });
    return tool(...args);
  };

  // Register all tools. `inlineImages` (off by default) is opt-in: only the
  // remote HTTP host enables it, so stdio clients (Kolbo Code / Desktop / Cursor)
  // keep identical text-URL output. `apps` gates interactive widget results
  // (MCP Apps) the same way — see src/apps/index.js.
  // `commerce: false` strips every surface that sells or points at buying
  // subscriptions / credit packs: `show_plans` is not registered and a credit
  // refusal renders a plain "out of credits" card with no prices or pricing
  // link. OpenAI rejected the Kolbo.AI ChatGPT app twice on 2026-09-06 for
  // "commerce for disallowed offerings (digital goods/services)" — the plans
  // card IS that offering. kolbo-api enables this for `?client=chatgpt`.
  const toolOptions = {
    inlineImages: !!opts.inlineImages,
    remote: !!opts.remote || !!opts.apps,
    apps: !!opts.apps,
    asyncGenerations: !!opts.asyncGenerations,
    commerce: opts.commerce !== false,
  };
  registerGenerateTools(server, client, toolOptions);
  registerModelTools(server, client, toolOptions);
  registerVoiceTools(server, client, toolOptions);
  registerChatTools(server, client, toolOptions);
  registerVisualDnaTools(server, client, toolOptions);
  registerMoodboardTools(server, client, toolOptions);
  registerColorPaletteTools(server, client, toolOptions);
  registerFontTools(server, client, { apps: toolOptions.apps, allowLocalFiles: opts.allowLocalFiles === true && !toolOptions.remote });
  registerEditorTools(server, client);
  registerFlowTools(server, client);
  registerTrendTools(server, client, toolOptions);
  registerMorphiousStyleTools(server, client);
  registerAvatarTools(server, client);
  registerAnalyzeTools(server, client, toolOptions);
  registerVideoInspectionTools(server, client);
  registerMediaTools(server, client, toolOptions);
  registerPresetTools(server, client, toolOptions);
  registerArtifactTools(server, client, toolOptions);
  registerProjectTools(server, client, toolOptions);
  registerBrainTools(server, client);
  registerAgentTools(server, client, toolOptions);
  registerSkillTools(server);
  registerDocTools(server, client, toolOptions);
  registerReviewTools(server, client, toolOptions);
  registerMusicLibraryTools(server, client, toolOptions);
  registerStockLibraryTools(server, client, toolOptions);
  registerAudioStemTools(server, client, toolOptions);
  registerBlenderTools(server, client, toolOptions);
  registerAdobeTools(server, client, toolOptions);
  registerResolveTools(server, client, toolOptions);

  // MCP Apps widget resources (ui://kolbo/*). Registering resources is inert
  // for text-only hosts — they never fetch them.
  registerApps(server);
  // Serve skill/ as standard MCP resources so connector clients — which never
  // run `npx @kolbo/mcp install` — can still read the operating guidance.
  registerSkillResources(server);
  // Every media-input tool advertises the local-file route that works on THIS
  // transport. Without it, a remote-connector model reads "absolute local path",
  // sees no filesystem, and tells the user Kolbo cannot accept their file —
  // the single most-reported failure, despite the upload tools existing.
  attachFileInputHints(server, toolOptions);
  // Social Planner: on by default (the API decides which platforms each account may use and
  // 404s for none). The hosted connector passes socialPlanner:false for accounts with no open
  // platform; stdio users can hide the tools with KOLBO_SOCIAL_PLANNER=0.
  if (opts.socialPlanner !== false && process.env.KOLBO_SOCIAL_PLANNER !== '0') registerSocialTools(server, client, toolOptions);
  // Meeting notes (the notetaker): on by default; the API answers 404 while the feature is off for the
  // account. The hosted connector can pass meetingNotes:false; stdio users can set KOLBO_MEETING_NOTES=0.
  if (opts.meetingNotes !== false && process.env.KOLBO_MEETING_NOTES !== '0') registerMeetingTools(server, client);
  // OpenAI public-app review requires every exposed tool to declare the three
  // safety hints explicitly. The exact contract also fails closed when a tool
  // is added or removed without a classification.
  attachToolAnnotations(server);
  // Declaration-level `_meta['ui/resourceUri']` on every widget-carrying tool —
  // claude.ai prepares the widget iframe from tools/list, not from the result.
  attachToolWidgetMeta(server);
  // Renamed tools keep answering to their old names (cached connectors, saved
  // flows, older skills) without being listed: tools/list enumerates
  // _registeredTools with Object.entries, tools/call looks names up directly.
  for (const [oldName, newName] of Object.entries(RENAMED_TOOLS)) {
    const registered = server._registeredTools[newName];
    if (registered) Object.defineProperty(server._registeredTools, oldName, { value: registered, enumerable: false, configurable: true });
  }

  return server;
}

// Old tool name -> current name. Append-only: an old name must keep working.
const RENAMED_TOOLS = {
  edit_image: 'image_tools',
  edit_video: 'video_tools',
  animate_photo: 'talking_photo',
  resolve_capture_frame: 'davinci_capture_frame',
  resolve_edit_timeline: 'davinci_edit_timeline',
  resolve_get_command_status: 'davinci_get_command_status',
  resolve_get_project: 'davinci_get_project',
  resolve_get_timeline: 'davinci_get_timeline',
  resolve_import_media: 'davinci_import_media',
  resolve_list_sessions: 'davinci_list_sessions',
  resolve_run_script: 'davinci_run_script',
  search_music_library: 'synci_search',
  browse_music_library: 'synci_browse',
  get_music_library_facets: 'synci_facets',
  get_music_track_audio: 'synci_track_audio',
  get_music_track_related: 'synci_track_related',
  get_music_track_lyrics: 'synci_track_lyrics',
  acquire_clean_music_track: 'synci_acquire_track',
  import_music_track_to_library: 'synci_import_track',
  analyze_video_evidence: 'analyze_extracted_clip',
  transcribe_video_evidence: 'transcribe_extracted_clip',
};

async function main() {
  const server = createServer({ allowLocalFiles: true, autoContext: true, waitOnRateLimit: true, host: process.env.KOLBO_HOST });

  // Node kills the process on an unhandled rejection / uncaught exception. In a
  // long-lived stdio server that is not a stack trace the user ever sees — the
  // host just reports "MCP server disconnected", mid-conversation, with the
  // generation still running server-side. A tool error is recoverable; a dead
  // process is not, so log to stderr (stdout is the JSON-RPC channel) and stay
  // up. Only the stdio entrypoint does this — an embedding host (kolbo-api)
  // keeps its own process semantics.
  process.on('unhandledRejection', (err) => {
    console.error('[kolbo-mcp] unhandled rejection (server staying up):', err);
  });
  process.on('uncaughtException', (err) => {
    console.error('[kolbo-mcp] uncaught exception (server staying up):', err);
  });

  // Start the server with stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

// Widget plumbing for HOST developers embedding Kolbo widgets themselves
// (e.g. kolbo-api's Kobi Act) — everything else in ./apps stays internal.
// UI: tool-name-agnostic resource URI map. TOOL_WIDGETS: tool name -> URI, so
// a host can resolve which widget a given tool call carries without deep-
// requiring internals. uiMeta/widgetHtml: same helpers registerApps() uses
// internally, re-exported so a host never has to re-derive them. Additive
// only — existing consumers (claude.ai, Desktop, npx) are unaffected.
const { UI, TOOL_WIDGETS, uiMeta, widgetHtml } = require('./apps');
const { registerSkillResources } = require('./skillResources');

module.exports = { main, createServer, UI, TOOL_WIDGETS, uiMeta, widgetHtml };

// Auto-run when invoked directly (e.g. `node src/index.js` or via the published
// bin/kolbo-mcp.js wrapper). Consumers that `require()` this module to embed it
// inside another process (the Kolbo Code CLI's `kolbo mcp serve` subcommand)
// should call `main()` themselves.
if (require.main === module || require.main?.filename?.endsWith('kolbo-mcp.js')) {
  main().catch(err => {
    console.error('Failed to start Kolbo MCP server:', err);
    process.exit(1);
  });
}

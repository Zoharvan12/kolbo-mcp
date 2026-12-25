# @kolbo/mcp — Kolbo AI MCP Server

## ⛔ CRITICAL: BACKWARD COMPATIBILITY RULES — READ BEFORE TOUCHING ANY TOOL

**This is a published npm package used by real people through cached `npx` installs.** Old versions stay in the wild for months. The tool surface is a PUBLIC CONTRACT — breaking it silently strands users.

### The three commandments

1. **NEVER RENAME AN EXISTING TOOL.** Not in a minor release, not in a patch. A rename looks like "just a cleanup" but it breaks every user on an older cached version — their LLM calls the old name and the server returns "tool not found." If you must rename, keep the OLD name as an alias that forwards to the new implementation for at least one full major version.

2. **NEVER REMOVE AN EXISTING TOOL.** Same reason. If a tool is truly dead, deprecate it: mark it as deprecated in the description, log a warning when called, and keep it working. Only remove in a major version bump with release notes.

3. **NEVER CHANGE AN EXISTING TOOL'S ARG NAMES OR REQUIRED FIELDS IN A BACKWARD-INCOMPATIBLE WAY.** Adding a new optional arg is fine. Making a previously-optional arg required is NOT fine. Renaming `prompt` to `text` is NOT fine. Changing the type of an existing arg is NOT fine. These are all silent breakages for cached clients.

### What IS safe (additive changes = minor bump)

- Adding a brand new tool with a new name.
- Adding a new **optional** arg to an existing tool (with a sensible default).
- Improving a tool's description text.
- Broadening accepted values (e.g., accepting more aspect ratios).
- Fixing a bug in a tool's internal implementation that doesn't change inputs/outputs.

### What REQUIRES a major version bump

- Renaming or removing a tool.
- Renaming an arg.
- Removing an arg (even if "nobody uses it").
- Making an optional arg required.
- Changing an arg's type (`string` → `number`, single value → array).
- Changing the shape of a tool's response in a way that breaks a JSON consumer.

### Why this matters more than it looks

- Users install via `npx -y @kolbo/mcp` — npx **caches packages**. A user who installed 3 months ago may still be running v1.0 until their cache invalidates.
- When Claude Desktop / Cursor / Claude Code starts the MCP server, the server registers whatever tools its version knows about. The LLM sees that list and calls those names.
- If you rename `generate_image` → `create_image` and publish as 1.2.0, users on 1.1.x will have an LLM that still says "I'll use generate_image" — and everything works for them. But anyone on the new version calling the old name gets "tool not found." **The moment we force-push breaking changes is the moment we fragment the user base.**

### Versioning cheatsheet

| Change | Version bump |
|---|---|
| New tool, new optional arg, description tweak, bug fix | **minor** (1.1.0 → 1.2.0) |
| Internal refactor, dependency update, no user-visible change | **patch** (1.1.0 → 1.1.1) |
| Rename / remove / break an existing tool or arg | **major** (1.1.0 → 2.0.0) + deprecation path + release notes |

### Deprecation path (when you actually do need to break something)

1. Add the new tool/arg/shape alongside the old one. Both work.
2. Mark the old one as deprecated in its description: `'[DEPRECATED: use new_tool_name] ...'`.
3. Ship as minor. Wait at least one cycle (months, not days).
4. In the next major version, remove the old one. Release notes explicitly call out the removal.

**If you're a coding agent and you're about to rename or remove a tool without doing all four steps: stop and ask the human first.**

## Overview

### Remote Code sessions planning

Canonical four-repository plan: `../kolbo-code/docs/remote-sessions-plan-2026-10-07.md`. Planning only; not implemented or published. Code conversations need an additive `code_*` family, separate from media `list_sessions` and related tools. Ordinary API keys/`kolbo` OAuth scope do not confer machine control. Embedded Kobi Act receives no control adapter or allowlist additions; permission approval remains in authenticated human UI. Update the canonical Code skill and tool/annotation/submission contracts when implementation lands.

### Personal fonts

| Tools | Contract |
| --- | --- |
| list_fonts, get_font, get_font_upload_status | Account library and preparation status |
| upload_font | Dedicated multipart font upload; local file access explicitly enabled only in stdio main |
| create_font_upload_ticket, font_upload_widget | Remote shell and browser uploads via one-use scoped tickets |
| rename_font, delete_font | Account library management |

Image creation/editing and image-mode Creative Director accept optional `font_ids`. Keep specimens out of reference-image contracts and media upload. Exported `createServer()` must deny local font reads by default, including embedded Act hosts. Update the canonical personal-fonts skill reference with tool changes.

MCP server exposing Kolbo AI generation, chat, Visual DNA, and moodboard capabilities as native tools in Claude Code/Desktop. Published as `@kolbo/mcp` on npm.


## Distribution channels

This package is consumed in three ways:

1. **Kolbo plugin for Claude Code** — `Zoharvan12/kolbo-claude-plugin` is a dedicated tiny repo (~6 files) that wraps this MCP with a `userConfig` API-key prompt. Users install with `claude plugin marketplace add Zoharvan12/kolbo-claude-plugin && claude plugin install kolbo@kolbo`. The plugin executes `npx -y @kolbo/mcp`, so **any change here flows to plugin users on next `npx` cache refresh** — no plugin re-publish needed for backend tool updates. The plugin's `version` (in `kolbo-claude-plugin/.claude-plugin/plugin.json`) auto-bumps via the sync workflow in kolbo-code whenever `SKILL.md` changes; manually bump only for manifest / MCP server config changes.
2. **Kolbo Code CLI** — `kolbo-code/packages/opencode/src/mcp/wire.ts` writes a stdio MCP config that runs `npx -y @kolbo/mcp` on `kolbo auth login`.
3. **Manual setup** — Claude Desktop / Cursor / vanilla Claude Code users who edit `claude_desktop_config.json` by hand (see README).
4. **MCP resources** — since v1.52 the skill tree is ALSO synced into this repo's `skill/` dir (by the kolbo-code skill-sync bot) and served as `kolbo://skill/` MCP resources via `src/skillResources.js`. Edit the skill in kolbo-code, NEVER in `skill/` directly (it's a generated mirror). The same bot mirrors every other skill in `kolbo-code/packages/opencode/skills/` into `skills/` (the Kobi Code app skill set, which the app loads from the @kolbo/mcp it serves, so they update with the MCP) and the kolbo skill into `plugins/kolbo/skills/kolbo/`. Never edit `skills/` or `plugins/kolbo/skills/` here either.
   **Automatic context** (since v1.162): agents rarely read the resources or call `get_project_brain` (2-3% of generation days), so `src/context.js` adds the user's saved rules, the project brain and the prompt conventions to the replies of `list_models`, `get_project`, `list_sessions`, a one-match `list_projects` and `generate_*`. Opt-in with `createServer({ autoContext: true })`: on for stdio (the Kobi app included) and the hosted connector, off where Kobi web embeds the tools. It adds a SECOND text block plus `structuredContent.kolbo_context`; never change `content[0]`. `read_kolbo_skill` serves the same skill files as a tool, for hosts whose model cannot open resources.

**When adding, renaming, or changing tool behavior here, you MUST update the skill tree at `kolbo-code/packages/opencode/skills/kolbo/`** — the canonical skill loaded by both the Kolbo Code binary AND the Claude Code plugin. That tree is the only place that teaches the LLM how to route to your tool. As of skill v0.4.0 the tree uses progressive disclosure:

```
kolbo-code/packages/opencode/skills/kolbo/
├── SKILL.md                          # always-loaded core: tool inventory, hard rules, routing index
├── VERSION                           # synced to plugin manifest + SKILL.md frontmatter
└── references/
    ├── models/                       # per-model prompt rules — mirrors kolbo-api/src/config/systemPrompt.js
    │   ├── seedance.md, gpt-image.md, nano-banana.md, veo.md, creative-director.md,
    │   ├── music.md, html-presentation.md, landing-page.md, visual-code.md, prompt-copilot.md
    └── workflows/                    # cross-cutting / use-case routing
        ├── marketing-studio.md       # UGC + ad video modes — routes to generate_video*, generate_elements, generate_creative_director
        ├── dtc-ads.md                # composed brand ad images — generate_creative_director + brand-kit prompts
        ├── product-photoshoot.md     # 10 modes for brand product imagery — generate_image / generate_creative_director
        ├── marketplace-cards.md      # Amazon/Shopify listings — generate_creative_director with compliance-aware prompts
        ├── visual-dna.md, production-log.md, transcription.md, research-first.md,
        ├── media-library.md, cost-and-validation.md, troubleshooting.md
```

**What to update when you change a tool:**
- New tool → its guide is required: `check-skill-tools.js` fails the release when any tool in `tool-contract.json` is not named in backticks, by its exact name, somewhere in the skill (a `*_social_*` family pattern does not count). Write the guide in kolbo-code (the canonical tree). Merge this repo's code first, without a version bump, then the guide: the skill sync releases both together.
- The same script stops a release when `skill/` or `skills/` holds a private path, a 24-character id, a skill that does not ship, "not released" beside a live tool, a `SKILL.md` over 48 KB, or a `kolbo` / `video-production` description without the users' words in its first 400 characters. Fix the text in kolbo-code.
- New tool, new optional arg, or routing change → add a row to `SKILL.md`'s tool inventory + (if relevant) a row to the routing index pointing at the right `references/*.md`. Bump `references/models/*.md` or `references/workflows/*.md` content if the new behavior changes prompt rules or workflow shape.
- Tool description tweak only → no skill change needed (the description ships from the MCP server itself).
- New backend-only capability that needs a brand-new use case (e.g. a dedicated marketing-ad endpoint) → add a new `references/workflows/<name>.md` AND a row in SKILL.md's routing index.

CI in kolbo-code (`.github/workflows/validate-skill.yml`) enforces frontmatter, version-sync, link resolution, and the rebrand rule (zero `higgsfield` mentions). Don't get blocked by it — just keep links + frontmatter version in sync with `VERSION`.

## Architecture

Node reference downloads import `undici/index.js`, not bare `undici`:
the desktop Bun runtime substitutes an incomplete built-in Agent for the latter.
Bun downloads use native fetch against validated IPs with original Host/SNI,
mandatory TLS verification and proxy routing disabled; its node:tls compatibility
path showed intermittent empty peer certificates. Keep DNS pinning and redirect checks intact. Validate with Node network fixtures
and a real download through the compiled Bun runtime before releasing changes.
DNA preparation failures before submission must say that no profile was created
by that attempt. Elements rejects contradictory explicit Total/SHOT declarations
and tool duration/aspect/shot flags before submission, without rewriting prompts.

```
Claude Code/Desktop → stdio → @kolbo/mcp → HTTP (X-API-Key) → api.kolbo.ai/api/v1/*
claude.ai (web)     → HTTPS → api.kolbo.ai/mcp (OAuth) → createServer({ apps:true }) per request
```

## MCP Apps — Interactive Kolbo Widgets (v1.30+, live since 2026-07-11)

`video_tools` carries source/mask videos, image and audio inputs in its widget reference fields on submit and completion. Build these fields from the resolved request body so local files preview via the same uploaded CDN URLs sent to the API.

Kolbo Review uses `ui://kolbo/review.html` (`src/apps/widgets/review.js`) on `create_review_asset`, `get_review_asset`, `add_review_version` and `list_review_assets`: a player with note markers where the user posts timestamped notes, replies, resolves and sets status in chat. Every write goes through the existing review tools via `callTool`; voice memos and drawings stay in the app. Review results carry `open_url` (owner app link) beside the guest `share_url`.

`check_credits` uses `ui://kolbo/credits.html` on widget hosts, showing a snapshot of total, plan, credit-pack, and redemption credits. Its structured payload includes the full `credits` object; text-only hosts keep the original text response. Both name the connected account's email, so an agent holding several Kolbo connections can tell them apart.

Tool results render as branded, live-updating mini-apps inside claude.ai and Claude
Desktop (MCP Apps / SEP-1865). Full design: `docs/APPS-DESIGN.md`. Rules:

- **Gating**: `appsEnabled(server, options)` — `opts.apps === true` (kolbo-api remote
  connector), a stdio client declares `io.modelcontextprotocol/ui`, OR Codex Desktop
  identifies as `codex-mcp-client` while its desktop-origin environment marker is
  present (Codex currently mounts declared app resources without advertising the UI
  extension). `KOLBO_MCP_APPS=1|0` overrides locally. **Text hosts (Claude Code,
  Codex CLI, Cursor) keep the blocking text response — load-bearing for backward
  compatibility.**
- **Two `_meta` layers, BOTH required**: claude.ai decides to mount the iframe from the
  TOOL DECLARATION meta in tools/list (`attachToolWidgetMeta()` mutates
  `server._registeredTools` post-registration — legacy `server.tool()` has no _meta
  param) AND the RESULT carries `_meta['ui/resourceUri']` + `structuredContent`.
  New widget tool ⇒ add it to the `TOOL_WIDGETS` map in `src/apps/index.js`.
- **Generation tools on UI hosts return IMMEDIATELY** after submit; the widget then
  polls with QUICK status reads (`wait:false`): 3s for the first minute, 6s to five
  minutes, 12s after, plus jitter; failures back off (doubling, 30s cap); Check
  status resumes in the card. Do NOT go back to long `wait=true` widget polls: each
  held a host slot for up to 45-180s, and with a dozen-plus live cards in one chat
  (17 fired in a minute, 2026-10-22) cards queued behind each other on Generating
  while their images were done. Every `get_generation_status` call writes one
  stderr line (`[kolbo] get_generation_status ...`), visible in Claude Code's
  `mcp-logs-kolbo` — widget polls are otherwise absent from host logs. Pattern:
  submit → `if (ui()) return uiGenerating({...})` → blocking-poll fallback. List tools:
  build text → `if (ui()) return uiResult(UI.mediaGrid, text, structured)`. The widget
  path must NEVER change the text payload.
- **`transcribe_audio` waits inside the call** (up to the status tool's window: 180s stdio,
  45s remote) and returns the FINISHED card. Claude's desktop app often accepts a card's own
  `tools/call` and never answers it, so a card handed back as `generating` spins forever
  and spins again on every reopen of the chat (production access log, week to 2026-12-19:
  0 of 31 cards answered over stdio, 23 of 133 over the connector). Images and audio do
  the same (`completeInline`: 180s stdio, 40s remote; batches and failures included).
  After 40s of waiting the job is untracked, so a host that gives up on the call never
  cancels paid work. Video, 3D and Creative Director outlive the window and keep the live
  card. When a read stays unanswered for 30s both cards say so and offer Open in Kolbo.
- **Per-minute limit (429)**: only the stdio server sits it out once (`waitOnRateLimit`). The
  hosted connector and hosts that embed the tools get the 429 at once: after a wait the paid job
  would start when the host has given up on the call, or after a Stop it never passed on. An
  embedder may turn it on once its Stop aborts the running `callTool`. A read that a card polls,
  or that only decorates one, passes `{ retry429: false }`. Uploads wait once on every host.
- **Every result path of a TOOL_WIDGETS tool must attach structuredContent.** The
  generation/transcript widgets also recover completed legacy text-JSON results so a
  host-capability mismatch cannot leave an eternal Preparing card. This is not
  optional per-call: hosts that mount from the tool DECLARATION (Claude Code
  desktop) prepare an iframe on EVERY call, so a text-only return leaves a dead
  empty widget shell. `list_models` used to gate structuredContent on
  `display_catalog` and did exactly that — it now always ships the catalog and
  passes `compact: true` for internal lookups (widget renders one expandable
  "Browse" row). Collapse is the LAST-RESORT path only (host/version mismatch).
- **Icons: NEVER use emoji in widget UI.** Emoji (⬇🖼🎬📄⚠✓ …) render as tofu boxes in
  many host iframes. Use the shared inline-SVG set instead: `ICONS.<name>` (download,
  upload, play, pause, check, x, warn, retry, edit, open, arrowRight, sparkle, clock,
  sound, mic, image, video, audio, document, cube, file) and `kindIcon(mediaType)`, both
  defined in the shared runtime in `src/apps/html.js` (currentColor, 1em, `.k-ic` CSS in
  theme.js). ICONS is available in every widget SCRIPT block. For icons in a static BODY
  template, leave the element empty and set `el(id).innerHTML = ICONS.x` in the script.
  Emoji is OK ONLY inside chat-message text sent via `sendMessage` (renders in Claude's
  markdown, not the iframe).
- **Model selection: steer the LLM to pass a specific `model`, never Smart Select.**
  Connector instruction #9 (`src/index.js`) + each generation tool's `model` description
  tell the model to pick a concrete model (call list_models if unsure) rather than
  omitting → auto-pick. Backend still SUPPORTS omitting (K_AUTO); we just don't encourage
  it from the MCP. Concrete provider defaults (music→Suno, TTS→eleven_v4) are fine to keep.
- **CSP**: widget iframes are deny-by-default. External assets must be allowlisted in
  `WIDGET_CSP.resourceDomains` (`src/apps/index.js`) — EXACT hosts first, wildcards
  second (not all hosts honor wildcards). New CDN bucket ⇒ add it there AND to the
  download-proxy allowlist in kolbo-api `src/modules/mcpConnector/download.js`.
- **⚠️ `structuredContent` SHADOWS `content[].text` — never ship an agent-facing payload
  as text only on a widget-carrying tool.** Hosts that mount the widget (claude.ai,
  Claude Code desktop) hand the MODEL `structuredContent` and DROP the text block. A tool
  in `TOOL_WIDGETS` therefore has to put everything the agent needs INTO the structured
  payload — the widget ignores extra keys, so just add them. Cost of forgetting: v1.53.1
  (406a51e) made `list_models` always attach the curated 6-per-group catalog, so
  `format:"json"` silently returned the picker instead of the raw documents and 43 of 49
  `text_to_video` identifiers became undiscoverable by any MCP call — which on 2026-08-09
  bought a much more expensive model after `minimax-h3` could not be found. Guarded by
  `check-model-catalog.js` (enumeration + identifier resolution, in `prepublishOnly`).
- **A model NAME is not unique — resolve it with the calling tool's type.** The catalog
  publishes one doc per MODALITY under a shared display name ("Kling 2.6 Pro" is both
  `kling-video/v2.6/pro/text-to-video` and `…/image-to-video`; "Nano Banana 2" is both the
  t2i model and its editor). `canonicalModelId(client, model, type)` takes the caller's
  catalog type and MUST be given it by every generate tool — without it the shortest
  identifier won, so on 2026-08-10 `generate_video_from_image` with "Kling 2.6 Pro"
  submitted the TEXT-to-video endpoint with an image attached and billed the t2v SKU.
  Only `image_tools` / `video_tools` pass no type (operation-routed, no single type).
  Guarded by `check-model-catalog.js` §5, which asserts the resolution AND that each
  tool actually passes its type.
- **A card may poll only `get_generation_status` or `get_creative_director_status`.** Any other
  `poll_tool` in a payload is ignored: a tool result must not be able to make the card call
  an arbitrary tool. Result pictures and input clips load only near the screen.
- **Grids are PAGED contact sheets, not growing lists.** `media-grid` renders one
  page of square `.k-tile`s (12; 6 when the payload is mostly audio rows) with a
  `.k-pager` — chevrons + dot pills — underneath, so the card keeps a constant
  height whatever the result count. `list` uses the same pager at 8 rows. Titles ride
  a gradient scrim INSIDE the tile (`.k-tile-cap`), never a text block under it, and are
  always visible; only Use/Download wait for hover (`@media (hover:none)` pins them on
  for touch hosts). Prices, Purchased and Hidden are badges on the tile. Card style (v1.105, modelled on Higgsfield's widget): title left + Kolbo mark
  right, no header rule, no "Powered by" footer (footer shows only the credit cost),
  one quiet chip line, media in an inset `--panel`, lightbox with a filmstrip.
  No backdrop-filter on the scrim — a dozen blurred strips over a dozen images forces
  a per-frame backdrop re-sample on phones, same reason `.k-gen-badge` has none.
- **Paging is a server contract: `page_tool` + `next_args`.** Back/Next walk the
  pages already in `state.items` with no network call; Next PAST the last loaded page
  calls the server, and only when the payload carries `page_tool` (the tool to call)
  and `next_args` (the exact args for the NEXT page — the server knows its own arg
  names: page/limit, offset, cursor). Each page's response carries the following
  page's `next_args`; none means last page and the Next control retires itself. A
  tool with no server pagination ships everything (cap 300). Before 1.87.8 only
  `list_media` said how to page, so every other grid rendered a Load more that did
  nothing. Only `list_media` may page from `query` alone: any other tool must send
  `next_args`, or Next stops at the loaded rows. Guarded by `pagerFollowsNextArgs` in `check-widget-render.js`. In Kolbo
  Code the bridge forwards any widget `tools/call` to `POST /mcp/kolbo/call` (2.4.30+).
- **Never show a raw id on a card.** Generation cards identify the model and the
  voice by their CLEAN catalog name + icon/portrait. `modelInfo()` / `voiceInfo()`
  (`src/apps/index.js`, both cached 10 min off `/v1/models` and `/v1/voices`) do the
  resolution; `uiGenerating()` writes `model_name`/`model_icon`/`voice_name`/
  `voice_thumbnail` at submit, and `get_generation_status` re-writes them from the
  status result so the FINISHED card names what actually ran (raw `google_tts` →
  "Google TTS", raw `he-IL-Chirp3-HD-Kore` → its portrait) instead of the
  pre-submit "Smart Select" guess. The widget repaints its chips in `renderResult`
  for exactly this reason — `sc.model`/`sc.voice` stay raw for Recreate + model
  context, `modelLabel()`/`voiceLabel()` are what render. Guarded by
  `check-widget-render.js` (completed-card assertions) and `smoke.js` (resolution +
  cache-hit count).
- **Model icons**: bare `Model.avatar` filenames resolve to
  `kolbo-general-media.fra1.cdn.digitaloceanspaces.com/models_icons/` — the ONLY host
  claude.ai's sandbox loads (api.kolbo.ai is blocked by our own Cloudflare bot rules;
  app.kolbo.ai's SPA catch-all returns 200 text/html for missing files). Mirroring is
  automatic: kolbo-api `src/jobs/modelIconsCdnSync.js` runs on every startup.
- **Downloads**: widget Download buttons route through
  `GET api.kolbo.ai/mcp/download?url=` (forces Content-Disposition attachment — plain
  CDN URLs open media inline). Per-item hover ⬇ button on every media cell. Kolbo hosts
  only: a provider's own file opens directly, because the proxy refuses it. A new Kolbo
  storage host goes in `PROXY_HOSTS` (`src/apps/html.js`) AND kolbo-api `download.js`.
- **Picking an item** (Use, a row, a tile) goes through the shared `toChat()` in
  `src/apps/html.js`: insert-text where the host supports it, otherwise a chat message for
  an explicit Use button and a visible line to copy for a plain click. Never call
  `insertText` alone; claude.ai and ChatGPT do not have it.
- **Lightbox / fullscreen**: EVERY media click opens the shared lightbox (`openPeek`
  in `src/apps/html.js`) — mark a node `data-peek` (via `peekAttrs()`) and one
  delegated listener opens it, paging through the other `data-peek` items in the
  same `#stage`. It shows in-card at once (card grows to fit, media contained, never
  cropped), then requests host fullscreen (`ui/request-display-mode`); size reports
  are SUPPRESSED while fullscreen (`kolbo.setFullscreen`). Host iframes never get
  `allow="fullscreen"`, so native `<video>` fullscreen is always dead: it is hidden,
  and a MutationObserver gives every `<video controls>` an Expand button that opens
  the lightbox at the current time. Never wire a click to a host round-trip alone.
- **Deep links**: submit responses carry `session_id`/`project_id`; `buildOpenUrl()` in
  `_shared.js` maps tool → app route (hyphen slugs verified against kolbo-map pages;
  ProjectContext switches project from `?project=`). Tools with no session page fall
  back to app.kolbo.ai — never invent URLs.
- **Widget JS lives in template literals**: `\'` collapses to `'` and ships a syntax
  error = blank card. `npm run smoke` new-Function-parses every widget script and is
  publish-blocking. Never put `*/` inside widget block comments.
- **Zohar rules**: no ETAs/progress percentages in widgets (spinner + skeletons only);
  no tool/model COUNTS in any user-facing copy — use-case language.
- **Files**: `src/apps/index.js` (registrar, TOOL_WIDGETS, CSP, icon resolution,
  `canonicalModelId` lenient model names), `src/apps/bridge.js` (hand-rolled iframe
  JSON-RPC bridge — do NOT swap for the 337KB official bundle), `src/apps/theme.js`
  (Kolbo Liquid Glass tokens — keep in sync with kolbo-map), `src/apps/widgets/*.js`,
  `src/tools/_shared.js` (`uiGenerating` / `uiCompleted` / `buildOpenUrl`).

## Release Pipeline (the ONLY way changes reach users)

Full runbook: the `kolbo-mcp-release` skill
(`C:\Users\Zohar\.agents\skills\kolbo-mcp-release\SKILL.md`). Short form:

1. `npm pkg set version=X.Y.Z` → `npm run smoke` (publish gate) → commit →
   `git tag vX.Y.Z` → push main + tag.
2. The tag push triggers the GitHub Action → npm publish with provenance.
3. In kolbo-api: `npm install @kolbo/mcp@X.Y.Z --save` → push master (auto-deploys).
4. Verify prod: `/var/www/kolbo-api-prodution/node_modules/@kolbo/mcp/package.json`
   via prod-ssh (NOT `/var/www/kolbo-api` — wrong dir).

Operational notes: claude.ai caches a connector's tools/list — tool-declaration changes
need the user to disconnect/reconnect the connector. Widget HTML is fetched fresh per
render, BUT already-rendered cards in old chats keep their old code. The skill-sync bot
pushes `chore(skill)` commits to main — rebase before pushing.

## File Structure

```
bin/kolbo-mcp.js         — npx entry point
src/index.js             — MCP server setup (registers all tool groups)
src/client.js            — HTTP client (get, post, delete, postMultipart, X-API-Key auth)
src/polling.js           — Poll until terminal state (PollingTimeoutError carries generation_id)
src/tools/_shared.js     — Shared URL/path resolver + SSRF guards (import from any tool file)
src/tools/local-rehost.js — Wraps the generate-tools client: any absolute local path in a JSON POST body is
                            uploaded to the media library and replaced by its CDN URL (stdio hosts only)
src/tools/generate.js    — All generation tools (image, image-edit, video, video-from-image,
                            video-from-video, elements, first-last-frame, lipsync,
                            creative-director, music, speech, sound, 3d, transcribe,
                            image_tools, video_tools, cancel_generation, trim_video,
                            get_generation_status, get_creative_director_status)
src/tools/audio_stems.js — Stem separation (separate_audio_stems, clean_dialogue_leftovers,
                            separate_ambience). Inline routes: explicit timeoutMs, no pollOrTimedOut
src/tools/voices.js      — Voice tools (list_voices, clone_voice, design_voice, import_elevenlabs_voice, delete_voice)
src/tools/models.js      — Discovery tools (list_models, check_credits)
src/tools/chat.js        — Chat tools (send, list conversations, get messages)
src/tools/visual_dna.js  — Visual DNA CRUD (thin wrapper that imports from _shared)
src/tools/moodboards.js  — Moodboard discovery (list, get)
src/tools/color_palettes.js — Color DNA CRUD (list, analyze, create, update, delete, activate, deactivate — sticky account-wide palette applied to every generation)
src/tools/media.js       — Media library: media_upload_widget, create_upload_ticket, upload_media, list_media, get_media, delete_media, restore_media,
                            permanently_delete_media, move_media, bulk_delete_media, bulk_restore_media,
                            bulk_permanently_delete_media, bulk_move_media, get_media_stats,
                            favorite_media, unfavorite_media, dislike_media, undislike_media, rate_media,
                            clear_media_rating, list_media_folders, create_media_folder,
                            update_media_folder, delete_media_folder, add_media_to_folder,
                            remove_media_from_folder, move_folder_contents, share_media_folder,
                            unshare_media_folder
src/tools/presets.js     — Preset discovery (list_presets — unified across catalogs)
src/tools/artifacts.js   — Artifact publishing (publish_html_artifact)
src/tools/docs.js        — AI Docs / Magic Pad (create_doc, list_docs, get_doc, update_doc, share_doc, delete_doc)
src/tools/projects.js   — Project scoping (list_projects — resolve a project name to the ObjectId you pass as project_id on any generation tool) + CAST roster (list/link/unlink/update_project_asset — tag DNAs/moodboards and write each DNA description) + session ORGANIZATION (move_session / bulk_move_sessions between projects; list_session_generations / move_generations_to_session / split_session between sessions; undo_session_organization). All of the organization tools are thin passthroughs to kolbo-api modules/sessionOrganization/service.js — never re-implement a move client-side.
src/tools/editor.js      — Video Editor bridge (create_video_editor_session, export_video_editor_session).
                           Both routes answer INLINE — a session/export id comes back, there is nothing to poll.
                           Export is snapshot-idempotent: re-send the returned job_id rather than rebuilding the timeline.
src/tools/agents.js      — Skills CRUD, registered under BOTH vocabularies from one definition:
                           list_skills/create_skill/update_skill/delete_skill (current) and
                           list_agents/create_agent/update_agent/delete_agent (original, never remove).
                           Reusable named personas; `instructions` is the system instruction, `description` when there is none.
                           The list carries no instructions; list_skills with skill_id reads one full text (GET /v1/skills/:id).
src/tools/stock_library.js — Multi-source stock media (search, sources, categories, asset, analyze-script, import) over Pexels/Pixabay/Sketchfab/Music
src/tools/music_library.js — SYNCI preview discovery plus idempotent paid clean MP3/WAV acquisition/import
src/tools/meetings.js     — Kolbo Notes, the meeting notetaker (17 tools over /v1/meetings). The product name is the PRODUCT constant there
scripts/smoke.js         — Load-time smoke test (no network)
scripts/check-parity.js  — SDK→MCP route parity audit
scripts/widget-gallery.js — `npm run gallery`: fake MCP host page that mounts EVERY widget in every state
                            (pre-render, generating→polling→done, batch, timed-out recovery, failed, cancelled,
                            grids, lists, catalog, transcript, upload, plans) from fixtures, with the real widget
                            CSP; logs each ui/* request a button makes. Review UI here before a release — no credits.
                            "Host: ChatGPT" (or #chatgpt) mounts the way ChatGPT's sandbox does — document.open →
                            window.openai globals → document.write, NO tool-input/tool-result over JSON-RPC (its
                            adapter drops notifications that land before it attaches) — so the bridge's
                            window.openai path is exercised on every card.
                            A scenario may carry `error: 'text'` for a failed call. Add new cards at the END of
                            build(): screenshots and links name a card by its number.
scripts/check-widget-fields.js, check-skill-tools.js, check-install.js — additional publish gates
                            (prepublishOnly chains all five: smoke → parity → widget-fields → skill-tools → install)
```

## Available Tools (416 registered)

Every generation tool below also accepts an optional `project_id` arg that routes the generation into a specific project (owner + edit/full shares). Call `list_projects` to discover IDs. Omit to fall back to the user's auto-created "API Generations" project. `project_id` is per-call, NOT sticky — pass it on every call once the user names a working project. Misplaced work is recoverable via `move_media` / `move_session`.

**Timeout convention (v1.50+):** every tool that polls internally (all `generate_*`/`edit_*`/`transcribe_audio`/`chat_send_message`) routes its poll through `pollOrTimedOut()` (`src/tools/_shared.js`). If the "Timeout" window below elapses before the job is terminal, the tool returns a non-throwing `{ state: 'processing', generation_id, _timed_out: true, _hint }` result instead of throwing `PollingTimeoutError`. The generation continues running server-side, and the caller must poll `get_generation_status(generation_id, wait: true)` to resolve it; never re-run the same tool from scratch on a timeout.

**NOTE:** All generation tool timeouts are now 150s (2.5 minutes) to ensure they return before MCP host timeouts (~180s). Jobs that need longer (video, music, transcription) will return with `_timed_out: true` and the LLM should call `get_generation_status` with `wait: true` to continue polling. This prevents host timeouts from cancelling server-side generations. On the hosted connector (`remote`) the wait is shorter: `waitWindowMs()` in `src/polling.js` gives 45s there, for chat, trends, video analysis and `get_generation_status wait:true` too. Never write a longer fixed wait in a tool.


**Generation** (`src/tools/generate.js`)
| Tool | Route | Timeout | Composition args |
|------|-------|---------|-----------------|
| `generate_image` | `POST /v1/generate/image` | 150s | `visual_dna_ids`, `moodboard_id`, `preset_id` (from `list_presets type="image"`), `reference_images`, `num_images`, `enable_web_search`, `resolution`, `cinematic`, `skip_color_palette`, `background` (`transparent` only when `supports_transparent_background=true`; PNG/WebP), `prompts[]` (batch fan-out, v1.57+) |
| `generate_image_edit` | `POST /v1/generate/image-edit` | 150s | `source_images`, `visual_dna_ids`, `moodboard_id`, `preset_id` (from `list_presets type="image_edit"`), `enable_web_search`, `resolution`, `cinematic`, `skip_color_palette`, `background` (`transparent` only when `supports_transparent_background=true`; PNG/WebP) |
| `generate_video` | `POST /v1/generate/video` | 150s | `visual_dna_ids`, `reference_images`, `resolution`, `sound_enabled`, `skip_color_palette`, `prompts[]` (batch fan-out, v1.57+) |
| `generate_video_from_image` | `POST /v1/generate/video/from-image` | 150s | `image_url`, `visual_dna_ids`, `aspect_ratio`, `resolution`, `sound_enabled`, `skip_color_palette` |
| `generate_video_from_video` | `POST /v1/generate/video-from-video` | 150s | `source_video` (URL or local), optional `prompt`, `visual_dna_ids`, `resolution`; VEED Subtitles: `preset` / `source_language` / `translation_language` / `srt_content` / `srt_file_url` / `vocabulary` / `customization` |
| `generate_elements` | `POST /v1/generate/elements` | 150s | `reference_images`, `reference_videos`, `reference_audio_urls`, legacy `audio_url`, `files`, `visual_dna_ids`, `motion`, `preset_id`, `resolution`, `keyframes` (v1.56+), `multi_shots` / `multi_shot_count` / `session_name` (v1.65+) |
| `generate_first_last_frame` | `POST /v1/generate/first-last-frame` | 150s | URLs OR local paths for `first_frame`/`last_frame`, `visual_dna_ids`, `resolution` |
| `generate_lipsync` | `POST /v1/generate/lipsync` | 150s | `source` (URL or local), `audio` (URL or local), `bounding_box_target`; Sync-3 only: `sync_mode`, `model_mode`, `emotion`, `temperature`, `occlusion_detection_enabled`, `active_speaker_detection` |
| `generate_creative_director` | `POST /v1/generate/creative-director` | 150s | `visual_dna_ids`, `moodboard_id`, `moodboard_ids`, `reference_images`, `scene_count`, `workflow_type`, `resolution`, `sound_enabled` (video mode) |
| `generate_music` | `POST /v1/generate/music` | 150s | `lyrics`, `style`, `instrumental`, `vocal_gender`, `title`, `negative_tags`, `duration_seconds`; Suno fine-controls: `style_weight`, `weirdness`, `audio_weight`, `persona_id`, `use_composition_plan`, `singing_dna_id`, `singing_voice_id`; Suno V6: `variety` (0-4) + `persona_voice_id` (custom mode), `reference_images` (≤5) / `reference_videos` (≤1) / `reference_audios` (simple mode). Completed text payload carries `tracks[].audio_id` |
| `add_vocals` / `add_instrumental` | `POST /v1/generate/music/add-vocals` / `add-instrumental` | 150s | source `generation_id`+`audio_id` OR `audio_url`+`rights_confirmed` OR `upload_id`; `title`, `style` (vocals) / `tags` (instrumental), `lyrics`, `prompt`, `negative_tags`, `vocal_gender`, weights, `variety`. Generation widget |
| `replace_music_section` | `POST /v1/generate/music/replace-section` | 150s | `generation_id`, `audio_id`, `start`, `end` (≥10 s, ≤50%), `prompt` or `lyrics`, `full_lyrics`, `tags`, `title`, weights, `variety`. Generation widget |
| `export_music_wav` / `make_music_video` | `POST /v1/music/:generation_id/wav` / `video` | 150s | `audio_id` (+ `author`, `domain_name` for video). Status `wav_url` / `video_url`. Generation widget |
| `generate_music_midi` | `POST /v1/music/:generation_id/midi` | 150s | `generation_id` = a finished Suno stem separation, optional `audio_id` (one stem). Status `midi_data` (notes). Text only, no widget |
| `get_timed_lyrics` | `GET /v1/music/:generation_id/timed-lyrics?audio_id=` | sync | word timings + waveform; 1 credit once per track, then cached |
| `create_music_persona` / `list_music_personas` | `POST` / `GET /v1/music/personas` | sync | create: `generation_id`, `audio_id`, `name`, `description`, `style`, `vocal_start`/`vocal_end`; free. Use the id as `persona_voice_id` |
| `generate_speech` | `POST /v1/generate/speech` | 150s | `voice` (id OR display name), `language` (Google = Accent); `eleven_model` (eleven_v4|eleven_v3|eleven_multilingual_v2 — ElevenLabs voices only incl. own clones; omit = voice default; same price; 400 ELEVEN_MODEL_UNSUPPORTED otherwise; `turbo` needs v4; result returns `eleven_model` → card "Model V4/V3/V2" chip); expressive/style controls (provider-specific, engine ignores non-applicable): Google/Gemini `style_instructions_preset_id` (warm/dramatic/whisper/excited/calm/cheerful/serious/storyteller/sad/intimate/british/commercial/custom/none) + optional `style_instructions`/`style_instructions_label`, `selected_style` (DeepDub / MiniMax / Cartesia), `emotion` (MiniMax/Cartesia), `speaking_speed`; ElevenLabs `stability`/`similarity_boost`/`style` (V3/V2 only)/`use_speaker_boost`/`seed`/`enforce_language`/`output_format` (mp3_44100_128|mp3_44100_192|wav_44100, ElevenLabs only)/`text_normalization`; any voice `audio_effect`/`audio_effect_strength` (Kolbo post-processing, no extra credits); DeepDub `variance`/`tempo`/`promptBoost`/`seed`/`accentControl`/`voiceTitle`; MiniMax `minimax_pitch`/`minimax_vol`/`minimax_intensity`/`minimax_timbre`. Status result also returns these fields for reuse. |
| `generate_sound` | `POST /v1/generate/sound` | 150s | `duration`, `prompt_influence`; provider-specific (engine ignores non-applicable): `cfg_strength` (Stable Audio); `sound_loop`/`sound_tempo`/`sound_key` (Kie); Seed-Audio `seed_voice`/`seed_speed`/`seed_volume`/`seed_pitch`/`seed_reference_audio_urls`/`seed_reference_image_url`; `audio_format` (Sonilo, Mirelo); Mirelo SFX 2.0 `negative_prompt`/`num_samples` (1-4, each billed)/`seed`/`audio_bitrate_kbps` |
| `generate_3d` | `POST /v1/generate/3d` | 150s | `reference_images`, `mode` (text/single/multi), `topology`, `enable_pbr` |
| `transcribe_audio` | `POST /v1/transcribe` | 150s | `source` (URL or local audio/video); `language`, `tag_audio_events`, `remove_punctuation`; SRT formatting: `words_per_line`, `lines_per_subtitle`, `stretch_captions`. SRT, word-by-word SRT and speaker labels are always on in kolbo-api: `generate_srt` and `diarize` are accepted and ignored |
| `separate_audio_stems` | `POST /v1/audio/separate` | 660s (request, not poll) | `audio_url` OR `generation_id` (exactly one), `project_id`. Route answers INLINE — no job id, nothing to poll. URL form is stateless and uncached (two calls = two charges); `generation_id` form persists layers onto the generation and is free on repeat. 15-min source cap |
| `clean_dialogue_leftovers` | `POST /v1/audio/clean-dialogue` | 660s | `audio_url` (the `me` layer) OR `generation_id`. Billed even when already clean — response carries `already_clean` |
| `separate_ambience` | `POST /v1/audio/ambience` | 660s | `audio_url` (the `sfx`/`music` layer) + optional `source_type`, OR `generation_id`. Billed even when nothing separable — response carries `skipped` |
| `get_generation_status` | `GET /v1/generate/:id/status` | 180s w/ `wait` | single id or `generation_ids[]` batch (returns `all_done`/`still_processing`); `wait=true` blocks via pollUntilDone; single-id no-wait shape unchanged (widget contract) |
| `get_creative_director_status` | see `src/tools/generate.js` | — | dedicated wait-capable status for CD batches (partial per-scene results) |
| `image_tools` | see `src/tools/generate.js` | — | image edit incl. `zoom_out` outpainting (v1.54+) |
| `video_tools` | see `src/tools/generate.js` | — | video edit operations |
| `cancel_generation` | see `src/tools/generate.js` | — | cancel an in-flight generation |
| `list_voices` | `GET /v1/voices` (`src/tools/voices.js`) | — | filters: `provider`, `language`, `gender` |

**Media Library** (`src/tools/media.js`)
| Tool | Route | Notes |
|------|-------|-------|
| `media_upload_widget` | `POST /v1/media/upload-ticket` → widget POSTs files to `/mcp/upload` | Renders an in-chat upload card (MCP App) for claude.ai users to upload local files — remote MCP can't read chat attachments. Ticket-auth (short-lived, upload-only); supports image/video/audio/document, multi-file. On text hosts it returns the minted ticket instead of a dead end, so the agent can upload directly. |
| `create_upload_ticket` | `POST /v1/media/upload-ticket` → caller POSTs to `/mcp/upload` | Same ticket, **no card and no user interaction**. For agents that have BOTH a local file and shell access (Claude Code, Codex, Cursor, CI) but reach Kolbo over a remote connector, where a local path is unreachable and base64 costs context proportional to file size. POST multipart field `file` + `Authorization: Bearer <token>`; CDN URL comes back at `media.url`. |
| `upload_media` | `POST /v1/media/upload` (multipart) | Upload a local file (path or URL re-host), or inline `source_base64` + `filename`, and get a stable Kolbo CDN URL |
| `list_media` | `GET /v1/media` | Filters: `project_id`, `folder_id`, `session_id` (use without `project_id`), `type`, `category` (ai / uploaded / edited / favorites / training-lab), `source_type`, `sort`, `page`, `page_size`, `search`, `trashed` (also accepted as `include_deleted`) |
| `list_media_folders` | `GET /v1/media/folders` | List the user's media folders (owned + shared) |
| `create_media_folder` | `POST /v1/media/folders` | Create a folder (name + optional description / color / icon) |
| `update_media_folder` | `PUT /v1/media/folders/:id` | Update name / description / color / icon (owner only) |
| `delete_media_folder` | `DELETE /v1/media/folders/:id` | Soft-delete folder (owner only) |
| `add_media_to_folder` | `POST /v1/media/folders/:id/items` | Add up to 500 media items (idempotent) |
| `remove_media_from_folder` | `DELETE /v1/media/folders/:id/items` | Remove media items (body: `media_ids`) |
| `share_media_folder` | `POST /v1/media/folders/:id/share` | Share by email (owner only) |
| `unshare_media_folder` | `DELETE /v1/media/folders/:id/share/:user_id` | Revoke access (owner only) |
| `favorite_media` | `POST /v1/media/:id/favorite` | Mark a media item as favorited (idempotent) |
| `unfavorite_media` | `DELETE /v1/media/:id/favorite` | Remove a media item from favorites (idempotent) |
| `dislike_media` | `POST /v1/media/:id/dislike` | Hide (generation `disliked_urls`) + record the caller's 👎 with `reason` chip / `reason_text` in GenerationFeedback — same as the app's Hide |
| `undislike_media` | `DELETE /v1/media/:id/dislike` | Un-hide + clear the caller's 👎 |
| `rate_media` / `clear_media_rating` | `POST/DELETE /v1/media/:id/rating` | 👍/👎 + reason without hiding. `list_media`/`get_media` return `is_disliked` + `feedback`; `list_media disliked:true` lists hidden items |
| `get_media` | `GET /v1/media/:id` | Fetch one item by id (incl. full metadata) |
| `delete_media` | `DELETE /v1/media/:id` | Soft-delete (30-day trash) |
| `restore_media` | `POST /v1/media/:id/restore` | Restore from trash |
| `permanently_delete_media` | `DELETE /v1/media/:id/permanent` | Hard-delete (S3 + DB) — NOT reversible |
| `move_media` | `PATCH /v1/media/:id/project` | Move item to a different project |
| `bulk_delete_media` | `POST /v1/media/bulk/delete` | Soft-delete ≤1000 |
| `bulk_restore_media` | `POST /v1/media/bulk/restore` | Restore ≤1000 |
| `bulk_permanently_delete_media` | `POST /v1/media/bulk/permanent` | Hard-delete ≤1000 |
| `bulk_move_media` | `POST /v1/media/bulk/move` | Move ≤500; items that cannot move are skipped and come back in `rejected` |
| `move_folder_contents` | `POST /v1/media/folders/:id/move-contents` | Move all items in a folder |
| `get_media_stats` | `GET /v1/media/stats` | Counts + total bytes (optionally per project) |

**Preset Discovery** (`src/tools/presets.js`)
| Tool | Route | Notes |
|------|-------|-------|
| `list_presets` | `GET /v1/presets` | Unified across image/image_edit/video/music/text_to_video; filter with `type`, then pass the selected exact id as `preset_id` |
| `list_cinematic_presets` | `GET /v1/cinematic-presets` | "Cinema mode" presets grouped by dimension; ids feed the optional `cinematic` object on `generate_image` / `generate_image_edit` |

**Chat** (`src/tools/chat.js`)
| Tool | Route | Timeout | Notes |
|------|-------|---------|-------|
| `chat_send_message` | `POST /v1/chat` → polls status | 150s | Pass `session_id` back on follow-ups. `system_prompt` only applied on new sessions. |
| `chat_list_conversations` | `GET /v1/chat/conversations` | — | Paginated |
| `chat_get_messages` | `GET /v1/chat/conversations/:sessionId/messages` | — | Paginated |

**Visual DNA** (`src/tools/visual_dna.js`)
| Tool | Route | Notes |
|------|-------|-------|
| `create_visual_dna` | `POST /v1/visual-dna` (multipart) | Accepts URLs OR absolute local paths; 25MB/file; max 4 images |
| `update_visual_dna` | `PUT /v1/visual-dna/:id` (JSON or multipart) | Edit name / description / stills / sheet / type in place. Never delete+recreate. |
| `list_visual_dnas` | `GET /v1/visual-dna` | — |
| `get_visual_dna` | `GET /v1/visual-dna/:id` | — |
| `delete_visual_dna` | `DELETE /v1/visual-dna/:id` | — |
| `transfer_visual_dna` / `list_visual_dna_transfers` / `respond_visual_dna_transfer` | `POST/GET /v1/visual-dna-transfers`, `POST .../:id/accept\|decline`, `DELETE .../:id` | Recipient accepts a COPY (new ids in `copies`); `keep_sender_copy:false` trashes the sender's originals. Backend: kolbo-api `services/visualDnaTransfer.service.js` |

**Moodboards** (`src/tools/moodboards.js`)
| Tool | Route |
|------|-------|
| `list_moodboards` | `GET /v1/moodboards` |
| `get_moodboard` | `GET /v1/moodboards/:id` |
| `create_moodboard` / `update_moodboard` / `delete_moodboard` | `POST /v1/moodboards`, `PUT/DELETE /v1/moodboards/:id` |

**Color DNA** (`src/tools/color_palettes.js`) — sticky, account-wide: the single ACTIVE palette strict-grades EVERY generation automatically (generate_image/_edit/video/video_from_image) until deactivated. Per-call opt-out: `skip_color_palette` on those generation tools.
| Tool | Route | Notes |
|------|-------|-------|
| `list_color_palettes` | `GET /v1/color-palettes` | Personal + org + Kolbo presets, paginated (`page`/`limit`); `active_palette` names the active one |
| `analyze_color_palette` | `POST /v1/color-palettes/analyze` | Free local pixel analysis of 1-5 image URLs → colors. Does NOT save. |
| `create_color_palette` | `POST /v1/color-palettes` | name + colors[] (1-10); `is_active` defaults true → auto-activates, unsets any other active palette |
| `update_color_palette` | `PUT /v1/color-palettes/:id` | Rename / replace colors, owner only |
| `delete_color_palette` | `DELETE /v1/color-palettes/:id` | Owner only |
| `activate_color_palette` | `POST /v1/color-palettes/:id/activate` | Makes this the sticky active palette |
| `deactivate_color_palette` | `POST /v1/color-palettes/deactivate` | Clears the active palette |

**Artifacts** (`src/tools/artifacts.js`)
| Tool | Route | Notes |
|------|-------|-------|
| `publish_html_artifact` | `POST /artifact/quick-share` | Publish HTML/SVG/Mermaid → public URL on `sites.kolbo.ai`. Server dedups identical content (returns same URL). Pass `share_token` from a prior publish to update that artifact in place (URL unchanged, old content moved into version history). |

**SYNCI Music Library** (`src/tools/music_library.js`) — preview discovery + paid clean final use
| Tool | Route | Notes |
|------|-------|-------|
| `synci_search` | `POST /v1/music-library/search` | Watermarked preview discovery. |
| `analyze_script_for_music` | `POST /v1/music-library/analyze-script` | Script → music search terms. |
| `synci_browse` | `GET /v1/music-library/catalog` | Watermarked preview browse. |
| `synci_facets` | `GET /v1/music-library/facets` | Genres/moods/instruments + ranges. |
| `synci_track_audio` | `GET /v1/music-library/track/:id/audio` | Preview-only URLs; never masters. |
| `synci_acquire_track` | `POST /v1/music-library/clean/:trackId` | Paid clean MP3/WAV; idempotent with `requestId`. |
| `synci_import_track` | `POST /v1/music-library/import` | Paid clean acquisition + CDN import. |
| `synci_track_related` | `GET /v1/music-library/track/:id/related` | Metadata only; stem/version purchases unsupported. |
| `synci_track_lyrics` | `GET /v1/music-library/track/:id/lyrics` | Lyrics metadata. |

**Stock Library** (`src/tools/stock_library.js`) — multi-source stock media (Pexels, Pixabay, Sketchfab 3D, Music)
| Tool | Route | Notes |
|------|-------|-------|
| `search_stock_media` | `GET /v1/stock/search` | Unified search; `source=all` interleaves providers. Free. Distinct from `generate_image`/`generate_video`. |
| `get_stock_sources` | `GET /v1/stock/sources` | Enabled sources + supported media types/filters. |
| `get_stock_categories` | `GET /v1/stock/categories` | Groups first; `group=<key>` opens one, `offset` pages. Pass `providerParam` as `category`. |
| `get_stock_asset` | `GET /v1/stock/asset/:source/:id` | One asset + download variants + author/license/attribution. |
| `analyze_script_for_stock` | `POST /v1/stock/analyze-script` | Script → `{ queries[], mediaType, keywords }` via cheap LLM call. |
| `get_stock_collections` | see `src/tools/stock_library.js` | Sound packs, categories and music collections. |
| `import_stock_asset` | `POST /v1/stock/import` | Copy asset → media library (CDN copy). Free. Music not importable here. |

**Blender Bridge** (`src/tools/blender.js`)
| Tool | Route |
|------|-------|
| `blender_list_sessions` | `GET /v1/blender/sessions` |
| `blender_get_scene` / `blender_search_docs` / `blender_capture_viewport` / `blender_apply_operations` / `blender_import_media` / `blender_render` / `blender_undo` / `blender_file_operation` / `blender_execute_python` | `POST /v1/blender/commands` with a strict `command_type` + bounded payload |
| `blender_get_command_status` | `GET /v1/blender/commands/:commandId` — never poll through `awaiting_approval` |

**Social Planner automations, contacts and inbox** (`src/tools/social.js`; shared zod `trigger` / `step` schemas mirror the SDK body)
| Tool | Route |
|------|-------|
| `list_social_automations` | `GET /v1/social/automations?account_id=` |
| `list_social_automation_templates` | `GET /v1/social/automations/templates` |
| `create_social_automation` / `update_social_automation` | `POST /v1/social/automations`, `PATCH /v1/social/automations/:id` — `trigger` + `steps`, or the legacy `dm_text` / `keywords` / `post_ids` / `reply_text`; create refuses locally when neither `steps` nor `dm_text` is given |
| `get_social_automation_hits` | `GET /v1/social/automations/:id/hits?limit&before` |
| `get_social_automation_logs` | `GET /v1/social/automations/:id/logs?days` (1-30) |
| `get_social_automation` | `GET /v1/social/automations/:id` |
| `draft_social_automation` | `POST /v1/social/automations/draft` (`account_id`, `prompt` 1-1000, optional `draft`); saves nothing, also needs the `social-automation-canvas` flag |
| `get_social_account_quota` | `GET /v1/social/account-quota` |
| `list_social_reviews` | `GET /v1/social/accounts/:id/reviews?after` (Facebook Pages) |
| `suggest_social_captions` | `POST /v1/social/caption-ideas` (`text`, `media_ids` up to 10, `platforms`, `language`); free, 30 an hour |
| `create_social_broadcast` | `POST /v1/social/broadcasts/preview` unless `confirm: true`, then `POST /v1/social/broadcasts` (`confirm` is never sent) |
| `get_social_broadcast` | `GET /v1/social/broadcasts/:id`, or `GET /v1/social/broadcasts?account_id` without an id |
| `cancel_social_broadcast` | `POST /v1/social/broadcasts/:id/cancel` |
| `list_social_contacts` | `GET /v1/social/contacts?account_id&tag&q&limit&before` |
| `tag_social_contact` | `PATCH /v1/social/contacts/:id` (`add_tags` / `remove_tags`; private write) |
| `list_social_conversations` | `GET /v1/social/accounts/:id/conversations?after`, or `GET /v1/social/inbox` when `account_id` is omitted (`after` only with `account_id`) |

**Kolbo Meetings (was Kolbo Notes), the meeting notetaker + booking pages** (`src/tools/meetings.js`; contract kolbo-api `docs/kolbo-notes-api.md`, spec kolbo-forge T-0029)
Registered by default; every route answers 404 while the feature is off for the account (the tools say so). The hosted connector can pass `meetingNotes: false` to hide them; stdio users set `KOLBO_MEETING_NOTES=0`. The product name ("Kolbo Meetings" since 2026-12-13, was "Kolbo Notes") lives ONLY in the `PRODUCT` constant, and the default bot name in `DEFAULT_BOT_NAME` ("Kolbo's Notetaker"); tool names stay neutral. Capture descriptions state the price (free monthly meeting minutes, then 3 credits a minute) and that notes are in the language the meeting was held in. `create_meeting_from_upload` takes exactly one of `upload_id` (large-upload path with purpose `transcription`: `upload_media` on stdio, `create_upload_ticket` + `finish_large_upload` with a shell) or `media_url` (a file already in Kolbo storage, e.g. from `media_upload_widget` on the claude.ai connector or `list_media`; the backend refuses other hosts). The same id or link twice returns the same meeting. Parity reads the routes from kolbo-api `src/modules/meetings/index.js` (EXTRA_ROUTE_SOURCES). `list_meetings` uses the generic list widget and carries the full rows in structuredContent.
| Tool | Route |
|------|-------|
| `list_meetings` | `GET /v1/meetings?page&limit&q&project_id&source` |
| `get_meeting` | `GET /v1/meetings/:id` (transcript dropped, `transcript_segments` count + `_hint` added) |
| `get_meeting_transcript` | `GET /v1/meetings/:id/transcript` (`format` text = one line per turn with names, json = raw) |
| `ask_meetings` | `POST /v1/meetings/ask` |
| `list_upcoming_meetings` / `toggle_calendar_meeting` | `GET /v1/meetings/upcoming`, `POST /v1/meetings/upcoming/:eventId/toggle` |
| `send_notetaker` / `stop_notetaker` | `POST /v1/meetings/bot`, `POST /v1/meetings/:id/stop` |
| `create_meeting_from_upload` / `retry_meeting` | `POST /v1/meetings/upload` (`source: "upload"`), `POST /v1/meetings/:id/retry` |
| `import_meetings` / `get_meeting_import` / `stop_meeting_import` | `POST /v1/meetings/import` (`source: "fathom" \| "fireflies" \| "timeless"`, `api_key`, `from?`, `project_id?`; Fathom also `scope?: "mine" \| "all"` and `recorded_by`, required for `mine`), `GET /v1/meetings/import`, `POST /v1/meetings/import/stop`. Behind the `notes-import` flag (404 otherwise), Fathom also behind `notes-import-fathom` (400 `INVALID_SOURCE` otherwise). Free. The key goes to the API once, is kept encrypted only while the job runs, and is never returned; the tool text tells the agent never to repeat or store it. Every result carries a `hint` with the next step (poll, run again for older meetings when `more`, or done) |
| `update_meeting` / `rename_meeting_speakers` / `delete_meeting` | `PATCH /v1/meetings/:id` (`project_id: null` unlinks), `PATCH /v1/meetings/:id/speakers`, `DELETE /v1/meetings/:id` |
| `get_notes_settings` / `update_notes_settings` | `GET` / `PUT /v1/meetings/settings` |
| `get_meeting_minutes` | `GET /v1/meetings/minutes` |
| `draft_from_meeting` | `POST /v1/meetings/:id/drafts` (`kind`: quote, creative_directions, fixes, follow_up_email) |
| `get_booking_page` / `check_booking_handle` | `GET /v1/meetings/booking`, `GET /v1/meetings/booking/handle/check?handle` |
| `update_booking_profile` / `update_booking_availability` / `update_booking_branding` | `PUT /v1/meetings/booking/profile`, `/availability`, `/branding` (branding: 403 FEATURE_REQUIRES_PLAN on free) |
| `list_booking_calendars` | `GET /v1/meetings/booking/calendars` |
| `list_booking_event_types` / `get_booking_event_type` / `create_booking_event_type` / `update_booking_event_type` / `delete_booking_event_type` | `GET`/`POST /v1/meetings/booking/event-types`, `GET`/`PATCH`/`DELETE /v1/meetings/booking/event-types/:id` |
| `get_booking_slots` | `GET /v1/meetings/booking/event-types/:id/slots?from&to&time_zone&duration` |
| `share_booking_link` | `POST /v1/meetings/booking/share-link` (`single_use: {name, email}` makes a one-time link) |
| `list_bookings` / `get_booking` | `GET /v1/meetings/booking/bookings?view&limit&cursor`, `GET /v1/meetings/booking/bookings/:id` |
| `cancel_booking` / `request_booking_reschedule` / `move_booking` | `POST /v1/meetings/booking/bookings/:id/cancel`, `/request-reschedule`, `/move` |

Booking pages (kolbo-api `docs/kolbo-meetings-booking-api.md`, specs kolbo-forge T-0116/T-0117) are open to everyone since 2026-12-20 (flags `meetings-booking` + `kolbo-notes`; off = 404), Google Calendar not connected = `409 CALENDAR_NOT_CONNECTED`. Guest routes (`/api/public/booking/*`) are public and need Turnstile, so there are no MCP tools for the guest side.

**Discovery & Account** (`src/tools/models.js`, `src/tools/projects.js`)
| Tool | Route |
|------|-------|
| `list_models` | `GET /v1/models` |
| `list_projects` | `GET /v1/projects` |
| `move_session` | `PATCH /v1/sessions/:sessionId/project` |
| `bulk_move_sessions` | `POST /v1/sessions/move` |
| `list_session_generations` | `GET /v1/sessions/:sessionId/generations` |
| `move_generations_to_session` | `POST /v1/sessions/:sessionId/generations/move` |
| `split_session` | `POST /v1/sessions/:sessionId/split` |
| `undo_session_organization` | `POST /v1/sessions/organize/undo/:operationId` |
| `create_doc` / `list_docs` / `get_doc` / `update_doc` / `share_doc` / `delete_doc` | `POST/GET /v1/docs`, `GET/PUT/DELETE /v1/docs/:id`, `PATCH /v1/docs/:id/share` |
| `generate_character_sheet` (in `src/tools/visual_dna.js`) | `POST /v1/visual-dna/character-sheet` |
| `get_session_usage` | `GET /credit-usage/by-caller-session?startDate=` (`src/tools/models.js`): Kolbo media made by this app on this computer since `start_date`, all chats, without model usage |
| `*_visual_dna_folder` (5 tools) | `GET/POST /v1/visual-dna/folders`, `PUT/DELETE /v1/visual-dna/folders/:folderId`, `PUT /v1/visual-dna/:id/folder` |
| `create_project` / `get_project` / `update_project` / `archive_project` / `unarchive_project` | `POST /v1/projects`, `GET/PUT /v1/projects/:id`, archive/unarchive |
| `publish_project` / `get_project_publication` / `unpublish_project` / `submit_project_to_catalog` / `remove_project_hero_video` | `POST/GET/DELETE /v1/projects/:id/publish`, `POST .../publish/listing`, `DELETE .../publish/hero-video` — public showcase link at `/project-link/:slug`; publish upserts allow_fork + showcase_about + hero video (must already be a video in THAT project). Owner-only; thin wraps over modules/publicProject |
| `get_project_page_insights` | `GET /v1/projects/:id/publish/insights?days=7|30|90` — the owner's page analytics (first-party, anonymous daily counters on the share link; bots and the owner excluded). Read-only; thin wrap over publicProject getPageInsights / services/projectPageStats.js |
| `get_project_story` / `update_project_story` / `draft_project_story` | `GET/PUT /v1/projects/:id/publish/story`, `POST .../publish/story/draft` — the public page as ordered blocks (heading, text, media, step, before_after) referencing THIS project's media by id; `step` renders the generation's real prompt/model; PUT takes `base_version` (409 STORY_VERSION_CONFLICT when stale) and returns block-indexed `errors`/`warnings`; draft is an AI pass over the project's media, never saved. Owner-only; thin wraps over modules/publicProject/story.js |
| `transfer_project` / `list_project_transfers` / `respond_project_transfer` | `POST /v1/projects/:id/transfer`, `GET /v1/project-transfers`, `POST /v1/project-transfers/:id/accept\|decline`, `DELETE /v1/project-transfers/:id` |
| `list_project_assets` / `link_project_asset` / `unlink_project_asset` / `update_project_asset` | `GET/POST /v1/projects/:id/assets`, `PUT .../note`, `DELETE .../:type/:id` — project cast roster + DNA descriptions |
| `list_sessions` | `GET /v1/sessions` |
| `rename_session` | `PATCH /v1/sessions/:sessionId` |
| `delete_session` | `DELETE /v1/sessions/:sessionId` |
| `restore_session` | `POST /v1/sessions/:sessionId/restore` |
| `add_project_context` / `list_project_context` / `delete_project_context` / `get_project_profile` / `regenerate_project_profile` | `POST/GET/DELETE /v1/projects/:id/context*`, `GET/POST /v1/projects/:id/profile*` |
| `create_moodboard` / `update_moodboard` / `delete_moodboard` | `POST /v1/moodboards`, `PUT/DELETE /v1/moodboards/:id` |
| `clone_voice` / `import_elevenlabs_voice` / `delete_voice` (in `src/tools/voices.js`) | `POST /v1/voices/clone`, `POST /v1/voices/import-elevenlabs`, `DELETE /v1/voices/:id` |
| `design_voice` (in `src/tools/voices.js`) | `POST /v1/voices/design` (picture and/or description; engine kolbo default, elevenlabs; 30 credits) |
| `set_visual_dna_voice` (in `src/tools/visual_dna.js`) | `POST /v1/visual-dna/:id/voice` (design from the character or assign; saved on the DNA, spoken as `dna_<id>`) |
| `trim_video` (in `src/tools/generate.js`) | `POST /v1/video/trim` + `GET /v1/video/trim/:jobId` |
| `check_credits` | `GET /v1/account/credits` |

**Generation flow**: POST → get `generation_id` → poll `/v1/generate/:id/status` → return `result` when `state === 'completed'`.
**Chat flow**: POST → get `message_id` → poll `/v1/generate/:message_id/status` (same endpoint, `type: 'chat'`) → return assistant content + reasoning/media URLs.
**Visual DNA create flow**: `form-data` multipart POST via `client.postMultipart()`. URLs fetched via global `fetch`; local paths read via `fs.readFileSync` (must be absolute).

## Adding a New Tool

Pick the pattern that matches — the four in the codebase cover most cases. Two updates to the snippets below: the codebase now uses **zod schemas** for params (e.g. `z.string().describe(...)` — see `src/tools/visual_dna.js`), not raw JSON-schema objects; and if the tool gets a widget (`TOOL_WIDGETS`), you MUST follow the submit → `if (ui()) return uiGenerating(...)` pattern from the Apps section on EVERY result path — a plain-text return leaves a dead empty widget shell.

### Pattern A — Async generation (POST then poll)
Used by: image, video, music, speech, sound, creative-director, chat.

```js
server.tool('do_thing', 'Description', { /* params */ }, async (params) => {
  const gen = await client.post('/v1/do-thing', params);
  const result = await pollUntilDone(client, gen.generation_id, {
    interval: (gen.poll_interval_hint || 5) * 1000,
    timeout: 300000
  });
  return { content: [{ type: 'text', text: JSON.stringify(result.result, null, 2) }] };
});
```

### Pattern B — Synchronous list/CRUD
Used by: list_models, list_voices, check_credits, list_moodboards, get_moodboard, list_visual_dnas, get_visual_dna.

```js
server.tool('list_things', 'Description', { /* optional filters */ }, async (params) => {
  const qs = new URLSearchParams(params).toString();
  const result = await client.get(`/v1/things${qs ? '?' + qs : ''}`);
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
});
```
Summarize results before returning (drop heavy fields like base64, long descriptions) to save MCP context window.

### Pattern C — DELETE
Used by: delete_visual_dna.

```js
server.tool('delete_thing', 'Description', { id: { type: 'string', description: 'ID' } }, async ({ id }) => {
  const result = await client.delete(`/v1/things/${encodeURIComponent(id)}`);
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
});
```

### Pattern D — Multipart file upload
Used by: create_visual_dna. Requires `client.postMultipart(path, formData)` + `form-data` package.

Key rules:
- Accept **both URLs and absolute local paths** in the same arg array — users come from different contexts.
- URL fetch: global `fetch()` → `arrayBuffer()` → `Buffer.from()`. Check `content-length` before downloading.
- Local path: `fs.readFileSync` with absolute-path check (reject `~` and relative).
- Cap per-file size (currently 25MB) to prevent runaway memory.
- Use `form-data` package, not global FormData — Node fetch + global FormData has unreliable streaming behavior.

See `src/tools/visual_dna.js` for the canonical implementation.

### After adding any tool
1. Register the new tool group in `src/index.js` (if it's a new file).
2. Update the "Available Tools" tables in `README.md` and this `CLAUDE.md`.
3. Run `npm run smoke` (the publish gate — prepublishOnly chains smoke + check-parity + check-widget-fields + check-skill-tools + check-install).
4. End-to-end test via Claude Desktop with a real API key before publishing.
5. Release via the Release Pipeline section above (tag push → GitHub Action) — NEVER `npm publish` locally; it bypasses the Action and provenance.

## Testing

CI runs `node --test test/*.test.js`: keep test files directly in `test/`, subfolders hold helpers only and are not run. `test/support/real-server.js` calls a tool through the real server against a fake API; `test/helpers/mount-card.js` runs a card in a small DOM. Tests must never use a saved login: pass a fake key and a 127.0.0.1 address.

The published schemas of `update_flow_session` and `create_flow_session` are a short form generated from the strict ones in `flow-schema.js`. Add fields to `flow-contract.json` only; the published list and the handler's check follow.

```bash
# Test client
KOLBO_API_KEY="kolbo_live_..." node -e "
const c = new (require('./src/client'))();
c.get('/v1/account/credits').then(r => console.log(r));
"

# Test server boots (Ctrl+C to stop)
KOLBO_API_KEY="kolbo_live_..." node src/index.js
```

## USD API keys (Kolbo API developer platform)

A USD key pays from a USD wallet and kolbo-api refuses it on `/api/v1` (key boundary, by design). `src/usd.js` routes it instead: the first `/api/v1` refusal triggers one `GET /developer-console/account`; once confirmed, every call for that key goes straight to `/api/developer-console`. Credit keys never pay a detection request.

| MCP tool | Developer-console route |
| --- | --- |
| `check_credits` | `GET /account` (USD balance) |
| `list_models` | `GET /catalog`, quote-supported models only, USD starting rates |
| `generate_image`, `generate_image_edit` | `POST /quotes` `text_to_image`, one reference via `POST /inputs/image` |
| `generate_video` | text-to-video quote |
| `generate_video_from_image` | `image_to_video`, `pruna_frames` or `draft_references`, picked from the model's `quoteCapabilities` |
| `generate_elements` | `pruna_references`, `kling_media` or `draft_references` with uploaded image/video/audio references |
| `get_generation_status` | `GET /jobs/:id` |

Two-step spend: the first call returns a USD quote and charges nothing; the same tool with identical arguments within the quote lifetime submits `POST /jobs` (idempotency key held per quote) and polls for at most 45 s. An identical call returns the job already started, marked `_same_job`, until its end was handed over or five minutes after it was shown running; a submit whose answer got lost is repeated with the same key even after the quote expired. Every other tool returns "<tool> is not available on USD API plans yet". Remote connector (`opts.remote`) is never routed. Check: `test/usd-routing.test.js` (in `prepublishOnly`).

## Environment Variables

| Variable | Required | Default |
|----------|----------|---------|
| `KOLBO_API_KEY` | Yes | — |
| `KOLBO_API_URL` | No | `https://api.kolbo.ai/api` |
| `KOLBO_GENERATION_NOTICE` | No | off; `1` = send `{"generation_id":"..."}` as a progress message right after submit (set by Kobi's plugin; Claude Code drops the connection on it) |
| `KOLBO_HOST` | No | `kobi` = running inside the Kobi app (set by its plugin): sends the short `KOBI_INSTRUCTIONS` block instead of the full one in `src/index.js`. A rule changed in one block must be changed in the other |

## Security

- API key via env var only — never hardcoded; sent as `X-API-Key` header (not URL/query)
- `.npmrc` with publish tokens must NEVER be committed

## Agentic Video Editor

| Tool | Purpose |
| --- | --- |
| `get_video_editor_schema` | Complete writable settings and operation contract |
| `list_video_editor_sessions` | Paginated project timelines |
| `get_video_editor_session` | Full saved timeline and revision |
| `update_video_editor_session` | Atomic rename, settings, tracks, clips, trims, speed, captions and effects |

`create_video_editor_session` also accepts optional advanced `session_data` instead of clips/audio/texts. Read the schema and saved revision before editing. Changes affect saved state; reload an already-open editor before manual editing. Existing create/export names and arguments remain supported.

### URL downloads

`download_media_from_url` starts a server download for a public media page URL. Use `get_download_status` with the returned `job_id` (not `get_generation_status`) and wait for `completed` before using `resultUrl`. `cancel_download` cancels an active job. This produces a cloud file and saves it to the account library when library sync succeeds; it does not write to the caller's computer. Video returns a verified MP4, audio returns MP3; maximum 500 MB. Existing `upload_media` still handles local/direct-file uploads. SDK routes reuse the authenticated utility pipeline at `POST /v1/downloads`, `GET /v1/downloads/:jobId`, and `DELETE /v1/downloads/:jobId`.

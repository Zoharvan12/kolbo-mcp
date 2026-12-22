# Troubleshooting

Load this file when the user hits an auth error, MCP tools aren't responding, they're being rate-limited, results keep failing or drifting, or captions must be burned in without FFmpeg.

**Kobi inside the Kolbo app:** ask the user to sign in under Settings, Kolbo account. The Kolbo tools then come back in the same chat. The login commands in the next two sections are for outside agents.

## "API key is invalid or expired"

This usually means the CLI is sending a key to the wrong API endpoint.

**Common cause — whitelabel overlap:** if the user previously used regular `kolbo` and then switched to a whitelabel/partner CLI (e.g. `sapir`), the old API key may still be cached against the main Kolbo API. Running `kolbo` instead of the branded command (`sapir`) overwrites the MCP config with the wrong endpoint.

**Fix:** tell the user to re-authenticate with their branded CLI command:
```
sapir auth login
```
(Replace `sapir` with their actual CLI command.)

Then **restart the editor/session** so the MCP picks up the new key and endpoint.

**Important:** whitelabel users must always use their branded CLI command (e.g. `sapir`), not `kolbo`, to keep the MCP pointed at the correct API.

## MCP tools not responding or not found

If Kolbo tools timeout or aren't listed, the MCP server may not be wired. Tell the user to run:
```
<their-cli-command> auth login
```
This re-wires the MCP configuration automatically. Then restart the session.

## Generation status, waiting, black cards

Status semantics, `wait=true` batching, black-card-is-normal and the credit guard live in SKILL.md "⚠️ Generation lifecycle — source of truth, waiting, failures". The four surfaces that show one job, in full (never invent a fifth):

| Surface | What it is | Trust it for |
|---|---|---|
| **Library** (right panel — "This session" / "All media") | User-facing gallery of **completed** media | "Is the user's output there?" Point humans here — never to chat history. Finished clips/images land automatically — do **not** call `list_media` / `get_media` / `list_session_generations` to "check if it worked" after a generate you already submitted (burns credits/context, can pollute the session). A K/logo spinner tile **is** the in-progress placeholder for the same job, not a missing one. |
| **Chat generation card** | Progress chrome while a job is in flight | Status badge only (`Generating` / done). A **black / empty preview while Generating is NORMAL** — the iframe has nothing to paint yet. It is **not** failure, not "lost", not a reason to re-fire. |
| **`get_generation_status`** (MCP) | Agent API for job state | Whether the server job is `completed` / `failed` / still running, and the final `urls`. This is your SoT for in-flight work — **not** the card pixels. |
| **`.kolbo/production.md`** | Your private log across turns | User-approved ids + URLs only. Compaction-safe memory — not the user gallery or a candidate scratchpad. |

## Practical iteration and prompt diagnosis

- Start from the final deliverable. For a video, intermediate stills need only serve their intended role. Elements references can establish identity, wardrobe, props, environment or style without fixing every camera angle. Frames are literal compositions to animate. Do not make the user perfect every intermediate still when the final video is what matters.
- Keep the original prompt, original references, model and settings when available. Repeatedly editing an imperfect derivative can compound drift. When a major viewpoint or composition edit keeps failing, compare a different edit wording with a fresh generation from the original reference. Preserve an explicit request to edit rather than silently switching routes.
- An image prompt describes one still moment. Remove video timelines from an image request and write the desired still. A video prompt describes visible motion, camera trajectory, timing and sound. For an unbroken take, write timed actions within one shot; do not turn intermediate poses into cuts or dissolves.
- Use economical trials only within the authorized scope and budget. A couple of samples can distinguish random variation from a repeated failure; a few genuinely different prompt approaches can test different mechanisms. These are options, not required extra spending. When comparing models, keep the prompt, references/order, duration and ratio comparable. Ratio affects composition and behavior; preserve the intended output format.
- Judge the actual result, not whether an LLM praised the prompt. Separate reference binding/delivery failures from a poor source, an unsuitable method, model behavior and mixed conversation context. When an unchanged method fails repeatedly, change the tested hypothesis rather than keep spending on it. Do not promise that a prompt rewrite guarantees success.
- Use exact numbered upload tokens in attachment order. A title, filename or invented subject name never becomes a registered DNA. Retain a supplied/selected DNA name verbatim, including Hebrew; never invent a DNA to fill a template's CAST block.
- Keep unrelated goals in separate sessions. When context becomes mixed, preserve a compact checkpoint with the accepted brief, source references, working prompts/settings and observed failures. Offer a supported fork/new session; do not claim to have moved or forked a session without a successful tool result.

## `MODEL_NOT_FOUND` (400)

An explicit `model` the API cannot match is rejected with `400 MODEL_NOT_FOUND` plus "did you mean" suggestions — it no longer falls back to Smart Select. Nothing ran and nothing was billed. Pick the right identifier from the suggestions or `list_models` (with the tool's `type`) and retry. Only an omitted `model` or an auto alias (`auto`, `smart-select`) auto-selects.

## "Rate limited" (429 errors)

Wait 60s for the window to reset, retry only the failed calls. Several different images: one `generate_image` call with `prompts` (up to 8; each prompt counts toward the limit), never a call per image. Full rate-limit details + retry sequence: see SKILL.md "Rate Limiting & Batch Generation".

## Captions without FFmpeg

To burn captions into a finished video without FFmpeg on the computer: `generate_video_from_video` with `model: "veed/subtitles"` and a `preset` (for example `simple`). It writes the words down itself; when the text must be exact, pass it as `srt_content`. Billed by video length, at least one minute.

## Every generation comes back with an unexpected colour cast

An active **Color DNA** palette is the usual cause. It is sticky and account-wide:
once activated it strict-grades every image and video generation, with no
per-call argument and nothing in the prompt to hint at it — so the user
experiences it as "all my images suddenly look brown" long after they set it.

Call `list_color_palettes` and look for `is_active: true`. Then either
`deactivate_color_palette` (clears it for everything) or pass
`skip_color_palette: true` on the single generation. Don't try to counteract the
grade by writing colours into the prompt — the palette is applied after, and the
prompt loses.

## Failure envelope from `get_generation_status`

When a generation fails, `get_generation_status` returns a structured `failure` field alongside `error`:

```json
{
  "state": "failed",
  "error": "The input or output was flagged as sensitive…",
  "failure": {
    "message": "The input or output was flagged as sensitive…",
    "category": "content_policy",
    "code": "CONTENT_FLAGGED_SENSITIVE",
    "retryable": false,
    "severity": "error",
    "provider": "kie-nano-banana"
  }
}
```

Branch on `failure.category` / `failure.retryable`:

- `category === "content_policy"` (or `code === "CONTENT_FLAGGED_SENSITIVE"`) → **do not retry the same prompt**. Tell the user the model refused and suggest a less explicit phrasing or a Visual DNA fallback. Keep the failure out of `.kolbo/production.md`.
- `category === "auth"` or `code === "[KOLBO_AUTH_EXPIRED]"` → surface the reconnect flow, don't auto-retry.
- `retryable === true` (transient: network, rate limit, provider 5xx) → retry once with the same payload after a short pause. If it fails again, surface to user.
- `retryable === false` and unknown category → surface the raw `message` to the user, don't retry.

## Kolbo API (USD) keys

A Kolbo API developer-platform key pays from a USD balance. From @kolbo/mcp 1.142.0 the MCP detects it and routes these tools to the developer console: `check_credits` (USD balance), `list_models` (models with USD rates), `generate_image`, `generate_image_edit`, `generate_video`, `generate_video_from_image`, `generate_elements` and `get_generation_status`.

- Spend is two steps. The first generate call returns `state: "quoted"` with `price_usd` and charges nothing. Show the price to the user; on their yes, repeat the SAME call with identical arguments within the quote lifetime (about 10 minutes) to run the job.
- Always pass an explicit `model` from `list_models`. For image models that list qualities, the MCP sends the first one (for example `low` on `gpt-image-2`).
- Image models accept one reference image only. One image per call.
- Any other tool returns "<tool> is not available on USD API plans yet". Do not retry it; tell the user which tools work on their plan.
- Results are text with a result URL (kept 30 days), no widget card.

## Kobi Code Documentation

Full public documentation for Kobi Code (the CLI you are running inside) lives at **[docs.kolbo.ai/docs/kolbo-code](https://docs.kolbo.ai/docs/kolbo-code)**. If the user asks about installation, authentication, voice input, supported languages, commands, or how to uninstall, point them to the matching page below rather than guessing:

| Topic | Path |
|-------|------|
| Overview & quick links | `/docs/kolbo-code` |
| Installation (npm / bun / brew / scoop / choco) | `/docs/kolbo-code/installation` |
| Sign in with Kolbo (device-code OAuth) | `/docs/kolbo-code/authentication` |
| Push-to-talk voice input (hold `space`) | `/docs/kolbo-code/voice-input` |
| 12 supported UI languages + RTL | `/docs/kolbo-code/languages` |
| Full CLI command reference | `/docs/kolbo-code/commands` |
| Uninstall + cleanup | `/docs/kolbo-code/uninstall` |

The MDX sources are in the `kolbo-docs` repo under `content/docs/kolbo-code/`. When the user's question has a concrete answer in one of those pages, cite the path and summarize — do not invent new instructions.

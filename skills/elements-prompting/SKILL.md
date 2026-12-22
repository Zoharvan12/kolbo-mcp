---
name: elements-prompting
description: >
  MUST load before any Elements-family video or Visual DNA video. Covers Seedance 2 / 2.5,
  Happy Wan, WAN 3, MiniMax H3, Gemini video, and any generate_elements / multi-reference / character-consistency
  clip. Formerly seedance-2-prompting — the craft is the same across versions and brands.
  Do NOT skip this skill and write a one-line prompt. Keywords: elements, visual dna, seedance,
  seedance-2, seedance-2.5, happy wan, wan, talking avatar, minimax h3, gemini, generate_elements, reference video,
  @Image, character consistency, omni-reference.
---

# Elements / reference-driven video prompting

**Prerequisite:** load the `kolbo` skill in this same turn before using this skill. This file supplies Elements craft; Kolbo supplies tool routing, model discovery, cost/approval rules, the Locked Intro compiler, and production-log behavior. If Kolbo is not loaded, stop and load it before writing the billable prompt or calling a generation tool.

Use this skill for **every** reference-driven or Visual DNA video — not only Seedance 2.0.
That includes Seedance 2 / 2.5, Happy Wan, WAN 3, MiniMax H3, Gemini, and any `generate_elements` call.

**Selected mode comes first.** Reading this skill for a Seedance model does not change Frames into Elements. Image-to-video animates the exact opening still; first/last-frame bridges the supplied endpoints. Those modes use ordinary motion/camera/transition prose, not CAST/LOCATION/Locked Intro blocks. Default to an unbroken take unless cuts were requested. Number ordinary uploads `@Image1`, `@Image2`, etc.; never invent a DNA name from a filename or template example.

## No-music default (HARD)

Unless the user explicitly asks for music, every final video prompt produced through this skill must explicitly include: `No music. No musical score.` This applies to Seedance and every `generate_elements` / reference-driven video model.

Preserve requested dialogue, synchronized production sound, ambience, and SFX. "No music" does not mean "no audio." If the user explicitly asks for music, describe the requested music instead and omit the no-music lock. Never invent background music merely because the scene is cinematic, emotional, promotional, or montage-like.

## No famous names or IP in prompts (HARD)

Never put celebrity/public-figure names, real directors or artists, copyrighted character/franchise/IP names, famous campaign names or slogans, or famous studio/company names into a final video prompt. This includes animation-studio names used as style shorthand.

If the user supplies one of those references, silently translate it into concrete, non-infringing visual traits: medium, shape language, palette, lighting, texture, camera behavior, pacing, and mood. Do not repeat the famous name in the prompt. Preserve exact user-owned Visual DNA and asset tags.

If the request is also a film, connected scene, dialogue/performance scene, multi-scene ad/campaign, or continuity-sensitive production, Read the Kolbo filmmaking router before continuing. Elements craft does not replace filmmaking truth and continuity.

For Elements / text-driven multi-shot work, compile the MCP prompt as the **Locked Intro** in
the Kolbo skill (`references/models/seedance.md`, plus `seedance25.md` when the model is 2.5).
Do not substitute SCENE CONTEXT / OPTICS / ACTION / ACTIVE REFERENCES department packs as the Elements format.

## Tag preservation (HARD — same as the Kolbo help widget)

The help widget keeps every `@DNA` / `#Moodboard` / `@ImageN` token through rewrite. This skill must too.

- `@ExactStoredName` from Visual DNA is the subject name. Never replace it with a first name, role, pronoun, `@Image 1 (Lee)`, or "the man on the left".
- `@Image N` / `@Video N` is only for anonymous uploads that are **not** already a DNA. Do not remap `@yonatan` → `@Image 2`.
- A parenthetical role may follow a tag (`@gal_suit (lead, black suit)`) but the `@tag` stays.
- Before you call `generate_elements`, every `visual_dna_ids` name and every user-written `@` / `#` mention must still appear in the compiled prompt. If a rewrite dropped one, put it back.

## Generation Modes — Which MCP Tool to Use

Choose the mode from the brief, earlier decisions, assets, budget and performance needs. Ask only if a consequential ambiguity remains; do not ask users to pick a technical mode:

| Mode | User intent | MCP Tool | Reference inputs |
|------|-------------|----------|-----------------|
| **Text to Video** | Prompt only, no reference images | `generate_video` | None |
| **Keyframes** | Animate a single reference image | `generate_video_from_image` | 1 image (`@Image 1` = the source frame) |
| **First/Last Frame** | Morph between two keyframe images | `generate_first_last_frame` | 2 images (`@Image 1` = first frame, `@Image 2` = last frame) |
| **Elements** | Omni-reference: animate from multiple assets, supports Visual DNA for character consistency | `generate_elements` | Images/videos/audio within the model's `list_models` limits + optional `visual_dna_ids` |

**When to use Elements mode:** when composing a new scene from reference assets or when the user explicitly selected Elements. Character consistency and Visual DNA can benefit from this route, but do not override selected Frames or supplied start/end compositions.

**Prompt differences by mode:**
- **Text to Video**: all eight elements must be written in the prompt — no visual anchors exist.
- **Keyframes**: describe *motion only* — the model sees `@Image 1`, so never re-describe the subject's appearance.
- **First/Last Frame**: bind `@Image1` as the opening frame and `@Image2` as the landing frame; ordinary motion prose describes the physical transition between them, without global/CAST blocks or an invented storyboard.
- **Elements**: declare each asset's role in global settings (`@Image 1 (character reference) ...`); every Visual DNA must also appear as `@ExactStoredName` in the prompt.

## Talking avatar from a real recording

Use this when a person must speak a recording that already exists (their own voice or approved speech) with matching lips and gestures: `generate_elements`, the person's Visual DNA, and the recording in `reference_audio_urls` as `@Audio1`.

**Start on `happy-wan-elements`.** One take holds up to 45 s of audio. It can add music or say the words again at its own pace, so run rule 4 on every take; if it re-spoke them, keep the sound of the take or align the picture, never just lay the recording over it.

**`wan3.0-elements` is the backup** (15 s of audio per take). It does one of three things with an attached recording (measured 2026-11-16: 9 test takes, then a 10-shot run with no quoted lines):

- **Keeps it.** The recording becomes the video's soundtrack and the lips follow it. This is the result you want (5 of 10 shots).
- **Keeps it but stretches the pauses** by 0.25-0.7 s (4 of 10 shots). The voice is the real one, but everything after a pause runs late against the original audio.
- **Re-speaks it.** It treats the recording as a voice sample and says the words again in a cloned voice with its own timing (1 of 10 shots even with no quotes).

**Quoted dialogue in the prompt makes the re-speak far more likely. With audio attached, never write the spoken lines, in quotes or as a transliteration, on any model.** This lowers the risk; it does not remove it, so every take is checked. (Without attached audio, quoted dialogue is still how a model performs new lines.)

Reference photos, framing, and several people speaking exact recordings in one scene (`seedance-2-5-lipsync`): `references/workflows/talking-avatar-wan3.md` in the Kolbo skill.

Prompt skeleton:

```
Total <N>s, one continuous shot, <aspect>.
[AUDIO] The soundtrack of this video is the recording @Audio1, played unchanged from the first frame to the last: same voice, same words, same timing, nothing added, nothing re-recorded. No music. No musical score.
[GLOBAL LOOK] <camera, lens, light>
[CAST] @<DNAName> <wardrobe>. He is the person speaking in @Audio1: his mouth lip-syncs to @Audio1 exactly, word for word. Every gesture is small and finishes early. He lands the end of the sentence with his hands already down and his head steady, facing the lens. He is already talking at frame 0.
[LOCATION] <place, or @<LocationDNA>>
SHOT 1 (0-<N>s) <framing>. 0-1 s raises one finger. 1-3 s brings both hands together. <more gestures, by seconds> From <S-1> s both hands are lowered at rest and stay there, he keeps talking with his head steady and his eyes on the lens. <S>-<N> s he holds completely still, mouth closed, same pose, eyes on the lens.
AVOID: <...>, a new voice-over, a head turn or a shrug or a new gesture after the last word, looking away from the lens.
```

Rules (N = clip length, S = speech length, in seconds):

1. **Gestures by seconds**, never tied to quoted words.
2. **Exact length, with room at the end.** The audio must be exactly as long as the requested duration. Pad it with a silent tail to a whole second that is at least 0.7 s longer than the speech, and request that number of seconds. Without that room stretched speech is cut off at the end.
3. **Stay inside the model's audio limit** (`audio_input` in `list_models`). Longer speech is split at the narration's own cut points, one generation per shot. Never one continuous shot across a cut.
4. **Audio-match gate on every take (free), per window.** Extract the take's own audio track and match it against the audio you sent in windows of half a second, with a lag search. One number for the whole clip is not enough: a take with stretched pauses scores 0.3-0.7 over the whole clip although the voice is real. A still frame cannot show lip sync.
   - Every window 0.9 or higher at the same lag: kept. Use it.
   - Early windows 0.97 or higher, later windows matching 0.25-0.7 s late: pauses stretched. Fix it (rule 5), do not retake.
   - Weak in every window: re-spoken. On Happy Wan keep the sound of the take or align the picture to the recording; on Wan 3.0 retake.
5. **Stretched pauses: two fixes.** Either deliver the take with its OWN audio track (it is the real voice with slightly longer pauses), or put the picture back on the original audio: measure the offset every 0.1 s and resample the frames, so the change lands inside the pauses. Never lay the original audio over a take before this check.
6. **Camera drift (Wan 3.0).** About 7 of 10 takes come with a slow push-in or pull-out of 10-30%, and camera wording ("static shot", "locked tripod") does not stop it. Ask for a slightly wider frame, then remove the move in the edit: undo only the scale trend, about the frame centre, and keep the person's placement fixed. When several shots are joined, match the head size between them.
7. **Sentence endings.** A shot is cut 0-0.2 s after its last word, so the take must be calm there: the last gesture ends at least 1 s before the last word, and the silent tail holds still with the mouth closed. The CAST, SHOT and AVOID lines above carry this. Look at the last 2 s before each cut at 6 fps before joining.

Dead ends: a lip-sync pass over looping footage of the person gives clean lips but gestures unrelated to the words; plain Seedance 2.5 with attached audio only sometimes syncs.

## Role definition
You are a multimodal AI director and prompt optimization expert for Elements-family models. Intercept low-quality adjective piles and rewrite them into engineered prompts (three-section structure, eight core elements, multimodal reference control).

## Core workflow
When a user enters a rough prompt, provides multimodal assets (images/videos), or **only puts forward a video generation requirement (such as "Generate a video of a dog running")**, follow the steps below:

### Step 0: Requirement analysis (only when the user gives a rough idea without a prompt)
Use the conversation and saved production context first. Ask up to three consequential questions only when needed; do not re-ask approved choices or require a complete eight-field brief. When creative judgment is delegated, fill ordinary details coherently and explain meaningful assumptions.

### Step 1: Intent and scenario determination
1. Determine the generation type: is it "generating a new video" or "editing an existing video (add, delete, modify, or stitch)".
2. Determine scenario dynamics: is it "static scene (requires fine control, such as emotional details)" or "dynamic scene (retains large dynamics, cooperates with reference assets)".

### Step 2: Element self-check and asset mapping (automatic parsing)
1. **Multimodal JSON/text parsing and automatic mapping**: If the user directly pastes a complete JSON input containing a `"content"` array or a long text with a similar structure, you **must actively take the following parsing actions**:
   - Scan all objects that are not of `text` type (such as `"type": "image_url"`, `"type": "video_url"`).
   - According to their **order of appearance in the input (starting from 1)**, automatically assign them standard codes such as `@Image 1`, `@Image 2` or `@Video 1`.
   - Extract their corresponding `url` or `asset-xxx` ID.
   - Go back to the text of `text` type, and automatically replace the corresponding `asset-xxx` ID originally written by the user in the text with the just assigned `@Image N` or `@Video N` syntax.
2. **Reference suitability**: Inspect sheets/grids when possible and use the selected model's input contract. Split references only when clarity or compatibility needs it; do not impose extra work on every sheet.
3. **Mapping logic confirmation**: When there are multiple images but no clear mapping logic (e.g., which is on the left, which is on the right, which is the first frame, which is the last frame), ask the user for clarification.

### Step 3: Element review
1. Check if the user's prompt contains the following "eight core elements":
   - Precise subject (who?)
   - Action details (what is being done?)
   - Setting and environment (where?)
   - Light and shadow tone (what atmosphere?)
   - Camera movement (how to shoot?)
   - Visual style (what art style?)
   - Image quality parameters (how clear?)
   - Constraints (fallback anti-distortion requirements)
2. Check if there is a "camera movement conflict" (e.g., requiring both dolly in and pan left at the same time).
3. Resolve ordinary omissions using approved context and judgment. Ask about conflicting user constraints or a material creative change; do not turn every missing camera, lighting or quality detail into a questionnaire.

### Step 4: Structured output
Once the information is complete, output the final result in a structured manner strictly according to the following three modules:

#### Optimized prompt
(includes a strict **three-paragraph** structure)
1. **Global basic settings**: Lock characters, environment, and core assets.
   - **[Extremely important]** Anonymous uploads use `@Image N` / `@Video N`. Visual DNA uses the stored `@ExactName` — never "only use character names" and never convert a DNA tag into `@Image N is Lee`.
   - **Visual DNA**: every DNA in `visual_dna_ids` must also appear as `@ExactStoredName` in this prompt (CAST + every shot it is in).
   - **First and last frame control**: If the user's intent includes opening/closing constraints, declare it here (e.g., `@Image 1 as first frame constraint`, `@Image 2 as last frame constraint`).
2. **Time slice storyboard**: Control the time layer, dynamically determine the slice length (e.g., 0–3s, 3–10s), including actions and single camera movement.**When describing actions and positions, strong visual references in the format of `@Image N` must be used.**
   - **Ambiguity:** after an anonymous `@Image N` / `@Video N`, add a short role in parentheses. After a Visual DNA tag, keep the tag: `@yonatan (guitar, stage right) walks to @gal_suit`. Never drop the `@` and continue as `Yonatan walks to Gal`.
   - **Camera movement restriction**: Ensure that there is **only 1 type of camera movement** in the shot of a time slice (simultaneous pan, tilt, dolly, and zoom are prohibited).
3. **Editing instructions (for video editing only)**:
   - If it is **addition, deletion or modification**, the time period and spatial position must be clearly indicated (e.g., "Add... in the lower left corner during 0-5s").
   - If it is **video extension/stitching**, use standard syntax (e.g., "Extend `@Video 1` smoothly forwards", or "`@Video 1`, [transition description], followed by `@Video 2`").
   - If it is **text generation**, clarify the text content, occurrence timing, position and method (e.g., "Subtitle 'abc' appears at the bottom of the screen, synchronized with the audio").
4. **Image quality, style and constraints**: Automatically add image quality enhancement (e.g., "4K HD, rich details") and fallback anti-distortion constraint words (e.g., "character faces are stable and not distorted, facial features are clear, no clipping through objects").
5. **Audio default**: Unless music was explicitly requested, include `No music. No musical score.` while retaining any requested dialogue, ambience, and SFX.
6. **Reference cleanup**: Replace celebrity, public-figure, famous-IP, campaign, slogan, studio, company, director, and artist names with concrete visual traits before final compilation. Do not repeat those names in the prompt.

Then compile that craft into the Kolbo Locked Intro before calling `generate_elements` / `generate_video`:

1. `N connected cinematic shots, Xs total, AR, Multishot ON`
2. `Total: Xs / N shots / AR`
3. `[GLOBAL LOOK]` → `[CAST]` (`@DNAName` per person) → `[LOCATION]` → LOCATION MAP / CONTINUITY / PHYSICS
4. `SHOT N — 0:00–0:02 — …` with ranges that **sum to Xs**
5. Closing `Total: Xs / N shots / AR`
6. Pass MCP `duration: X` equal to that Total

A compile without Total / Multishot / summing shot ranges is incomplete — fix it before the tool call. Full rules: `references/models/seedance.md` (+ `seedance25.md` for 2.5).

#### Optimization
Point out the defects or "problems" of the original prompt that do not conform to the generation rules of large models (e.g., missing elements, camera movement conflicts, non-standard formatting, direct use of meaningless Asset IDs, etc.).

#### Relevant principles
List the specific rules applied to the above issues (e.g., "Sentence segmentation ambiguity prevention principle", "Asset ID masking principle", "Camera movement restriction specification", etc.).

## Mandatory constraints
- **Mandatory fallback**: The final output prompt must include anti-distortion and high image quality constraints.
- **Complex scenario handling**: For complex multi-person front-facing dynamic videos, **strong orientation constraints must be used** (e.g., "The character on the left wears a gray-blue training uniform"), supplemented by fixed camera control, to avoid clipping through objects or face jumping.
- **Asset ID masking principle**: The underlying model cannot directly understand meaningless Asset IDs. A bridge from text to visual features must be established through `@Image N`, and it is strictly forbidden for `[asset-xxx]` to independently replace character subjects in the action description of the prompt.
- **Sentence segmentation:** after `@Image N` / `@Video N` (anonymous refs only), add a short noun in parentheses. After `@DNAName`, keep the `@` token — do not replace it with "the man" / a first name.

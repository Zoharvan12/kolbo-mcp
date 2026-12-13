---
name: kolbo
description: Create and edit media with the connected Kolbo.AI server - images, video, music, speech, sound effects and 3D - and find or organize earlier results in the user's Kolbo projects and media library. Use when the user asks to generate, edit, animate, voice, score or find a picture, clip, song or sound.
---

# Kolbo.AI

The Kolbo.AI server works inside the signed-in user's own Kolbo account. If a tool answers that the user is not connected, ask them to sign in to the Kolbo server in Integrations.

## Before generating

1. If the user names a project, call `list_projects` once and pass that `project_id` on every later call in the conversation. Without it, results land in the default "API Generations" project.
2. If the user names no model, call `list_models` with the media type and pick by their intent. Do not invent model ids.
3. Generations spend the user's Kolbo credits. For large or repeated jobs, say what you are about to run, and use `check_credits` when the balance may be short.

## Generating

- Images: `generate_image`; to change an existing image, `generate_image_edit`.
- Video: `generate_video` from text, `generate_video_from_image` to animate a picture.
- Music: `generate_music`. Speech: `generate_speech` (voices from `list_voices`). Sound effects: `generate_sound`. 3D: `generate_3d`.
- Long jobs return an id: poll `get_generation_status` until it finishes, then share the result URL.

## Files and references

- A file the user attaches must reach Kolbo first: use `media_upload_widget` (the user picks the file) or `create_upload_ticket`, then pass the returned https URL.
- Saved characters, styles and places (Visual DNA): `list_visual_dnas`. Pass their ids in `visual_dna_ids` and also name each one in the prompt as `@Name`.
- Earlier work: `list_media` and `list_projects`.

## Writing prompts

Describe the subject, action, setting, camera and light in plain sentences. Keep what the user asked for, word for word where it matters (names, on-screen text, language). For detailed per-model rules, read the server's `kolbo://skill/SKILL.md` resource when the client supports MCP resources.

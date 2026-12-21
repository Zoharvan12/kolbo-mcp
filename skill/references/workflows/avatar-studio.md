# Kolbo Avatar Studio: saved avatars that say any script

Load this file when the user wants an **avatar** (a saved person they can make talk again and
again), **Avatar Studio**, a **talking photo**, a **stock presenter**, a **twin** made from their
own talking video, an avatar in a new **outfit** or **scene**, or a talking head with a
**transparent background**. An avatar is built once from real photos and a voice; after that
every video is a script (or the user's own recording) plus a scene.

## Which route

| The user wants | Use |
|---|---|
| A reusable presenter of themselves (or someone who agreed) saying scripts: explainers, UGC-style clips, podcast or webcam shots, a talking head to place on anything | **Avatar Studio** (this file) |
| One photo to talk exactly as it is, no new image made | `talking_photo` (this file) |
| A ready-made presenter, no photos of anyone | Avatar Studio stock presenters: `list_avatar_stock_presenters` (this file) |
| A person talking inside a generated film scene, with Visual DNA and the rest of the cast | `talking-avatar-wan3.md` (Elements) |
| Existing audio laid onto an existing video or face | `generate_lipsync` |

## Access, cost and refusals

- The scene preview costs no credits. A **look** (outfit sheet) is a paid image. **Videos are priced before they are made**: `quote_avatar_video` (free)
  returns `credits`, `estimated_seconds`, `estimated_wait_seconds` and `max_seconds`.
  `preview_avatar_speech` costs a few credits a take (`listen_credits` on the quote). Removing
  the background costs extra per second (the quote's remove-background credits field).
- A failed or cancelled video returns its credits.
- New scene previews and look sheets share a daily limit per user. A preview returned from cache
  does not count.
- `API_KEY_READ_ONLY`: the connected key cannot write.
- `PREVIEW_REQUIRED`: a Photo video was started without an approved preview (below).

## What needs the user's yes

| Action | Why |
|---|---|
| `create_avatar_video`, `talking_photo` | Spends credits. Quote first and say the price and the wait. |
| `add_avatar_look` | A paid image. |
| `preview_avatar_speech` | A few credits a take. Optional: skip it unless the user wants to hear the voice first. |
| `remove_background: true`, `remove_avatar_video_background` | Extra credits; say the price first. |
| Photo mode | Show the `preview_avatar_scene` image and wait for approval before the video. |
| `create_avatar` / `talking_photo` with someone's photos or voice | Only the user, or a person who gave permission. Consent is sent automatically, so make sure of it. Twin's `start_image_url` / `motion_video_url` need `consent: true` from the user. |
| `delete_avatar`, `remove_avatar_look`, `remove_avatar_scene` | Only on request. Videos already made stay. |

## Tool inventory

| Area | Tool | What it does |
|---|---|---|
| Avatars | `list_avatars` / `get_avatar` | The user's avatars with `avatar_id`, `modes` it can use now and scenes; one avatar with photos (and why a photo was rejected), voice, video and scenes. |
| | `create_avatar` | `name` + 1-8 clear photos (`photo_urls`; more angles, closer likeness). For typed scripts a voice: `voice_url` (30-60 s of clean speech, cloned; `voice_engine` cartesia default, or elevenlabs) or `stock_voice_id`. Optional `video_url` (60 s+ talking to camera) unlocks twin. `visual_dna_id` converts one of the user's character Visual DNAs (its images, sheet and voice). |
| | `update_avatar` | Rename, add photos, replace the voice, add or replace the talking video. |
| | `delete_avatar` | Delete it. |
| Voices | `list_avatar_stock_voices` | Library voices for `stock_voice_id`. The user's own cloned voices work too (`clone_voice` / `list_voices`, `custom_<id>`). |
| Scenes | `list_avatar_scene_presets` | The scene library (studio, podcast, office, stage, cafe, ...). |
| | `add_avatar_scene` / `remove_avatar_scene` | Keep a scene on the avatar: a `preset_key`, or a custom one from a room photo (`photo_url`), a description and/or reference images. For a location Visual DNA, pass its image as `photo_url`. |
| Looks | `add_avatar_look` | Another outfit from a description, up to 3 photos of the clothes, or a surprise. Returns `look_id` + `image_url` (show it). Remake with the same `look_id` (`tries_left`). |
| | `remove_avatar_look` | Delete an outfit (refused while a video with it is being made). |
| Before the video | `preview_avatar_scene` | The first frame of a Photo video: the person in the place. Free, up to a minute. `again: true` makes a new one. |
| | `preview_avatar_speech` | Hear the script in the avatar's voice; returns `speech_url` to pass to the quote and the video so it speaks exactly that take. |
| | `list_avatar_lipsync_models` | Lip models for Photo (`mode: photo`), Twin (`twin`) and HeyGen Avatar 6 (`heygen`), with credits per second and longest clip. The default suits most videos. |
| | `list_avatar_stock_presenters` | Ready-made HeyGen Avatar 6 presenters and their looks. No arguments = people, `best_motion` first (filmed, most natural); `group` = one person's looks; `search`; `vertical`. |
| | `quote_avatar_video` | Price and wait for the exact video you are about to make. |
| Video | `create_avatar_video` | Make it. Returns `video_id` at once. |
| | `get_avatar_video` | Status: `pending`, `processing` (with progress), `completed` (`video_url`), `failed` (error; credits returned). |
| | `cancel_avatar_video` | Stop one still pending or processing; credits returned. |
| | `remove_avatar_video_background` | A transparent copy of a finished video (webm with alpha + `download_url` editing master); the original stays. Poll the new `video_id`. |
| | `talking_photo` | One photo talks exactly as it is (Photo mode, up to 3 min, keeps the photo's shape). No approval step. The photo is saved as an avatar. |
| Retired | `pick_avatar_portrait`, `regenerate_avatar_portraits` | Avatars now build from their real photos. These return a notice and change nothing: do not call them. |

## Modes

| Mode | What it is | Length | Notes |
|---|---|---|---|
| `omni` | Acts naturally in the scene. | up to 60 s | `shot`: `close` (default), `podcast`, `full_body`, `walk` (best outdoors), `webcam`, `propped`, `selfie`. No preview needed. |
| `photo` | Fast, from a still of the person in the scene. | up to 3 min | Needs an approved `preview_avatar_scene` first; pass the same `aspect_ratio`, `mic` and `look_id` to the video. HeyGen Avatar 6 options through `lipsync_model` + `look_source`. |
| `twin` | HeyGen Avatar 6: the person's own talking video drives the motion; one starting image gives the face (picked from the video unless `start_image_url`). | per `max_seconds` | Needs a video on the avatar or `motion_video_url`. `start_edit` or `look_id` changes outfit or place. Lip models: Turbo (default), Pro, or Lite (about a third of Turbo; keeps the video exactly and changes only the lips, so no `start_image_url` / `start_edit` / `look_id`, and the video needs its own sound). |

`list_avatars` shows which modes each avatar can use now. Every mode takes a `script` (any
language, `language: auto` by default) or `audio_url` (the user's own recording: no voice
needed, the price follows its exact length). `direction` gives acting notes ("excited, laugh
on the last line"). `mic: true` puts a small microphone in the hand (Omni and Photo).

**HeyGen Avatar 6 sources** (mode `photo` with a `heygen` lip model): `look_source: "photo"`
(the avatar's own photo), `"character"` (a clip of an animated or illustrated character,
`character_video_url`; real people are refused), `"stock"` (a stock presenter, `stock_avatar`;
the look sets the framing and with no `voice_id` or `audio_url` the presenter speaks in their
own voice). Prefer `best_motion` presenters unless the user asks for someone else.

## Flows

**New avatar**

```
photos (and voice / talking video) in Kolbo: upload local files first (media-library.md)
  → create_avatar({ name, photo_urls, voice_url | stock_voice_id, video_url? })
     or create_avatar({ name, visual_dna_id }) for an existing character DNA
  → get_avatar: any rejected photo? replace it with update_avatar
```

**A video**

```
list_avatars → avatar_id, modes
  → scene: list_avatar_scene_presets → preset_key, or add_avatar_scene → scene_id
  → (optional) add_avatar_look → show image_url → look_id
  → Photo mode: preview_avatar_scene → show preview_url → wait for approval
  → (optional) preview_avatar_speech → speech_url
  → quote_avatar_video → say credits and wait → user's yes
  → create_avatar_video({ avatar_id, mode, script | audio_url, scene_id | preset_key, ... })
  → get_avatar_video(video_id) until completed → give the user video_url
```

Pass `project_id` (or `session_id` to keep several videos together); without them the video
lands in the API Generations project. For a talking head to place over other footage, quote and
pass `remove_background: true` (up to 1080p and 60 s), or run
`remove_avatar_video_background` on a finished video.

**One photo, as it is**: `talking_photo({ photo_url, script + voice | audio_url })` →
`get_avatar_video`. Pass `avatar_id` to add it to an avatar they already have.

## Common mistakes

- Starting a Photo video before the user saw and approved the preview (`PREVIEW_REQUIRED`), or
  with a different `aspect_ratio`, `mic` or `look_id` than the preview used.
- Skipping the quote. Always say the price before `create_avatar_video`.
- Reporting failure while `get_avatar_video` says `pending` or `processing`. Use
  `estimated_wait_seconds` and check again.
- Calling `pick_avatar_portrait` or `regenerate_avatar_portraits`: retired.
- A typed script on an avatar with no voice. Add a voice (`update_avatar`) or pass `audio_url`.
- Using `talking_photo` when the user wants the person placed in a new scene: that is an avatar
  with a scene. `talking_photo` never changes the picture.
- Expecting Twin Lite to change the outfit or the place: it only moves the lips.

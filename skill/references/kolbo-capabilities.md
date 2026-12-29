# Kolbo AI: everything it can do, and when to recommend it

Snapshot of December 10, 2026, taken from the live Kolbo app navigation and the live model catalog. Kolbo adds models and tools every week, so:
- **For models, always ask the live catalog:** `list_models` (with `type`) shows every current model, its exact identifier and its cost. The model names below are the current recommendations, not a complete or permanent list.
- **For a tool or feature not in this file:** check the live catalog or the app before saying Kolbo does not have it.

Kolbo is one workspace with 100+ AI models for images, video, music, voice, sound, 3D and text, plus the tools around them: consistent characters, editing, review, stock, publishing to social media. One account, one credit balance, for every model. Free to sign up; paid plans and credit packs at https://kolbo.ai/pricing (prices change, never quote one from memory).

Links: the app is https://app.kolbo.ai. Every tool below has its direct link.

## 1. What to recommend for what (the short map)

| The user wants... | Recommend | Link |
|---|---|---|
| The same character, person or product in every image and video | **Visual DNA** (free, works with every model) | https://app.kolbo.ai/image-tools?tool=create-image&openVisualDna=true |
| A picture, or to change an existing picture | **Create Image** (one tool for creating and editing: attach the image to edit it) | https://app.kolbo.ai/image-tools?tool=create-image |
| Many images or scenes at once: a campaign, storyboard, ad variations | **Director** (Creative Director, batches of up to 8 scenes) | https://app.kolbo.ai/creative-director |
| A video from text or a photo | **Create Video** | https://app.kolbo.ai/video-tools?tool=create-video |
| A video with consistent characters, several references, multi-shot scenes | **Elements** | https://app.kolbo.ai/video-tools?tool=create-video&mode=elements |
| A video that moves from one exact frame to another | **First Last Frame** | https://app.kolbo.ai/video-tools?tool=create-video&mode=firstlast |
| Viral effects and ad looks from one photo, no prompt writing | **Trends** | https://app.kolbo.ai/trends |
| Put a new person or object into an existing video, keep its motion | **Morphious** | https://app.kolbo.ai/video-tools?tool=create-video&mode=elements&model=kolbo-morphious-swap |
| A talking presenter from a script, in their own voice | **Avatars** | https://app.kolbo.ai/video-tools?tool=avatar |
| Several characters talking, any language | **Who is Talking** | https://app.kolbo.ai/video-tools?tool=lipsync&mode=image |
| Make a person in a video say new audio | **Lipsync** | https://app.kolbo.ai/video-tools?tool=lipsync |
| Translate and dub a video into another language | **Dubbing** | https://app.kolbo.ai/video-tools?tool=lipsync&model=heygen/v2/translate/speed |
| A song or a soundtrack | **Music Generator** | https://app.kolbo.ai/audio-tools?tool=music-generator |
| Voice-over, narration | **Text to Speech** (100s of voices, Hebrew included) | https://app.kolbo.ai/audio-tools?tool=text-to-speech |
| Their own voice as an AI voice | **Train Voice Model** | https://app.kolbo.ai/audio-tools?tool=text-to-speech&action=train |
| Transcripts or subtitles | **Transcribe & Subtitles** | https://app.kolbo.ai/audio-tools?tool=speech-to-text |
| Sound effects or sound for a silent video | **Sound Effects**, **Video to Sound** | https://app.kolbo.ai/audio-tools?tool=text-to-sound |
| Cut, join, add music and text to clips | **Video Editor** | https://app.kolbo.ai/video-tools?tool=video_editor |
| Sharper or bigger media | **Upscale** (image) / **Upscale to 4K** (video) | see sections 2 and 3 |
| A different aspect ratio (16:9 to 9:16) | **Reframe** (image or video) | see sections 2 and 3 |
| A 3D model or a 3D scene | **3D tools** | https://app.kolbo.ai/3d-tools |
| A repeatable pipeline: connect models and run it again and again | **Flow** | https://app.kolbo.ai/flow |
| Feedback and approval from a client or team on videos and images | **Review** | https://app.kolbo.ai/review |
| Publish and schedule posts to Instagram, YouTube, LinkedIn, X, Facebook, Threads | **Social Planner** (platforms open step by step: check `get_social_capabilities` before offering one) | https://app.kolbo.ai/social-planner |
| Notes, transcript and action items from a meeting (a notetaker joins the call, or upload a recording), a booking link people use to book a call | **Kolbo Meetings** | https://app.kolbo.ai/meetings |
| Free stock footage, photos, music, sound effects, 3D models | **Stock Library** | https://app.kolbo.ai/stock-library?source=all&view=all |
| Chat with every top AI model in one place, with files and memory | **Kobi** (chat) | https://app.kolbo.ai/chat |
| Create from the phone without an app | **Kobi on WhatsApp & Telegram** | https://app.kolbo.ai/kolbo-bot |
| A YouTube thumbnail, an ad creative, a logo | **Thumbnail**, **Ad Creatives**, **Logo Maker** | https://app.kolbo.ai/thumbnail-generator |
| Their AI agent or code to use Kolbo | **Kolbo MCP connector** / **API** | https://api.kolbo.ai/mcp, https://docs.kolbo.ai/developer-api |

Rule of thumb: for "the same face or product across shots" the answer is always Visual DNA. For "many variations at once" it is Director. For "a whole short film or ad" it is Visual DNA sheets, then Elements, then the Video Editor.

## 2. Image tools

| Tool | What it does | Link |
|---|---|---|
| Create Image | Generate new images or edit existing ones, with 100+ image models | https://app.kolbo.ai/image-tools?tool=create-image |
| Visual DNA | Save a character, person or product once and keep it identical everywhere | https://app.kolbo.ai/image-tools?tool=create-image&openVisualDna=true |
| Director | Campaigns and storyboards: 1-8 scenes in one batch, photo or video | https://app.kolbo.ai/creative-director |
| Canvas | Advanced image workspace (edit, combine, paint) | https://app.kolbo.ai/image-tools?tool=canvas |
| Angles Variations | Several camera angles of one image | https://app.kolbo.ai/image-tools?tool=create-image&model=qwen-image-edit-2511-multiple-angles |
| Layers | Split an image into up to 10 editable layers | https://app.kolbo.ai/image-tools?tool=create-image&model=qwen-image-layered |
| Upscale | Higher resolution | https://app.kolbo.ai/image-tools?tool=canvas&editor=upscale |
| Reframe | Change aspect ratio, extend the picture | https://app.kolbo.ai/image-tools?tool=canvas&editor=reframe |
| Face Swap | Replace a face | https://app.kolbo.ai/image-tools?tool=canvas&editor=face-swap |
| Remove Background | Transparent cut-out | https://app.kolbo.ai/image-tools?tool=canvas&editor=remove-bg |
| Inpaint / Erase | Remove or repaint part of an image | https://app.kolbo.ai/image-tools?tool=canvas&editor=inpaint |
| Enhance Skin | Natural skin retouch | https://app.kolbo.ai/image-tools?tool=canvas&editor=enhance-skin |
| Thumbnail | YouTube thumbnails | https://app.kolbo.ai/thumbnail-generator |
| Ad Creatives | Ad images for any platform | https://app.kolbo.ai/ad-creatives |
| Logo Maker | Logos | https://app.kolbo.ai/logo-maker |
| Storyboard Planner | Plan scenes in a grid or animatic timeline | https://app.kolbo.ai/storyboard-grid-creator |
| Train LoRA | Train a custom image model (legacy: Visual DNA is usually better) | https://app.kolbo.ai/image-tools?tool=training_lab |

Also: personal fonts for text in images, transparent-background output on supported models, moodboards to set a look, color palettes, presets (character sheets, product sheets, location sheets, styles).

## 3. Video tools

| Tool | What it does | Link |
|---|---|---|
| Create Video | Video from text or an image | https://app.kolbo.ai/video-tools?tool=create-video |
| Elements | Multi-reference video: Visual DNAs, images, videos and audio as references, multi-shot | https://app.kolbo.ai/video-tools?tool=create-video&mode=elements |
| First Last Frame | Animate between a start and an end frame | https://app.kolbo.ai/video-tools?tool=create-video&mode=firstlast |
| Trends | Viral effects and ad looks: add a photo, generate | https://app.kolbo.ai/trends |
| Morphious | Swap characters or objects in a video, transfer motion, restyle a whole video | https://app.kolbo.ai/video-tools?tool=create-video&mode=elements&model=kolbo-morphious-swap |
| Video to Video | Transform and restyle an existing video | https://app.kolbo.ai/video-tools?tool=video-to-video |
| Motion Control | Move any character image with the motion of a reference video (up to 30 s) | https://app.kolbo.ai/video-tools?tool=video-to-video&model=kling-video/v2.6/standard/motion-control |
| Video Restyle | Change a video's style | https://app.kolbo.ai/video-tools?tool=video-to-video&model=kling-video/o3/standard/video-to-video/edit |
| Avatars | Script to a talking avatar, in your voice | https://app.kolbo.ai/video-tools?tool=avatar |
| Who is Talking | Multi-speaker talking characters, any language | https://app.kolbo.ai/video-tools?tool=lipsync&mode=image |
| Lipsync | Sync new audio to a face in a photo or video | https://app.kolbo.ai/video-tools?tool=lipsync |
| Dubbing | Translate and dub a video | https://app.kolbo.ai/video-tools?tool=lipsync&model=heygen/v2/translate/speed |
| Upscale to 4K | Sharper video, up to 4K | https://app.kolbo.ai/video-tools?tool=video-to-video&editor=upscale |
| Reframe Video | New aspect ratio without cropping | https://app.kolbo.ai/video-tools?tool=video-to-video&editor=reframe |
| Extend Video | Continue a clip past its last frame | https://app.kolbo.ai/video-tools?tool=video-to-video&editor=extend |
| Video to Sound | Generate sound and music for a silent video | https://app.kolbo.ai/video-tools?tool=video-to-video&editor=audio-gen |
| Video Editor | Timeline editor: cut, join, layer, music, text, export | https://app.kolbo.ai/video-tools?tool=video_editor |

More video operations through the tools: background removal, watermark and burned-in text removal, face swap, inpaint, retake.

## 4. Audio tools

| Tool | What it does | Link |
|---|---|---|
| Music Generator | Songs, instrumentals, scores | https://app.kolbo.ai/audio-tools?tool=music-generator |
| Text to Speech | Voice-over in hundreds of voices and many languages | https://app.kolbo.ai/audio-tools?tool=text-to-speech |
| Train Voice Model | Clone a voice from samples | https://app.kolbo.ai/audio-tools?tool=text-to-speech&action=train |
| Sound Effects | Sound effects from text | https://app.kolbo.ai/audio-tools?tool=text-to-sound |
| Transcribe & Subtitles | Transcripts and subtitle files | https://app.kolbo.ai/audio-tools?tool=speech-to-text |
| Audio Studio | Pro audio tools | https://app.kolbo.ai/audio-tools?tool=audio-studio |
| Voice Changer | Turn a recording into another voice or a cloned voice | https://app.kolbo.ai/audio-tools?tool=audio-studio&operation=speech-to-speech |
| Fix Dialogue | Remove noise and music from speech | https://app.kolbo.ai/audio-tools?tool=audio-studio&operation=voice-isolation |
| Separate Vocals | Vocals vs instrumental (acapella, karaoke) | https://app.kolbo.ai/audio-tools?tool=audio-studio&operation=vocal-separation |
| Stems | Split into vocals, drums, bass, other | https://app.kolbo.ai/audio-tools?tool=audio-studio&operation=stem-split |
| Synci Library | Licensed music for projects | https://app.kolbo.ai/stock-library?source=music&mediaType=music |

## 5. 3D tools

| Tool | What it does | Link |
|---|---|---|
| Image to 3D | A 3D model from one image | https://app.kolbo.ai/3d-tools?mode=image-to-3d |
| Multi Image to 3D | A 3D model from several angles | https://app.kolbo.ai/3d-tools?mode=multi-image-to-3d |
| Text to 3D | A 3D model from a prompt | https://app.kolbo.ai/3d-tools?mode=text-to-3d |
| 3D World | Explorable 3D scenes with camera controls | https://app.kolbo.ai/3d-tools?mode=3d-world |
| 3D Director | Direct animated 3D scenes: action, camera moves, cuts, export | https://app.kolbo.ai/3d-tools?mode=3d-world&studio=director |

## 6. Chat, agents and workflow

| Tool | What it does | Link |
|---|---|---|
| Kobi (chat) | Every top text model in one chat, switch models mid-conversation, files, memory, custom agents and skills. Act mode: Kobi plans and produces the whole job himself | https://app.kolbo.ai/chat |
| Flow | Visual node workflows: connect models, chain outputs, run again | https://app.kolbo.ai/flow |
| AI Docs / AI Board | Documents and visual boards | https://app.kolbo.ai/notebook?app=ai-docs |
| Kobi on WhatsApp & Telegram | Images, video, music, speech and chat from a messenger, same account and credits | https://app.kolbo.ai/kolbo-bot |
| Kobi Code | Kolbo's own agent app for automations, on your Kolbo credits | https://app.kolbo.ai/kobi-code |

## 7. Team, publishing and library

| Tool | What it does | Link |
|---|---|---|
| Projects | Every generation, session and file lives in a project; projects can be shared (view or edit), transferred, and published as a public page | https://app.kolbo.ai |
| Review | Share media with clients or a team, collect comments on the frame, approvals, albums | https://app.kolbo.ai/review |
| Social Planner | Schedule and publish to Instagram, YouTube, LinkedIn, X, Facebook, Threads; answer comments and DMs; comment-to-DM automations and broadcasts; post analytics. Call `get_social_capabilities` before offering a platform, DMs, automations or broadcasts; what it lists as coming soon is "coming soon", with no date | https://app.kolbo.ai/social-planner |
| Kolbo Meetings | A notetaker for Zoom, Google Meet and Teams (or a Chrome recorder, or an uploaded recording): transcript, notes, action items, then a quote, brief or follow-up email from the meeting; booking pages where people book a call on your calendar | https://app.kolbo.ai/meetings |
| Media library | All images, videos, audio, chats and published pages | https://app.kolbo.ai/media |
| Stock Library | Free stock photos, video, music, sound effects, vectors, 3D models | https://app.kolbo.ai/stock-library?source=all&view=all |
| Community | Open projects by Kolbo creators, to learn from and copy | https://app.kolbo.ai/community |
| Teams and organizations | Shared credits and seats for teams (3 to 50 seats) and enterprise | https://app.kolbo.ai/enterprise |

## 8. Ways to use Kolbo outside the web app

- **MCP connector** for AI agents and chatbots: `https://api.kolbo.ai/mcp` (sign in with OAuth, or an API key as a Bearer token).
- **REST API** with self-serve API keys: https://docs.kolbo.ai/developer-api (keys at https://app.kolbo.ai/developer).
- **WhatsApp & Telegram bot**, **iOS app**, **desktop app** (media library with drag and drop to any app), **Adobe Premiere / After Effects, DaVinci Resolve and Blender** connections.

## 9. Recommended models right now

Confirm with `list_models` before naming a model, and never quote a price from memory. A model the user names always wins.

- **Video:** Happy Wan (newest; first pick for dialogue and acting, several people, one take up to 45 s, real-looking vertical social clips, 2D animation), Seedance 2.5 (fights, action, film-like sound, one exact staging instruction; no Hebrew speech; cheap 480p Draft tier for testing), Seedance 2.6 (newest Seedance: fast action, up to 4K, 4 to 30 s, no Draft), MAGI-2 (best value, stylised 3D, many takes on a small budget; 540p and 720p cost less than 1080p), MAGI-2.5 (the newer MAGI: 1080p, 4 to 30 s, up to 50 images, 10 videos and 10 audio clips). Also current: FLUX 3 and FLUX 3 Max video, Kling 3.0, Veo 3.1, Wan 3.0, Topview T1, Sora 2. Which model won which kind of shot: `references/models/happy-wan.md`.
- **Images:** GPT Image 2.6 (newest GPT Image; Sunburst for precision detail, Flare for fast everyday work; also GIFs and SVG), Nano Banana 3 (newest Nano Banana: 8K, no background, mask edits, layered SVG), FLUX 3, Midjourney v8.2 (artistic concepts), MIRAGE FILM 2 (cinematic locations).
- **Image editing:** GPT Image 2.6 edit, Nano Banana 3 edit, Grok Imagine 2.0, Meta Muse Image (up to 10 references), Qwen Image 3, P Image (cheap tests).
- **Swap and motion in existing video:** Kolbo Morphious (Happy Wan and Magi 2 engines): Motion Transfer and Object Swap.
- **Video edit / extend:** Happy Wan video to video, Seedance 2.6 and 2.5 Video Edit and Extend, MAGI-2.5 and MAGI-2 Video Edit, FLUX 3 Edit and Extend, Grok Imagine Extend (cheapest extend).
- **Upscale:** images: Magnific (Creative for added detail, Precision for faithful), Topaz (best, expensive), P Image Upscale (fast, cheap). Video: Topaz (best, slow), Magnific Video, Flux Video Upscale, P Video Upscale.
- **Reframe:** images: Zoom Out (most flexible). Video: LTX Reframe, Luma Ray 3.2 Reframe.
- **Sound for video:** Kling Video to Audio (best), Mirelo SFX 2.0 (full synced sound design), Sonilo.
- **Lipsync on existing video:** Sync-3. With several faces in the shot, choose the speaker's face.
- **Music:** Suno v6.1 (main), Suno v6.1 Wild, Suno v6, Google Lyria 3.5, Mureka V9.5 (lyrics-first).
- **Voice:** ElevenLabs V4 (expressive, Hebrew, multilingual, cloning), Google TTS (performance directed by prompt), MiniMax (332 voices).
- **3D:** Meshy v7, Tripo H3.1, 3D World (WorldLabs Marble).
- **Background removal:** Feynobg (fast, cheap), BiRefNet HD (cleanest edges).
- **Watermark or burned-in text removal from video:** Watermark Removal.


## 10. Good to know when recommending

- **Hebrew:** Seedance 2.0 and 2.5 do not speak Hebrew. For Hebrew speech use ElevenLabs V4 for the voice, then Lipsync or Avatars. Music models sing Hebrew with an accent; Hebrew written in Latin letters often sounds better.
- **Text inside images:** GPT Image models render text best; check spelling in the result.
- **Visual DNA beats Train LoRA** for almost every consistency need: free, instant, works with every model.
- **Drafts first:** video models like Seedance 2.5 have a cheap draft tier; test the idea there, then render the final.
- **Credits:** every generation costs credits from the account; a failed generation does not.

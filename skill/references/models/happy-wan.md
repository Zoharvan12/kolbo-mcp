# Happy Wan: when to pick it and how to prompt it

Models: `happy-wan-elements` (people, references, audio), `happy-wan-text-to-video`, `happy-wan-image-to-video` (also first + last frame), `happy-wan-video-to-video` (edit a clip). Happy Wan Prime (`happy-wan-prime-*`) is the faster edition at a higher price. Read price, durations and reference limits from `list_models`; at launch: 2-45 s, 480p to 1080p, native sound, Elements with up to 30 images, 5 videos and 5 audio clips.

## Which video model for which shot

Founder test, 2026-12-08: the same prompt on Happy Wan, Seedance 2.5 and MAGI-2, 14 tests, one take each, judged by a person. Happy Wan won 8, Seedance 2.5 won 3, MAGI-2 won 1, 2 ties. One take each is a strong hint for the first pick, not a law.

| Shot | First pick |
|---|---|
| Dialogue, acting, several people in one scene | Happy Wan |
| One continuous take, up to 45 s (Seedance 2.5 and MAGI-2 stop at 30 s) | Happy Wan |
| Rapid cuts with hands and props | Happy Wan |
| Vertical social clip with real-looking people | Happy Wan |
| Chaos and physics from text only | Happy Wan |
| 2D animation | Happy Wan |
| Fight, action, film-like sound | Seedance 2.5 |
| A shot that depends on one exact staging instruction | Seedance 2.5 |
| Stylised 3D animation | MAGI-2 |
| Start frame, or first + last frame | Practically equal: take the cheaper one |
| Many takes on a small budget | MAGI-2 |

A model the user names always wins. Workflows built on Seedance 2.5 Draft (micro-drama, viral recreate) stay on Seedance 2.5.

## Weak points to write against

- **Happy Wan** can add music even when the prompt says "No music": check the sound of each take. It can miss a staging or scale instruction: write size as a comparison ("the whale is longer than the street") and say who or what each person looks at.
- **Seedance 2.5** can duplicate a person in a group shot, add hands in rapid cuts, and it changes supplied audio.
- **MAGI-2** gives plastic skin, weak tears, muffled sound and weak dark scenes. It follows the prompt well.
- **Every model** breaks the seating when the prompt puts two people on opposite sides of a table and then asks for both in one two-shot. Check the geography of the scene before firing.
- **A finished song** may come back changed. Compare the take with the song before using it.

## Prompt

Same Locked Intro as every Elements model (`references/models/seedance.md`). Tag every Visual DNA as `@Name` and every attachment as `@Image1` / `@Video1` / `@Audio1`, with one clause on what it gives.

## Hebrew

- Native Hebrew speech on Happy Wan was far ahead of MAGI-2 and Seedance 2.5 in this test, and it still got syllables wrong. Gemini Omni was not in this test. Never promise the user clean native Hebrew.
- Help the spelling where the letters hide the vowel: a woman who says "amarta" to a man is written "אמרתה", not "אמרת".
- A line that must be exact: make or record the voice first and attach it, one recording per character, and say in the prompt who owns which `@AudioN`, who is silent, and that the words come from the recording. Do not write the spoken lines in the prompt. Lip sync in this mode was judged perfect.
- The take may speak the line again in its own pace, so its lips fit its own sound. Keep the sound of the take, or align the picture to the recording before laying the recording over it.

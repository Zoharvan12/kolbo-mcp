# Film Failure Catalog and Pre-Payment Check

What actually went wrong on our own narrative films and reels, and the fix that worked. Built from about 2,100 reviewed
generations and the founder's notes on four rounds of one 73-second film (2026-10 to 2026-12).

Use it three times: on the **script**, on every **prompt before a paid call** (section 1), and when a **take fails**
(sections 2-5). The user's explicit direction wins over any row here. Do the check silently: fix what fails and continue.
Never turn it into a list of questions, a report, or an extra approval step.

## 1. Pre-payment check (every Seedance film call)

Read the compiled prompt and the tool arguments together. Any miss in "Must" is fixed before the call goes out.

**Must**
1. Every Visual DNA passed is tagged `@ExactName` in CAST and in each shot it appears in. Every `@name` in the text is really passed.
2. Every attachment is tagged with its role (`@Audio1`, `@Image1`), and nothing is tagged that is not attached.
3. Film shots use character and location DNAs, a detailed prompt and audio references. Never a storyboard still or a frame from another take as a reference, unless the user asked for it.
4. Shot times are contiguous, add up to the header total, and equal the `duration` argument.
5. Shots that carry dialogue, props or contact: stay near 7 shots and 20 s per call; repairs near 5 shots and 14 s. Calls of 10 such shots in 20-28 s merged shots, dropped actions and rushed the acting.
6. From the second call of a scene on, `[START STATE]` gives positions, wardrobe, each prop's place, wounds, and who is down.
7. Multi-shot scenes with singles say who is screen-left and screen-right, which side the camera stays on, and where the main light is.
8. Every line of dialogue has an eyeline: who the speaker looks at, and on which side of the lens.
9. No untagged stand-in ("a third man", "another woman") for someone recognisable. They borrow a face from the DNAs present.
10. Music policy is written. In action also write "no riser, no stinger, no drone, no bass hit": "no music" alone does not stop them.
11. No Hebrew script or other non-Latin dialogue in the prompt.

**Read and decide**
- "Real time, no slow motion" is stated, unless slow motion is the point of that beat.
- "No zoom, no push-in" is stated, unless the move is the point. Seedance exaggerates it.
- A "no / never" sentence with two cast tags can cause the very thing it forbids. Rewrite it as what is true.
- Each action has one method ("pulls the tap handle; beer flows from the tap into the glass"), not only a result.
- The last shot holds for about a second after its last word, so the edit has frames to cut on.
- `HARD CUT` or `one continuous take` is written. Otherwise shots can fuse.
- An anti-text line is present. Otherwise signs, captions and fine print get invented.

## 2. Script failures (no prompt can fix these)

| What the viewer says | Cause | Fix |
|---|---|---|
| "She did nothing and he grabs her. No logic." | The script jumped to the conflict | Every escalation answers something we saw. The antagonist wants one concrete thing and is refused first. Escalate in 2-3 steps |
| "I don't understand what is going on" | A scene starts mid-conflict | Setup, want, turn, payoff. Put 2-4 lines of talk before any confrontation |
| "Where did he come from?" | Cast added to a shot with no entrance | First appearance in a scene is an entrance or a wide that establishes the person |
| "Nobody works like that" | Stacked micro-actions to look busy | One simple, true task per shot that a real person in that job would do |
| "The acting is robotic" | Characters only deliver lines | A physical task for everyone, silence before the key line, and the line comes late |
| "It opens slow" | A quiet insert or a long arrival first | Open on the scene's most striking image. Keep an arrival under about 18 s |
| "The ending is weak" | The ending is an event, not a payoff | It answers the want set up at the start, and the film can stop on a face |

Ask of every beat before writing prompts: **why does this happen now?** The answer must be on screen.

## 3. Location, cast and props

| Symptom | Cause | Fix |
|---|---|---|
| Wrong sky, a stray car or a coloured light in every shot, whatever the prompt says | It is in the location DNA's own images, and those beat the text | Check every location image against the script first: time of day, vehicles, walls, coloured light. Remake the image; don't forbid it in text |
| The place looks fake, like a set | Plates stripped bare, or genre cliches (brick alley, fire escape) | Ordinary present-day materials and lived-in detail: pipes, crates, stains, bins. Show the user a few different places before building one |
| The four angles don't match each other | Each was generated from text alone | Make the other angles as edits of the one approved picture: "same exact place, same night, same light, move the camera to..." |
| A prop changes colour or design between calls | Described in different words, or only in words | One fixed description, pasted unchanged. Bake a prop that stays put into the location image. A prop that moves between places gets its own DNA |
| A jacket, bag or wound disappears | Written once at the top | Restate it in the line of every shot where that person appears |
| A wide in a crowded room loses the leads | "Wide" pulls in the crowd image | Write "waist-up three-shot at the bar" and place each person by name |
| Similar people swap faces | Overlapping wardrobe colours | One dominant colour per character, restated next to the tag |
| A real person looks too clean, not like themselves | One photo and "keep the face" | Several real photos, measurable traits, and "do not slim, smooth or beautify" |

## 4. Action, contact and camera

| Symptom | Cause | Fix |
|---|---|---|
| A small push sends a man flying; a bottle breaks and nobody reacts | The hit was written as a result | Cause, visible contact, reaction with matching force and pain |
| The weapon or the break never shows | One clause inside a busy shot | Its own insert, with the object described before and after |
| A beaten man sits up in the aftermath | "Sitting" reads as alert | "Lying, curled, not supporting his weight" |
| A falling person or prop leaves the bottom of the frame | Waist-up framing | "Full figure, feet and the ground in frame", or cut before the exit and show them down |
| A vehicle or person passes through a body | No route given | Give the route and the clearance: "along the wall, a metre clear of everyone" |
| A hug grows extra hands | Seedance loses whose arm is whose | One hand on a shoulder, a clear gap between the bodies |
| The hero smirks at the villain's joke | No face direction while others act | "His face stays still and unsmiling" in every shot where he listens |
| A small gesture looks odd | The model over-performs it | The smallest natural version, or none |
| Screen sides flip at a cut between two takes | Each take was prompted alone | The same geography block, word for word, in every call of the scene. Check the cut points, not only the takes |
| A jump floats | The top of the jump was described | Crouch, push, about one second in the air, bent-knee landing |

## 5. Working method that saved takes and credits

- **Lock what passed.** Re-fire only the failed beats, as short repair calls. Re-firing whole scenes broke about ten beats that were already good.
- **Seen once or twice?** The existing rule stands: never re-generate an unchanged prompt. Change the one line that owns the failure. After two failed rewrites the cause is the reference, the staging or the model, not the wording.
- **Look for an edit first.** Trim, cut the beat, reorder, or take the moment from another version made with the same DNAs and location. Two of three failed beats in one round needed no new call.
- **Older takes count.** The best performance may be in an earlier version. Search them all for each beat.
- **Keep the user's note word for word** next to the shot line. A note rewritten in your words is how the wrong fix gets made.
- **Re-check earlier passes in every new version**, not only the notes you just fixed.
- **Judge acting and eyelines on a still crop**, and spoken words on a transcript of the separated dialogue. A text answer from a video model gets both wrong.
- **Separate "different from the prompt but plays well" from "breaks the story".** Only the second is a failure.
- **A draft becomes a final only through its own finalize step.** Generating again from the draft as a reference gives a different performance.

Cutting the approved takes: `references/workflows/edit-quality.md`, section 7, "Dialogue and fight scenes".

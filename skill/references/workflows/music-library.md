# Music Library (existing tracks before composing)

Use an existing track to score a video, ad or voiceover before composing one. Two catalogs:

| Catalog | Tools | Price |
|---|---|---|
| **Kolbo music** (Kolbo's own AI music library) | `search_stock_media` with `source: "kolbo-ai"`, `mediaType: "music"` → `get_stock_asset` → `import_stock_asset` | Free for subscribers and organization members; otherwise each result states its price (`meta.priceCredits`). |
| **SYNCI** (commercially licensed third-party catalog: real artists, commercial tracks, stems, licensed cues) | `synci_search`, `synci_browse`, `synci_facets`, `analyze_script_for_music` → `synci_track_audio` / `synci_track_lyrics` / `synci_track_related` → `synci_acquire_track` or `synci_import_track` | Search and previews are free, but previews are **watermarked**. The clean file is free for subscribers, organization members and earlier buyers of the track; everyone else pays credits (`cleanTrackCredits`; `cleanAccess: false` = this caller is charged). |

> **Library vs generation.** These find an existing track. `generate_music` composes a new song
> with Suno. When the user wants "a track for my ad", look in the library first; compose only
> when they want something original.

## Kolbo music

1. `search_stock_media({ source: "kolbo-ai", mediaType: "music", query })`: the query can describe
   a mood or a use ("tense build-up for a horror reveal"); the search matches meaning. Pass
   `projectId` so the price matches that project.
2. Show title, length, mood and the preview. `get_stock_asset` gives the download variants
   (WAV master + MP3).
3. To use it in Kolbo: `import_stock_asset`. When a price is shown, say it and get the user's yes
   first.

`source: "music"` is not available over the API; `source: "coverr"` also has stock music.

## SYNCI licensed music

| Tool | Use |
|------|-----|
| `synci_search` | Search with filters (`mood`, `genre`, `bpmMin` / `bpmMax`, `durationMin` / `durationMax`, `hasStems`, `hasLyrics`, `sort`). Results carry the price (`cleanTrackCredits`, `cleanAccess`). |
| `analyze_script_for_music` | Turn a script or scene into a `synci_search` query. |
| `synci_browse` | Browse without a query. |
| `synci_facets` | The most-used genres, moods, instruments and BPM / duration ranges. A value not listed still works as a free-text `query`. |
| `synci_track_audio` | Watermarked preview URLs. Never a licensed master. |
| `synci_track_related` | Stems and alternate versions (metadata; they cannot be bought separately). |
| `synci_track_lyrics` | Lyrics, theme, explicit flag. |
| `synci_acquire_track` | The clean MP3 or WAV (`format`; WAV only when the result says `hqAvailable`) for download or Adobe timeline use (`purpose`). Charges at once, no dialog. |
| `synci_import_track` | The clean file copied into the media library. Charges at once unless already owned or in the library. |

**Flow:** `analyze_script_for_music` (from a script) → `synci_search` → show the top matches with
the preview → the user picks → say the price (or that it is free for them) → their yes →
`synci_acquire_track` or `synci_import_track` with a `request_id`.

- `request_id` is required. Reuse the same one when retrying the same purchase, so a retry
  never buys the track twice.
- Once bought, the track is owned for good: the other format, its stems and every re-download
  are free.

## Tips

- Surface title, artist, length, BPM, mood and the preview link; do not dump every field.
- A filtered SYNCI search that returns nothing: `synci_facets` for valid values, or put the term
  in `query`.
- `sort`: `duration-asc`, `duration-desc`, `bpm-asc`, `bpm-desc`, `title`. Omit for relevance.

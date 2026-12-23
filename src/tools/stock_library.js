/* ⛔ BACKWARD COMPATIBILITY: Tool names and arg names below are a PUBLIC
 * CONTRACT. Never rename, remove, or break an existing tool/arg. Full rules: ../index.js top-of-file. */

const { z } = require('zod');
const { UI, uiResult, appsEnabled } = require('../apps');
const { compactList, droppedFiltersNote } = require('./_shared');

// Compact one-line render of a normalized stock asset.
function assetLine(a) {
  // What THIS caller would pay, stamped per asset by the API. 0/absent = free
  // (subscriber, org member, or already bought). Surfaced in the text the agent
  // reads so it can warn before spending someone's credits.
  const price = a.meta && a.meta.priceCredits;
  const cost = (a.meta && a.meta.owned) ? '  [purchased]' : (price ? `  [${price} credits]` : '');
  const dims = a.width && a.height ? `${a.width}x${a.height}` : null;
  const dur = a.durationSeconds != null ? `${Math.round(a.durationSeconds)}s` : null;
  const meta = [a.mediaType, dims, dur].filter(Boolean).join(' · ');
  const by = a.author?.name ? ` by ${a.author.name}` : '';
  const variants = Array.isArray(a.downloadVariants) ? a.downloadVariants.map((v) => v.label).join('/') : '';
  return `[${a.source}:${a.sourceId}] ${a.title || '(untitled)'}${by}${cost}\n   ${meta}${variants ? `  variants: ${variants}` : ''}${a.thumbnailUrl ? `\n   thumb: ${a.thumbnailUrl}` : ''}`;
}

// Returns the raw querystring (no leading '?'). Callers inline it as
// `${q ? '?' + q : ''}` so the parity checker recognizes it as a querystring.
function buildQuery(obj) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) if (v != null && v !== '') p.set(k, String(v));
  return p.toString();
}

// Map provider mediaType values onto the widget's 4-value contract.
function widgetMediaType(mediaType) {
  if (mediaType === 'music' || mediaType === 'sfx' || mediaType === 'audio') return 'audio';
  if (mediaType === 'video') return 'video';
  if (mediaType === '3d') return '3d';
  return 'image'; // image / photo / illustration / vector
}

function registerStockLibraryTools(server, client, options = {}) {
  const ui = () => appsEnabled(server, options);
  // ─── search_stock_media ───────────────────────────────────────
  server.tool(
    'search_stock_media',
    "Read-only search of the Kolbo stock media library. Sources: external providers (Pexels and Pixabay photos and videos, Unsplash photos, Coverr video, Sketchfab 3D models, Freesound effects) and Kolbo's own AI library of sound effects (mediaType=\"sfx\") and music (source=\"kolbo-ai\", mediaType=\"music\"). Kolbo AI music is free for subscribers and organization members; otherwise each result states its price. For Kolbo sound effects and music, the query can describe a mood or use (\"tense build-up for a horror reveal\"): semantic search matches meaning. For external providers, use concrete keywords. source=\"all\" interleaves providers for the media type. Returns source, sourceId, mediaType, dimensions, author, attribution, thumbnail and download variants. This tool finds existing media; the generate_* tools create new media. analyze_script_for_stock turns a script into search queries. For the licensed SYNCI music catalog, use synci_search.",
    {
      query: z.string().max(200).optional().describe('For visual providers: concrete keywords ("city skyline sunset"). For Kolbo SFX/music (source="kolbo-ai"): a natural-language VIBE works great ("eerie suspenseful drone", "emotional sad piano"). Omit to browse.'),
      source: z.enum(['all', 'kolbo-ai', 'pexels', 'unsplash', 'pixabay', 'coverr', 'sketchfab', 'music', 'freesound']).optional().describe('Provider. "all" (default) interleaves. "kolbo-ai" = Kolbo\'s own AI SFX + music (best for vibe search). "unsplash" = photos. "coverr" = stock video + music. "freesound" = external CC sound effects. "music" is not available over the API (returns not found) — use "kolbo-ai" or "coverr" for music.'),
      mediaType: z.enum(['image', 'illustration', 'vector', 'video', '3d', 'music', 'sfx']).optional().describe('Asset type (default "image"). "sfx" = sound effects, "music" = music tracks. Not every source supports every type — call get_stock_sources.'),
      category: z.string().optional().describe('Category/group chip value (providerParam) from get_stock_categories. For Kolbo SFX these are 77 Soundly-style top-level groups (e.g. Ambience, Animals, Vehicles, Weapons, Water, Designed, Magic, UI) — call get_stock_categories to list them all.'),
      subcategory: z.string().optional().describe('Kolbo SFX sub-filter within a group (providerParam from get_stock_categories, e.g. Weapons>sword, Water>splash, Footsteps>concrete, Designed>riser). 623 sub-filters across the 77 groups.'),
      packId: z.string().optional().describe('Filter to one Kolbo themed pack id (from get_stock_collections, kind="pack").'),
      collectionId: z.string().optional().describe('Filter to one Kolbo collection id (from get_stock_collections).'),
      orientation: z.enum(['horizontal', 'vertical', 'landscape', 'portrait', 'square']).optional().describe('Orientation filter (provider-dependent).'),
      color: z.string().optional().describe('Color filter (Pixabay named color, or Pexels named/hex color).'),
      order: z.enum(['popular', 'latest', 'trending', 'newest', 'title', 'duration_asc', 'duration_desc', 'bpm_asc', 'bpm_desc']).optional().describe('Sort order, provider-dependent. "popular"/"latest": Pixabay, Freesound, Coverr. "trending": Coverr. Music (mediaType="music"): "popular", "newest", "title", "duration_asc", "duration_desc", "bpm_asc", "bpm_desc". A provider ignores values it does not support.'),
      cursor: z.string().optional().describe('Opaque pagination cursor for Sketchfab single-source browse (from a previous response).'),
      page: z.number().int().min(1).optional().describe('1-based page number (default 1).'),
      perPage: z.number().int().min(1).max(80).optional().describe('Results per page (default 24, max 80).'),
      projectId: z.string().optional().describe('Optional project id. Prices Kolbo music/SFX for that project (e.g. org-project access), so meta.priceCredits matches what importing into that project would cost.')
    },
    async (args) => {
      const q = buildQuery(args);
      const result = await client.get(`/v1/stock/search${q ? '?' + q : ''}`);
      const assets = result.assets || [];
      // What the search could not do as asked: filters it dropped, sources that did not answer.
      const sources = result.sources || [];
      const failed = sources.filter((s) => s.error).map((s) => s.source);
      // The server lists every filter a source could drop: also ones this search did not set, and
      // also for a source that found nothing at all.
      const dropped = (names, source) => (assets.some((a) => !source || a.source === source)
        ? droppedFiltersNote((names || []).filter((name) => args[name]), source)
        : '');
      const note = [
        dropped(result.relaxedFilters),
        ...sources.map((s) => dropped(s.relaxedFilters, s.source)),
        failed.length ? `These sources did not answer, so results may be missing: ${failed.join(', ')}. Try again in a moment.` : '',
      ].filter(Boolean).join(' ');
      if (!assets.length) return { content: [{ type: 'text', text: `No assets found. ${note ? note + ' ' : ''}Try a broader query, a different source/mediaType, or call get_stock_sources.` }] };
      const head = `Found ${assets.length} asset${assets.length === 1 ? '' : 's'}${result.total ? ` (≈${result.total} total)` : ''}${result.hasMore ? ' — more available (increment page)' : ''}:${note ? '\n' + note : ''}`;
      // A wide `source=all` search interleaves providers and overran the text
      // budget at ~27K. Cap the rendered rows; `page` still reaches the rest.
      const ASSET_CAP = 30;
      const shownAssets = assets.slice(0, ASSET_CAP);
      const moreAssets = assets.length - shownAssets.length;
      // The next `page` of the same size would skip the rows left out here: name the call that shows them.
      const shownThrough = ((args.page || 1) - 1) * (args.perPage || assets.length) + ASSET_CAP;
      // Over several sources a page holds perPage rows of EACH, so no page number leads to the missing ones.
      const pageSources = [...new Set(assets.map((a) => a.source))];
      const mixed = pageSources.length > 1 || (result.sources || []).length > 1;
      const moreHint = moreAssets > 0 && mixed
        ? `\n\n…and ${moreAssets} more on this page that are not listed here. To read them, search one source at a time (${pageSources.join(', ')}) with perPage=${ASSET_CAP}, then keep raising \`page\`.`
        : moreAssets > 0
        ? `\n\n…and ${moreAssets} more on this page that are not listed here. To read them, search again with perPage=${ASSET_CAP} and page=${Math.floor(shownThrough / ASSET_CAP) + 1}, then keep raising \`page\`. Or narrow with \`source\` / \`mediaType\`.`
        : '';
      const text = `${head}\n\n${shownAssets.map(assetLine).join('\n\n')}${moreHint}\n\nUse [source:sourceId] with get_stock_asset for full variants, or import_stock_asset to copy it into the media library.`;

      // Ship structuredContent UNCONDITIONALLY. Gating on ui() left every host that
      // renders widgets without advertising MCP Apps (Kolbo Code) with text-only rows
      // that carry no thumbnail field at all — and its BY_TOOL map still force-mounts
      // the media grid on them, so the card rendered one broken-file glyph per cell.
      // media.js and listResult() have always done it this way; these five lagged.
      {
        const items = assets.map((a) => {
          const mt = widgetMediaType(a.mediaType);
          return {
            id: a.source + ':' + a.sourceId,
            title: a.title,
            subtitle: (a.author?.name ? a.author.name + ' · ' : '') + a.source,
            thumbnail: a.thumbnailUrl,
            media_type: mt,
            url: (a.downloadVariants?.[0]?.url) || a.thumbnailUrl,
            preview_audio: mt === 'audio' ? (a.previewUrl || a.downloadVariants?.[0]?.url) : undefined,
            badge: (a.meta && a.meta.owned) ? 'Purchased' : ((a.meta && a.meta.priceCredits) ? a.meta.priceCredits + ' credits' : undefined),
            price_credits: (a.meta && a.meta.priceCredits) || undefined,
            owned: (a.meta && a.meta.owned) || undefined,
            // For the agent: hosts that show the card drop the text.
            duration_seconds: a.durationSeconds ?? undefined,
            width: a.width || undefined,
            height: a.height || undefined,
            use_hint: (a.meta && a.meta.priceCredits)
              ? 'Costs ' + a.meta.priceCredits + ' credits for this account. Confirm with the user, then: import_stock_asset source="' + a.source + '" id="' + a.sourceId + '" ("{TITLE}")'
              : 'Import this stock asset into my media library: import_stock_asset source="' + a.source + '" id="' + a.sourceId + '" ("{TITLE}")'
          };
        });
        return uiResult(UI.mediaGrid, text, {
          widget: 'media-grid',
          title: 'Stock — "' + (args.query || 'browse') + '"',
          note: note || undefined,
          items,
          // null = not known: the size of this page is not the number of results.
          total: result.total ?? null,
          has_more: !!result.hasMore,
          page: args.page || 1,
          page_tool: 'search_stock_media',
          next_args: result.hasMore
            ? { ...args, page: (args.page || 1) + 1, ...(result.nextCursor ? { cursor: result.nextCursor } : {}) }
            : undefined
        });
      }

      return { content: [{ type: 'text', text }] };
    }
  );

  // ─── get_stock_sources ────────────────────────────────────────
  server.tool(
    'get_stock_sources',
    'List the enabled stock providers and which media types + filters each supports. Call this to know whether a source supports image/video/illustration/vector/3d/music before searching.',
    {},
    async () => {
      const result = await client.get('/v1/stock/sources');
      return { content: [{ type: 'text', text: JSON.stringify({ mediaTypes: result.mediaTypes, sources: result.sources }, null, 2) }] };
    }
  );

  // ─── get_stock_categories ─────────────────────────────────────
  server.tool(
    'get_stock_categories',
    'List the dynamic category chips for stock sources. For external providers: Pixabay/Sketchfab categories + curated Pexels topics. For Kolbo SFX (source="kolbo-ai", mediaType="sfx"): the Soundly-style top-level groups, each with the number of its sub-filters; call again with `group` to list the sub-filters of one group. Pass a row\'s `providerParam` as `category` (groups) or `subcategory` (sub-filters) to search_stock_media.',
    {
      source: z.enum(['kolbo-ai', 'pexels', 'unsplash', 'pixabay', 'coverr', 'sketchfab', 'freesound']).optional().describe('Restrict to one source. Use "kolbo-ai" to list the SFX groups.'),
      mediaType: z.string().optional().describe('Restrict to one media type (e.g. "image", "video", "3d", "sfx").'),
      group: z.string().max(120).optional().describe('List the sub-filters of one group: the `key` or label of a row that has `sub_filters`, e.g. "weapons".'),
      offset: z.number().int().min(0).optional().describe('Skip this many rows. Pass the `next_offset` of the previous answer to read on.')
    },
    async ({ source, mediaType, group, offset = 0 }) => {
      const q = buildQuery({ source, mediaType });
      const result = await client.get(`/v1/stock/categories${q ? '?' + q : ''}`);
      const all = result.categories || [];
      // Two sources can use the same key, so a group is known by source + key.
      const id = (r, key) => `${r.source}:${key}`;
      const subs = {};
      for (const r of all) if (r.group) subs[id(r, r.group)] = (subs[id(r, r.group)] || 0) + 1;
      const groups = new Set(all.filter((r) => !r.group && subs[id(r, r.key)]).map((r) => id(r, r.key)));
      const wanted = group && group.trim().toLowerCase();
      const parent = wanted && all.find((r) => !r.group && groups.has(id(r, r.key))
        && [r.key, r.providerParam, r.label].some((v) => String(v || '').toLowerCase() === wanted));
      // The API mixes groups and sub-filters (order_index restarts inside every group), so a plain
      // cut at the cap hid most groups. Groups first; one group's sub-filters on request.
      const rows = wanted
        ? all.filter((r) => r.group && (parent ? id(r, r.group) === id(parent, parent.key) : r.group.toLowerCase() === wanted))
        : all.filter((r) => !r.group || !groups.has(id(r, r.group)))
          .map((r) => (!r.group && subs[id(r, r.key)] ? { ...r, sub_filters: subs[id(r, r.key)] } : r));
      let hint;
      if (wanted && !rows.length) hint = `No sub-filters for group "${group}". Call without \`group\` to see the group keys.`;
      else if (!wanted && groups.size) hint = 'Rows with sub_filters are groups. Call again with group="<key>" to list the sub-filters of one.';
      // Full category list measured 257,817 chars (Kolbo SFX alone has 77 groups
      // + 623 sub-filters). The model needs the label and the param to pass back.
      const payload = JSON.parse(compactList(rows.slice(offset), {
        fields: ['key', 'label', 'mediaType', 'source', 'group', 'paramType', 'providerParam', 'sub_filters'],
        cap: 120,
        total: rows.length,
        extra: hint ? { hint } : undefined,
        note: 'Pass offset=<next_offset> to read on, or narrow with `source` and `mediaType`.',
      }));
      if (offset + payload.count < rows.length && payload.count) payload.next_offset = offset + payload.count;
      else delete payload._truncated;
      return { content: [{ type: 'text', text: JSON.stringify(payload) }] };
    }
  );

  // ─── get_stock_collections ────────────────────────────────────
  server.tool(
    'get_stock_collections',
    'List Kolbo\'s own SFX collections — the category collections AND the curated themed packs (kind="pack": e.g. Trailer Hits, Horror & Tension, Gaming FX, Foley Essentials). Use the returned `id` in search_stock_media, as `packId` when kind is "pack" and as `collectionId` when kind is "category", to browse one pack/collection. Each has a cover image.',
    {
      mediaType: z.string().optional().describe('Media type (default "sfx").'),
      kind: z.enum(['category', 'pack']).optional().describe('Filter to category collections or themed packs only.')
    },
    async (args) => {
      const q = buildQuery(args);
      const result = await client.get(`/v1/stock/collections${q ? '?' + q : ''}`);
      const text = compactList(result.collections, {
        fields: ['id', 'title', 'name', 'kind', 'slug', 'mediaType', 'source', 'itemCount'],
        cap: 60,
        total: result.count,
      });

      // Ship structuredContent UNCONDITIONALLY. Gating on ui() left every host that
      // renders widgets without advertising MCP Apps (Kolbo Code) with text-only rows
      // that carry no thumbnail field at all — and its BY_TOOL map still force-mounts
      // the media grid on them, so the card rendered one broken-file glyph per cell.
      // media.js and listResult() have always done it this way; these five lagged.
      {
        const collections = result.collections || [];
        const items = collections.slice(0, 300).map((c) => ({
          id: c.id,
          title: c.title,
          subtitle: [c.kind, c.mediaType].filter(Boolean).join(' · '),
          thumbnail: c.coverUrl || null,
          media_type: 'image',
          url: c.coverUrl || null,
          use_hint: 'Browse this stock collection: search_stock_media source="kolbo-ai" '
            + (c.kind === 'pack' ? 'packId' : 'collectionId') + '="{ID}" ("{TITLE}")'
        }));
        return uiResult(UI.mediaGrid, text, {
          widget: 'media-grid',
          title: 'Stock Collections',
          items,
          total: result.count != null ? result.count : collections.length
        });
      }

      return { content: [{ type: 'text', text }] };
    }
  );

  // ─── get_stock_asset ──────────────────────────────────────────
  server.tool(
    'get_stock_asset',
    'Get a single normalized stock asset with all downloadable variants, author, license, and attribution, by source + id. Call after search_stock_media to resolve the exact download URLs (incl. WAV master + MP3 for Kolbo SFX/music).',
    {
      source: z.enum(['kolbo-ai', 'pexels', 'unsplash', 'pixabay', 'coverr', 'sketchfab', 'music', 'freesound']).describe('The asset source. "music" is not available over the API.'),
      id: z.string().describe('The provider asset id (sourceId).'),
      mediaType: z.string().optional().describe('Media type hint (e.g. "video") — needed for sources that share ids across types.'),
      projectId: z.string().optional().describe('Optional project id used to price Kolbo music/SFX for that project (same as search_stock_media).')
    },
    async ({ source, id, mediaType, projectId }) => {
      const q = buildQuery({ mediaType, projectId });
      const result = await client.get(`/v1/stock/asset/${encodeURIComponent(source)}/${encodeURIComponent(id)}${q ? '?' + q : ''}`);
      return { content: [{ type: 'text', text: JSON.stringify(result.asset, null, 2) }] };
    }
  );

  // ─── analyze_script_for_stock ─────────────────────────────────
  server.tool(
    'analyze_script_for_stock',
    'AI helper that turns a video/voiceover script into stock b-roll search terms. Returns { queries[], mediaType, keywords } you can feed into search_stock_media to auto-source matching footage/photos. Use this first when the user gives you a script rather than explicit search keywords.',
    {
      script: z.string().min(1).describe('The video/voiceover script or scene description to analyze (up to ~8000 chars).')
    },
    async ({ script }) => {
      const result = await client.post('/v1/stock/analyze-script', { script });
      return { content: [{ type: 'text', text: JSON.stringify({ queries: result.queries, mediaType: result.mediaType, keywords: result.keywords, _followup_hint: 'Run each query through search_stock_media (source="all", mediaType=result.mediaType).' }, null, 2) }] };
    }
  );

  // ─── import_stock_asset ───────────────────────────────────────
  server.tool(
    'import_stock_asset',
    "Copy a stock asset into the account's Kolbo media library (downloaded to Kolbo's CDN with a stable URL) so it can be used in projects/generations. FREE for images, video and 3D. Kolbo's own MUSIC and SFX are free for subscribers, org members and anyone who already bought the track; for everyone else they COST CREDITS (search results carry the exact price in meta.priceCredits; 0/absent means free for this caller). When a price is shown, tell the user the cost and get agreement BEFORE calling this. Returns the created media library item. Works for Kolbo SFX (source='kolbo-ai', mediaType='sfx') and supported external visual/audio sources. For SYNCI music use synci_import_track; that paid action acquires a clean licensed file.",
    {
      source: z.enum(['kolbo-ai', 'pexels', 'unsplash', 'pixabay', 'coverr', 'sketchfab', 'freesound']).describe('The asset source.'),
      id: z.string().describe('The provider asset id (sourceId).'),
      mediaType: z.string().optional().describe('Media type hint (e.g. "video", "image", "vector", "3d").'),
      variant: z.string().optional().describe('Which download variant label to import (from get_stock_asset). Defaults to the best/largest available.'),
      project_id: z.string().optional().describe('Optional project id to associate the imported item with.')
    },
    async (args) => {
      const result = await client.post('/v1/stock/import', args);
      const it = result.libraryItem || {};
      return { content: [{ type: 'text', text: `${result.alreadyImported ? 'Already in library' : 'Imported'}: ${it.url || '(no url)'}\n${JSON.stringify({ id: it._id, project_id: it.project_id, mediaType: it.mediaType, filename: it.filename, url: it.url }, null, 2)}` }] };
    }
  );
}

module.exports = { registerStockLibraryTools };

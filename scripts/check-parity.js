#!/usr/bin/env node
/**
 * check-parity.js
 *
 * Diffs the SDK routes in `kolbo-api/src/modules/sdk/index.js` against the
 * MCP tool surface in `kolbo-mcp/src/tools/*.js` and reports:
 *
 *   1. SDK routes that have NO matching MCP tool (the big ones — user-facing
 *      features exposed in the SDK but invisible through MCP).
 *   2. MCP tools calling paths the SDK no longer exposes (stale refs).
 *
 * Exits with code 1 if any mismatch is found. Run this before every release.
 *
 *   node scripts/check-parity.js
 *
 * Assumptions:
 *   - kolbo-api is at `../kolbo-api` relative to this repo (override with
 *     KOLBO_API_PATH env var if your layout differs).
 *   - The parity is not strict on method (some MCP tools call GET on a route
 *     the SDK exposes as both GET and POST). The script compares METHOD+PATH
 *     tuples and flags gaps in both directions.
 */

const fs = require('fs');
const path = require('path');

const MCP_REPO = path.resolve(__dirname, '..');
const KOLBO_API = process.env.KOLBO_API_PATH
  || path.resolve(MCP_REPO, '..', 'kolbo-api');

const SDK_INDEX = path.join(KOLBO_API, 'src', 'modules', 'sdk', 'index.js');
// Some kolbo-api routes the MCP relies on aren't mounted under the SDK
// module — they live in their own top-level modules and are mounted at the
// API root (creditUsage at /credit-usage, artifact at /v1/artifact). Without
// scanning them here, the parity check would false-positive every release.
// Add new entries when MCP tools call out to non-SDK route modules.
const EXTRA_ROUTE_SOURCES = [
  { file: path.join(KOLBO_API, 'src', 'modules', 'fonts', 'index.js'), mountPath: '/v1/fonts' },
  { file: path.join(KOLBO_API, 'src', 'modules', 'trends', 'index.js'), mountPath: '/v1/trends' },
  { file: path.join(KOLBO_API, 'src', 'modules', 'morphiousStyles', 'index.js'), mountPath: '/v1/morphious-styles' },
  { file: path.join(KOLBO_API, 'src', 'modules', 'creditUsage', 'index.js'), mountPath: '/credit-usage' },
  { file: path.join(KOLBO_API, 'src', 'modules', 'artifact', 'routes.js'), mountPath: '/v1/artifact' },
  { file: path.join(KOLBO_API, 'src', 'modules', 'blender', 'index.js'), mountPath: '/v1/blender' },
  { file: path.join(KOLBO_API, 'src', 'modules', 'adobe', 'index.js'), mountPath: '/v1/adobe' },
  { file: path.join(KOLBO_API, 'src', 'modules', 'resolve', 'index.js'), mountPath: '/v1/resolve' },
  { file: path.join(KOLBO_API, 'src', 'modules', 'socialPlanner', 'sdk.js'), mountPath: '/v1/social' },
  // Kolbo Notes: build() serves both the app router and the exported sdkRouter.
  { file: path.join(KOLBO_API, 'src', 'modules', 'meetings', 'index.js'), mountPath: '/v1/meetings' },
  // Kolbo Meetings booking pages: host routes mounted into the same meetings router (booking/host.js mount()).
  { file: path.join(KOLBO_API, 'src', 'modules', 'booking', 'host.js'), mountPath: '/v1/meetings' },
  // Project brain routes; the SDK router mounts them without a prefix of their own.
  { file: path.join(KOLBO_API, 'src', 'modules', 'kobiMemory', 'brainRoutes.js'), mountPath: '/v1' },
];
const MCP_TOOLS_DIR = path.join(MCP_REPO, 'src', 'tools');

// SDK routes intentionally NOT exposed via MCP (deprecated or internal).
// Add a route here to silence the GAP warning without needing an MCP tool.
const KNOWN_GAPS = new Set([
  // Full graph snapshots are the revisioned browser save path. MCP uses typed edits.
  'POST /v1/flows/:param/snapshot',
  // App-owner provisioning is an explicit server-side SDK operation, not a creative agent tool.
  'PUT /v1/apps/:param/fonts',
  // Authenticated binary previews are consumed by the font library UI, not an MCP tool.
  'GET /v1/fonts/:param/styles/:param/preview',
  // Only consumer was app_builder_list_projects, unregistered in v1.45.0 when
  // App Builder was pulled from the tool surface. The SDK route still exists for
  // non-MCP clients; list_projects covers the MCP case.
  'GET /v1/project/lightweight',
  // Visual DNA ZIP import — SDK/web only for now (multipart package ingest).
  'POST /v1/visual-dna/:param/import',
  // Project duplication can clone large storage trees and remains an explicit
  // web/SDK workflow until MCP has a dedicated confirmation contract.
  'POST /v1/projects/:param/duplicate',
  // Seedance 2.5 Lipsync plans — not launched yet (Zohar, 2026-10-06). Add MCP tools
  // and drop these entries when the feature ships.
  'POST /v1/lipsync-plans/:param/assets',
  'POST /v1/lipsync-plans/:param',
  'GET /v1/lipsync-plans/:param/:param',
  'PATCH /v1/lipsync-plans/:param/:param',
  'POST /v1/lipsync-plans/:param/:param/prepare',
  'POST /v1/lipsync-plans/:param/:param/quote',
]);

// MCP tool call patterns that trigger false-positive STALE warnings.
// These arise when the path is built from a template literal with a query-string
// variable (e.g. `/v1/agents${qs}`) which the parser normalises to `/v1/agents:param`.
// The real SDK route is the version WITHOUT the suffix — list the normalised form here.
const KNOWN_STALE = new Set([
  'GET /v1/agents:param', // agents.js: client.get(`/v1/agents${qs}`) — qs is a query string, not a path segment
  'GET /v1/skills:param', // same call under the current '/skills' vocabulary
  // brain.js: kolbo-api brainRoutes.js declares these as `${P}` / `${P}/rules/:ruleId` template routes the
  // parser cannot expand, and the MCP builds the rule path from ruleBase(project_id). All exist (2026-11-26).
  'GET /v1/brain/projects/:param',
  'DELETE /v1/:param/playbooks/:param', 'GET /v1/:param/playbooks/:param/:param', 'GET /v1/:param/playbooks', 'GET /v1/:param/rules/retired',
  'POST /v1/:param/learn', 'POST /v1/:param/playbooks', 'POST /v1/:param/rules/:param/promote', 'POST /v1/:param/rules/:param/restore',
  'PATCH /v1/:param/:param',
  'DELETE /v1/:param/:param',
]);

function readFileOrBail(p) {
  if (!fs.existsSync(p)) {
    console.error(`ERROR: file not found: ${p}`);
    console.error('If your repo layout differs, set KOLBO_API_PATH.');
    process.exit(2);
  }
  return fs.readFileSync(p, 'utf8');
}

// CI / standalone-checkout escape hatch: when kolbo-api isn't available on
// disk (e.g. publish workflow only checks out kolbo-mcp), there's nothing to
// diff against. Skip with a warning instead of failing — local runs and the
// prepublishOnly hook on a dev machine still enforce the parity check.
if (!fs.existsSync(SDK_INDEX)) {
  console.log('Parity check: kolbo-mcp tools vs kolbo-api SDK routes\n');
  console.log(`WARN: kolbo-api not found at ${SDK_INDEX}`);
  console.log('Skipping parity check (likely running in CI without the private kolbo-api repo).');
  console.log('Local runs will still enforce parity via prepublishOnly.');
  process.exit(0);
}

/**
 * Normalize an Express-style path to a comparable form:
 *   '/chat/conversations/:sessionId/messages' → '/v1/chat/conversations/:param/messages'
 *   '/v1/visual-dna/:id' → '/v1/visual-dna/:param'
 */
function normalizePath(p) {
  let out = p;
  // Ensure /v1 prefix
  if (!out.startsWith('/v1/') && out !== '/v1') {
    out = '/v1' + (out.startsWith('/') ? out : '/' + out);
  }
  // Strip trailing ?querystring (plain strings only — template literals handled separately)
  out = out.split('?')[0];
  // Replace Express :params with a placeholder
  out = out.replace(/:[a-zA-Z0-9_]+/g, ':param');
  // Collapse trailing slash
  if (out.length > 1 && out.endsWith('/')) out = out.slice(0, -1);
  return out;
}

/**
 * Normalize a template-literal path captured from MCP tool source:
 *   `/v1/chat/conversations${qs ? '?' + qs : ''}` → '/v1/chat/conversations'
 *   `/v1/chat/conversations/${encodeURIComponent(id)}/messages${qs ? '?'+qs : ''}`
 *     → '/v1/chat/conversations/:param/messages'
 *
 * Heuristic: ${...} blocks containing '?' or '&' are querystring appenders
 * (drop them); other ${...} blocks are path segments (replace with :param).
 */
function normalizeTemplatePath(raw) {
  let out = raw;
  // Flow uses a shared URLSearchParams helper; its interpolation is a query,
  // never another path segment. Keep the route gate checking actual Flow paths.
  out = out.replace(/\$\{query\(\{[^}]*\}\)\}/g, ''); // query({ a, b }): an object literal inside
  out = out.replace(/\$\{query\([^}]*\)\}/g, '');
  // Drop ${...} blocks that look like querystring handlers
  out = out.replace(/\$\{[^}]*[?&][^}]*\}/g, '');
  // Replace remaining ${...} with :param
  out = out.replace(/\$\{[^}]*\}/g, ':param');
  // `${id}${suffix}` — an interpolation glued to a segment is a query suffix,
  // not a second path segment.
  out = out.replace(/([^/]):param/g, '$1');
  // Apply standard normalization
  return normalizePath(out);
}

// A loop that registers the SAME handlers under several bases is publishing ALIASES,
// not distinct endpoints: kolbo-api serves the skills CRUD at both '/skills' (current
// vocabulary) and '/agents' (the original, which published npm versions still call and
// which must never be withdrawn). The MCP only ever calls ONE of them, so demanding a
// tool per alias would report a permanent, unfixable gap. Group them by the loop that
// produced them and require a caller for the GROUP, not for each member.
const ALIAS_GROUPS = [];

function recordAliasGroups(variants) {
  // variants[i] is the whole loop body rendered for base i. The n-th route inside each
  // body is the same handler under a different base, so transpose: one group per route
  // position, holding that route under every base.
  const re = /router\.(post|get|delete|put|patch)\(\s*['"`]([^'"`]+)['"`]/g;
  const perVariant = variants.map(v => [...v.matchAll(re)].map(m => `${m[1].toUpperCase()} ${normalizePath(m[2])}`));
  if (perVariant.length < 2) return;
  const width = Math.min(...perVariant.map(r => r.length));
  for (let i = 0; i < width; i++) {
    ALIAS_GROUPS.push(new Set(perVariant.map(r => r[i])));
  }
}

function aliasGroupSatisfied(route, mcpCalls, mcpLoosePaths) {
  const group = ALIAS_GROUPS.find(g => g.has(route));
  if (!group) return false;
  for (const sibling of group) {
    const [, siblingPath] = sibling.split(' ', 2);
    if (mcpCalls.has(sibling) || mcpLoosePaths.has(siblingPath)) return true;
  }
  return false;
}

// Express lets a route table be built in a loop, and kolbo-api uses one to serve the
// skills tools under BOTH vocabularies:
//   for (const skillsBase of ['/skills', '/agents']) { router.get(skillsBase, ...) }
// A regex looking for a string literal after `router.get(` matches none of those, so
// every looped route reads as "missing from the SDK" and the gate fails on routes that
// are live in production. Unroll such blocks before scanning: for each literal in the
// array, emit a copy of the body with the loop variable substituted, folding
// `'/skills' + '/:id'` into `'/skills/:id'` so the normal parser can read it.
function unrollRouteLoops(src) {
  const re = /for\s*\(\s*const\s+(\w+)\s+of\s*\[([^\]]+)\]\s*\)\s*\{/g;
  let out = src;
  let m;
  while ((m = re.exec(src)) !== null) {
    const header = m[0];
    const varName = m[1];
    const literals = [...m[2].matchAll(/['"`]([^'"`]+)['"`]/g)].map(x => x[1]);
    if (!literals.length) continue;
    // Walk from the header's opening brace to its match so nested blocks stay whole.
    const start = m.index + header.length - 1;
    let depth = 0;
    let end = -1;
    for (let i = start; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) { end = i; break; }
    }
    if (end === -1) continue;
    const body = src.slice(start + 1, end);
    const variants = literals.map(lit => body
      .replace(new RegExp('\\b' + varName + '\\b', 'g'), "'" + lit + "'")
      .replace(/'([^']*)'\s*\+\s*'([^']*)'/g, "'$1$2'")
    );
    recordAliasGroups(variants);
    out += '\n' + variants.join('\n');
  }
  return out;
}
function parseSdkRoutes(src) {
  // Match router.METHOD('/path', ...) for POST/GET/DELETE/PUT/PATCH
  const re = /router\.(post|get|delete|put|patch)\(\s*['"`]([^'"`]+)['"`]/g;
  const routes = new Set();
  let m;
  src = unrollRouteLoops(src);
  while ((m = re.exec(src)) !== null) {
    const method = m[1].toUpperCase();
    const p = normalizePath(m[2]);
    routes.add(`${method} ${p}`);
  }
  return routes;
}

// Parse routes from a non-SDK module file and prefix each one with the path
// the module is mounted at on the API root. Express style: a module file
// declares `router.get('/by-caller-session', ...)` and is mounted via
// `app.use('/credit-usage', creditUsageRouter)` — the full external path
// then becomes `/credit-usage/by-caller-session`.
function parseExtraModuleRoutes(src, mountPath) {
  // Small lifecycle tables can use a one-statement loop with a template path.
  // Expand actual literals instead of treating ${action} as an Express segment.
  src = src.replace(/for\s*\(\s*const\s+(\w+)\s+of\s*\[([^\]]+)\]\s*\)\s*(router\.[^\n]+)/g,
    (whole, name, list, statement) => [...list.matchAll(/['"]([^'"]+)['"]/g)]
      .map(match => statement.replaceAll('${' + name + '}', match[1])).join('\n'));
  const re = /router\.(post|get|delete|put|patch)\(\s*['"`]([^'"`]+)['"`]/g;
  const routes = new Set();
  let m;
  while ((m = re.exec(src)) !== null) {
    const method = m[1].toUpperCase();
    // Glue mount path + local route, then normalize. normalizePath will
    // ensure the /v1 prefix where appropriate.
    let local = m[2];
    if (!local.startsWith('/')) local = '/' + local;
    const full = (mountPath + local).replace(/\/+/g, '/');
    routes.add(`${method} ${normalizePath(full)}`);
  }
  return routes;
}

function normalizeMethod(method) {
  const m = method.toUpperCase();
  if (m === 'POSTMULTIPART') return 'POST';
  if (m === 'PUTMULTIPART') return 'PUT';
  return m;
}

function addCall(calls, key, filename) {
  if (!calls.has(key)) calls.set(key, new Set());
  calls.get(key).add(filename);
}

/**
 * Only the tool files src/index.js actually requires are part of the live tool
 * surface. A file left in src/tools/ without a matching register call in
 * index.js registers nothing at runtime, so auditing it reports "stale route"
 * for every path it mentions and fails prepublishOnly over tools that do not
 * exist — which is exactly what shorts_creator.js and app_builder.js did
 * between v1.45.0 (register calls removed) and their deletion. Skip and log
 * instead of failing; a parked file is a cleanup task, not a release blocker.
 * Shared helpers are pulled in via the tool files, not index.js, so keep them.
 */
function registeredToolFiles() {
  const all = fs.readdirSync(MCP_TOOLS_DIR).filter(f => f.endsWith('.js'));
  const index = fs.readFileSync(path.join(MCP_REPO, 'src', 'index.js'), 'utf8');
  const required = new Set(
    [...index.matchAll(/require\(\s*['"]\.\/tools\/([A-Za-z0-9_.-]+)['"]\s*\)/g)]
      .map(m => (m[1].endsWith('.js') ? m[1] : `${m[1]}.js`))
  );
  const live = all.filter(f => required.has(f) || f.startsWith('_'));
  const parked = all.filter(f => !live.includes(f));
  if (parked.length) {
    console.log(`  (skipping ${parked.length} unregistered file(s): ${parked.join(', ')})\n`);
  }
  return live;
}

function parseMcpToolCalls() {
  // Scan the REGISTERED *.js files in src/tools for client.METHOD calls.
  const files = registeredToolFiles();
  const calls = new Map(); // key = "METHOD path", value = Set of filenames
  const loosePaths = new Map(); // key = path (method-agnostic), value = Set of filenames

  // Strict: client.METHOD(literal) — captures both method and path.
  const reTemplate = /client\.(post|get|delete|put|patch|postMultipart|putMultipart)\(\s*`([^`]+)`/g;
  const rePlain = /client\.(post|get|delete|put|patch|postMultipart|putMultipart)\(\s*(['"])([^'"]+)\2/g;

  // Loose: any string or template literal starting with /v1/ ANYWHERE in the
  // file. Catches cases where the path is assigned to a variable first
  // (e.g. `const path = '/v1/models'; client.get(path)`) or passed as an
  // option to a helper (e.g. `pollUntilDone(..., { statusUrl: '/v1/...' })`).
  const reLoosePlain = /(['"])(\/v1\/[^'"]*)\1/g;
  const reLooseTemplate = /`(\/v1\/[^`]*)`/g;

  for (const f of files) {
    const src = fs.readFileSync(path.join(MCP_TOOLS_DIR, f), 'utf8');

    // Strict pass
    let m;
    reTemplate.lastIndex = 0;
    while ((m = reTemplate.exec(src)) !== null) {
      const method = normalizeMethod(m[1]);
      const p = normalizeTemplatePath(m[2]);
      addCall(calls, `${method} ${p}`, f);
    }
    rePlain.lastIndex = 0;
    while ((m = rePlain.exec(src)) !== null) {
      const method = normalizeMethod(m[1]);
      const p = normalizePath(m[3]);
      addCall(calls, `${method} ${p}`, f);
    }

    // Loose pass
    reLoosePlain.lastIndex = 0;
    while ((m = reLoosePlain.exec(src)) !== null) {
      const p = normalizePath(m[2]);
      if (!loosePaths.has(p)) loosePaths.set(p, new Set());
      loosePaths.get(p).add(f);
    }
    reLooseTemplate.lastIndex = 0;
    while ((m = reLooseTemplate.exec(src)) !== null) {
      const p = normalizeTemplatePath(m[1]);
      if (!loosePaths.has(p)) loosePaths.set(p, new Set());
      loosePaths.get(p).add(f);
    }
  }
  return { calls, loosePaths };
}

// ────────────────────────────────────────────────────────────────────────────

console.log('Parity check: kolbo-mcp tools vs kolbo-api SDK routes\n');

const sdkSrc = readFileOrBail(SDK_INDEX);
const sdkRoutes = parseSdkRoutes(sdkSrc);
// Flow is mounted as a shared subrouter rather than repeated SDK handlers.
// Verify the mount exists, and keep API location configurable through KOLBO_API_PATH.
if (/router\.use\(['"]\/flows['"],\s*require\(['"]\.\.\/flowControl['"]\)/.test(sdkSrc)) {
  const source = readFileOrBail(path.join(KOLBO_API, 'src', 'modules', 'flowControl', 'index.js'));
  for (const route of parseExtraModuleRoutes(source, '/v1/flows')) sdkRoutes.add(route);
}

// Extra modules contribute routes for the STALE check only (so MCP calls
// into /credit-usage and /v1/artifact aren't flagged as targeting nonexistent
// endpoints) — but NOT for the GAP check, because most of those modules'
// routes are admin / internal and aren't meant to surface as MCP tools.
// Missing extra files warn but don't fatal — better to over-report stale
// MCP calls than to silently skip the whole check on a layout change.
const auxSdkRoutes = new Set();
for (const { file, mountPath } of EXTRA_ROUTE_SOURCES) {
  if (!fs.existsSync(file)) {
    console.warn(`WARN: extra route source missing, skipping: ${file}`);
    continue;
  }
  const extraSrc = fs.readFileSync(file, 'utf8');
  for (const route of parseExtraModuleRoutes(extraSrc, mountPath)) {
    auxSdkRoutes.add(route);
  }
}

const { calls: mcpCalls, loosePaths: mcpLoosePaths } = parseMcpToolCalls();

// Routes the SDK exposes but MCP never references
const missingInMcp = [];
for (const route of sdkRoutes) {
  const [, routePath] = route.split(' ', 2);
  if (!mcpCalls.has(route) && !mcpLoosePaths.has(routePath) && !KNOWN_GAPS.has(route)
      && !aliasGroupSatisfied(route, mcpCalls, mcpLoosePaths)) {
    missingInMcp.push(route);
  }
}

// Routes the MCP calls via client.METHOD but neither the core SDK module
// nor any aux module exposes (truly stale references).
const missingInSdk = [];
for (const [route, files] of mcpCalls) {
  if (!sdkRoutes.has(route) && !auxSdkRoutes.has(route) && !KNOWN_STALE.has(route)) {
    missingInSdk.push({ route, files: [...files] });
  }
}

const totalSdk = sdkRoutes.size;
const totalMcp = mcpCalls.size;
console.log(`  SDK routes in kolbo-api:           ${totalSdk}`);
console.log(`  MCP strict client.METHOD calls:    ${totalMcp}`);
console.log(`  MCP loose /v1/ path references:    ${mcpLoosePaths.size}`);
console.log('');

let failed = false;

if (missingInMcp.length > 0) {
  failed = true;
  console.log(`GAP: ${missingInMcp.length} SDK route(s) have no matching MCP tool:`);
  for (const r of missingInMcp.sort()) {
    console.log(`  - ${r}`);
  }
  console.log('  Add a matching MCP tool in src/tools/*.js. See CLAUDE.md "Adding a New Tool".');
  console.log('');
} else {
  console.log('OK: every SDK route has a matching MCP tool.');
}

if (missingInSdk.length > 0) {
  failed = true;
  console.log(`\nSTALE: ${missingInSdk.length} MCP tool call(s) target SDK routes that don't exist:`);
  for (const { route, files } of missingInSdk.sort((a, b) => a.route.localeCompare(b.route))) {
    console.log(`  - ${route}  (called from: ${files.join(', ')})`);
  }
  console.log('  The SDK route may have been renamed/removed. Update the MCP tool to match.');
  console.log('');
}

if (failed) {
  console.log('\nParity check FAILED.');
  process.exit(1);
} else {
  console.log('\nParity check passed.');
}

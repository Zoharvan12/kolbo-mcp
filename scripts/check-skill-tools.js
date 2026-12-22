#!/usr/bin/env node
/**
 * check-skill-tools.js — the skill tree is what teaches the LLM which tools to
 * call. If it names a tool that isn't registered, the agent calls it and the
 * user sees "tool not found" — the single worst first-run experience, and one
 * that no amount of testing the SERVER catches, because the server is fine.
 *
 * Two directions, both real failures:
 *   PHANTOM  — skill names a tool the server does not register (agent breaks)
 *   UNTAUGHT — a tool in tool-contract.json the skill never names (dead feature)
 *
 * It also reads every shipped file of skill/ and skills/ (textProblems): both are
 * public on npm, so private text and dead pointers reach every customer's Kobi.
 *
 * Usage: node scripts/check-skill-tools.js [--skill <dir>] [--apps <dir>]
 * Exit 1 on any of them. UNTAUGHT warned only until 2026-12-21, when 138 of 434 tools
 * (Social Planner, Kolbo Meetings, booking, Avatar Studio...) had no guide and
 * Kobi could not route to them. Every tool now needs its exact name in backticks
 * somewhere in the skill; a family pattern like `bulk_*_media` does not count.
 * A renamed tool (RENAMED_TOOLS in src/index.js) counts once its new name is named.
 *
 * skill/ is generated from kolbo-code packages/opencode/skills/kolbo/. So a new
 * tool ships as: merge its code here WITHOUT a version bump, then its guide in
 * kolbo-code; that sync runs this check before it tags and publishes both. Not in
 * PR CI on purpose: a tool's own PR here cannot carry its guide. The text rules are
 * here and not in check-skill-bundle.js for the same reason: that one runs in PR CI,
 * where nobody can fix skill/ by hand.
 */

const fs = require('fs');
const path = require('path');

const PKG_ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const dirArg = (flag, fallback) => {
  const i = argv.indexOf(flag);
  return i >= 0 && argv[i + 1] ? path.resolve(argv[i + 1]) : path.join(PKG_ROOT, fallback);
};
const SKILL_DIR = dirArg('--skill', 'skill');
const APPS_DIR = dirArg('--apps', 'skills');

// Tools the skill may legitimately name without the server registering them.
// workflows/davinci-resolve.md pairs Kolbo with Blackmagic's own DaVinci Resolve
// MCP server, so it names that server's tools on purpose.
const ALLOWED_PHANTOMS = new Set([
  'get_resolve_status', 'get_whats_new', 'search_scripting_api', 'get_scripting_api',
  'get_scripting_docs', 'generate_lut', 'update_dctl', 'list_luts', 'list_dctls',
]);

// Registered tools that don't need a skill mention — internal/self-evident.
const UNTAUGHT_OK = new Set([]);

// Backticked snake_case identifiers that are RESPONSE fields, not tools. Args
// and enum values are harvested from the schemas automatically; response shapes
// can't be introspected, so they live here.
const NOT_TOOLS = new Set([
  'upload_url',   // field on create_upload_ticket's response
  'share_token',  // field on publish_html_artifact's response
  'session_id',   // returned by generation tools
  'generation_id',
  'deployment_url',
  'trim_start_seconds', // nested operation field of adobe_edit_composition / davinci_edit_timeline
]);

// Text that means something only on the owner's computer. Kept in step with "shipped
// guides carry no private paths..." in kolbo-code packages/opencode/test/skill/kolbo-bundled.test.ts.
const PRIVATE_TEXT = [
  // Generic examples stay legal: C:\media, C:\Users\..., /Users/you. jesse wrote the upstream superpowers skills.
  ['private path', /\b[D-Z]:[\\/]+\w[^\s"'`]*|[\\/]Users[\\/]+(?!(?:you|name|path|jesse)\b)\w+|\b_shared\//g],
  ['private computer', /\bZohar['’]s\s+(?:\w+\s+)?(?:PC|Mac|MacBook|computer)\b/g],
  ['24-character id', /\b[0-9a-f]{24}\b/g],
  ['skill that does not ship', /\b(?:production-director|video-qc)\b/g],
];

// Kobi's skill list shows the first 400 characters of a description, so what users say must be in there.
const LIST_WORDS = {
  kolbo: ['film', 'ad', 'avatar', 'client review', 'social post', 'meeting'],
  'video-production': ['cut', 'silences', 'shorts', 'captions', 'Premiere', 'DaVinci'],
};

// Kobi cuts a loaded skill at 50 KB; kolbo-code validate-skill.yml has the same limit.
const MAX_SKILL_BYTES = 48 * 1024;

function descriptionHead(file) {
  const head = fs.readFileSync(file, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const text = head && head[1].match(/^description:[ \t]*(?:[|>][+-]?)?(.*(?:\r?\n[ \t]+.*)*)/m);
  return text ? text[1].replace(/\s+/g, ' ').trim().slice(0, 400) : '';
}

function textProblems({ skillDir, appsDir, tools }) {
  const problems = [];
  const shipped = new Set(['kolbo', ...(fs.existsSync(appsDir) ? fs.readdirSync(appsDir) : [])]);
  const files = new Set([...walk(skillDir, [], ''), ...walk(appsDir, [], '')]);

  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    if (src.includes('\0')) continue; // binary
    const add = (index, what) => problems.push(
      `${path.relative(PKG_ROOT, file)}:${src.slice(0, index).split('\n').length}  ${what}`);

    for (const [what, re] of PRIVATE_TEXT) {
      for (const m of src.matchAll(re)) add(m.index, `${what}: ${m[0]}`);
    }
    // `some-name` skill, or skill `some-name`
    for (const m of src.matchAll(/`([a-z0-9]+(?:-[a-z0-9]+)+)`\**\s+skill\b|\bskill\s+`([a-z0-9]+(?:-[a-z0-9]+)+)`/g)) {
      const name = m[1] || m[2];
      if (!shipped.has(name)) add(m.index, `skill that does not ship: ${name}`);
    }
    // "Not released yet" in the same bullet, table row or paragraph as a tool this server registers.
    for (const m of src.matchAll(/\bnot\s+(?:yet\s+)?released\b/gi)) {
      const before = src.slice(0, m.index).split(/\n\s*(?:\n|[-*|]\s|\d+\.\s)/).pop();
      const after = src.slice(m.index).split(/\n\s*(?:\n|[-*|]\s|\d+\.\s)/)[0];
      const tool = [...(before + after).matchAll(/`([a-z0-9_]+)`/g)].map(t => t[1]).find(t => tools.has(t));
      if (tool) add(m.index, `"${m[0]}" beside ${tool}, which is registered`);
    }
  }

  const core = path.join(skillDir, 'SKILL.md');
  const size = Buffer.byteLength(fs.readFileSync(core));
  if (size > MAX_SKILL_BYTES) {
    problems.push(`SKILL.md is ${size} bytes, over ${MAX_SKILL_BYTES}: Kobi loses the end of it. Move detail into references/.`);
  }
  for (const [name, words] of Object.entries(LIST_WORDS)) {
    const file = name === 'kolbo' ? core : path.join(appsDir, name, 'SKILL.md');
    if (!fs.existsSync(file)) continue;
    const head = descriptionHead(file);
    const absent = words.filter(w => !new RegExp(`\\b${w}\\b`, 'i').test(head));
    if (absent.length) problems.push(`${name}: the first 400 characters of its description do not say ${absent.join(', ')}`);
  }
  return problems;
}

function inspectServer() {
  process.env.KOLBO_API_KEY = process.env.KOLBO_API_KEY || 'check-skill-dummy';
  const { createServer } = require(path.join(PKG_ROOT, 'src', 'index.js'));
  const reg = createServer()._registeredTools || {};
  const listed = Object.keys(reg);
  // Renamed tools stay callable as non-enumerable aliases of the new registration.
  const renamedTo = new Map();
  for (const name of Object.getOwnPropertyNames(reg)) {
    if (reg.propertyIsEnumerable(name)) continue;
    const target = listed.find(t => reg[t] === reg[name]);
    if (target) renamedTo.set(name, target);
  }
  // Arg names share the snake_case shape of tool names (`media_urls`,
  // `upload_url`), so name-shape alone can't tell them apart. Harvest the real
  // arg names off the schemas and exclude them — precise, and self-maintaining
  // as tools change.
  const args = new Set();
  for (const tool of Object.values(reg)) {
    const shape = tool.inputSchema && tool.inputSchema.shape;
    if (!shape) continue;
    for (const [k, v] of Object.entries(shape)) {
      args.add(k);
      // Enum VALUES look exactly like tool names too — `remove_background` is an
      // video_tools operation, not a tool. Unwrap optional/default/array
      // wrappers to reach the underlying enum.
      let node = v;
      for (let depth = 0; node && node._def && depth < 6; depth++) {
        const d = node._def;
        // zod 4: enum values live on `.options`, arrays wrap in `_def.element`,
        // and `_def.type` is the kind string, not the inner schema.
        if (Array.isArray(node.options)) { for (const val of node.options) args.add(String(val)); break; }
        node = d.innerType || d.element || d.schema || null;
      }
    }
  }
  return { tools: new Set(listed), renamedTo, args };
}

function walk(dir, out = [], ext = '.md') {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out, ext);
    else if (entry.name.endsWith(ext)) out.push(p);
  }
  return out;
}

function main() {
  if (!fs.existsSync(SKILL_DIR)) {
    console.log(`No skill tree at ${SKILL_DIR} — nothing to check.`);
    process.exit(0);
  }

  const { tools: registered, renamedTo, args: argNames } = inspectServer();
  const files = walk(SKILL_DIR);

  // Only trust backticked identifiers — prose mentions a tool's name loosely
  // ("the generate tools"), and matching those produces noise, not findings.
  // A trailing _* is a documented family (e.g. `bulk_*_media`), expand to a test.
  const mentions = new Map(); // tool -> Set(file)
  const reTick = /`([a-z][a-z0-9_]*(?:_\*)?[a-z0-9_*]*)`/g;

  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    let m;
    while ((m = reTick.exec(src)) !== null) {
      const name = m[1];
      // Heuristic: tool names are snake_case with at least one underscore, and
      // are not obviously an arg (args appear as `project_id`, `aspect_ratio`).
      if (!name.includes('_')) continue;
      if (!mentions.has(name)) mentions.set(name, new Set());
      mentions.get(name).add(path.relative(SKILL_DIR, file));
    }
  }

  // A mention is a TOOL reference if it matches a registered tool, or if it
  // looks like a tool family/verb-led name that no registered tool satisfies.
  const VERBS = /^(list|get|create|update|delete|generate|edit|search|browse|import|upload|move|share|unshare|publish|analyze|transcribe|check|clone|trim|favorite|unfavorite|archive|unarchive|activate|deactivate|add|remove|bulk|restore|permanently|regenerate|chat|acquire|media|app|shorts|resolve)_/;

  const phantoms = [];
  for (const [name, where] of mentions) {
    if (registered.has(name)) continue;
    if (ALLOWED_PHANTOMS.has(name)) continue;
    if (argNames.has(name) || NOT_TOOLS.has(name)) continue; // arg, enum value, or response field
    if (!VERBS.test(name)) continue;

    // Wildcard family: `bulk_*_media` / `app_builder_*` — satisfied if ANY
    // registered tool matches the pattern.
    if (name.includes('*')) {
      const re = new RegExp('^' + name.split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
      if ([...registered].some(t => re.test(t))) continue;
    }
    phantoms.push({ name, where: [...where] });
  }

  const contractPath = path.join(PKG_ROOT, 'tool-contract.json');
  const contract = fs.existsSync(contractPath) ? JSON.parse(fs.readFileSync(contractPath, 'utf8')).tools : [];
  const untaught = [...new Set([...registered, ...contract])].sort()
    .filter(t => !UNTAUGHT_OK.has(t) && !mentions.has(renamedTo.get(t) || t))
    .map(t => renamedTo.has(t) ? `${t} (renamed to ${renamedTo.get(t)})` : t);

  console.log(`Skill tree:        ${path.relative(PKG_ROOT, SKILL_DIR) || SKILL_DIR}`);
  console.log(`Markdown files:    ${files.length}`);
  console.log(`Registered tools:  ${registered.size} (+${renamedTo.size} renamed)\n`);

  if (phantoms.length) {
    console.log(`\x1b[31mPHANTOM — skill names ${phantoms.length} tool(s) the server does NOT register:\x1b[0m`);
    for (const p of phantoms) console.log(`  ✗ ${p.name}  (in: ${p.where.join(', ')})`);
    console.log('\n  The agent will call these and get "tool not found". Remove them from the');
    console.log('  skill, or register the tool.\n');
  } else {
    console.log('\x1b[32m✓ No phantom tools — every tool the skill names is registered.\x1b[0m\n');
  }

  if (untaught.length) {
    console.log(`\x1b[31mUNTAUGHT — ${untaught.length} tool(s) named nowhere in the skill:\x1b[0m`);
    console.log('  ' + untaught.join(', '));
    console.log('\n  The agent cannot use a feature the skill never mentions. Name each one in');
    console.log('  backticks in its guide in kolbo-code packages/opencode/skills/kolbo/ (SKILL.md');
    console.log('  routing and tool rows, plus a references/workflows/ file) and merge it: the sync');
    console.log('  mirrors it here and releases. Never edit skill/ here by hand.\n');
  } else {
    console.log('\x1b[32m✓ Every tool is named in the skill.\x1b[0m\n');
  }

  const text = textProblems({ skillDir: SKILL_DIR, appsDir: APPS_DIR, tools: new Set([...registered, ...renamedTo.keys()]) });
  if (text.length) {
    console.log(`\x1b[31mTEXT — ${text.length} line(s) that must not ship:\x1b[0m`);
    for (const t of text) console.log(`  ✗ ${t}`);
    console.log('\n  Fix them in kolbo-code packages/opencode/skills/ and merge it: the sync mirrors');
    console.log('  them here. Never edit skill/ or skills/ here by hand.\n');
  } else {
    console.log('\x1b[32m✓ No private text or dead pointers, and the skill loads whole.\x1b[0m\n');
  }

  process.exit(phantoms.length || untaught.length || text.length ? 1 : 0);
}

if (require.main === module) main();

module.exports = { textProblems };

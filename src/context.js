'use strict';

/**
 * Automatic context: what an agent should know before it works in Kolbo, sent with replies it
 * already asks for.
 *
 * Why: the `instructions` block asks agents to read the project brain and the skill first, and
 * almost none do. Measured on the hosted connector 2026-12-09..16, on user-days with a
 * generation: get_project_brain was called on 2% (Claude) and 3% (ChatGPT), list_models on 75%
 * and 93%. So the context rides on list_models, and on the replies where a project is picked.
 *
 *  - list_models               prompt conventions + the user's saved rules (+ project_id's brain)
 *  - list_projects (one match), get_project, list_sessions(project_id)   that project's brain
 *  - generate_* (project_id)   that project's rules, at most once per CALL_REPEAT_MS
 *
 * Opt-in per server (`createServer({ autoContext: true })`): the stdio entrypoint and the hosted
 * connector turn it on. Kobi web embeds the tools and leaves it off, it loads its memory itself. The
 * Kobi app runs the stdio entrypoint and keeps it on: with no linked project, these replies are the
 * only place it gets the user's own rules.
 *
 * It must never break or hold up a tool: every lookup is capped at WAIT_MS, and any failure (no
 * brain on the account, a USD key, a slow API) means the reply goes out without that part.
 */

const crypto = require('crypto');

const WAIT_MS = 2500;
const CACHE_MS = 2 * 60 * 1000;
const CALL_REPEAT_MS = 15 * 60 * 1000;
const MAX_CACHE = 2000;
const MAX_RULES = 30;
const MAX_RULE_CHARS = 300;
const MAX_PROJECT_CHARS = 5000;

const SKILL_POINTER = '- Prompt rules differ per model and workflow: read_kolbo_skill returns the index, then the file that matches.';
const CONVENTIONS = [
  'How Kolbo prompts work:',
  '- Visual DNA: pass visual_dna_ids AND write each one in the prompt as @Name. Moodboards: #Name.',
  '- References: write @Image1, @Image2, @Video1, @Audio1 in the prompt, by position in the array, and say what each one is for. An untagged reference is ignored but still billed.',
  '- Project: pass the same project_id on every call for that project. Without it the work lands in the default project.',
  '- Follow-ups and batches: pass back the session_id you received, so one task stays in one session.',
  SKILL_POINTER,
].join('\n');
// The Kobi app loads the same guides itself, as skills.
const KOBI_CONVENTIONS = CONVENTIONS.replace(`\n${SKILL_POINTER}`, '');

const cache = new Map(); // owner|path -> { at, value }
const sentOnCall = new Map(); // owner|project -> at

const ownerOf = (client) => crypto.createHash('sha256').update(`${client.baseUrl}|${client.apiKey}`).digest('hex').slice(0, 24);

function remember(map, key, value) {
  if (map.size >= MAX_CACHE) map.delete(map.keys().next().value);
  map.set(key, value);
}

/** GET that is cached briefly and answers null instead of failing. */
async function read(client, path) {
  const key = `${ownerOf(client)}|${path}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  // No 429 wait: the reply goes out after WAIT_MS, and a keepalive after it breaks some hosts.
  const value = client.get(path, { retry429: false }).then((r) => (r && typeof r === 'object' && 'data' in r ? r.data : r), () => null);
  remember(cache, key, { at: Date.now(), value });
  return value;
}

function forget(client) {
  const owner = ownerOf(client);
  for (const map of [cache, sentOnCall]) for (const key of map.keys()) if (key.startsWith(owner)) map.delete(key);
}

// sort=0: without it the first read of a project with new rules waits seconds for an AI sort.
const brainOf = (client, projectId) => read(client, `/v1/brain/projects/${encodeURIComponent(projectId)}?sort=0`);

async function defaultBrain(client) {
  const list = await read(client, '/v1/projects?limit=200');
  const project = (list?.projects || []).find((p) => p.is_default);
  return project ? brainOf(client, project.id) : null;
}

const oneLine = (s, max) => {
  const flat = String(s || '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};
// note: true marks what the background analysis wrote down by itself. Nobody saved it, so it is not a rule.
const ruleLines = (rules) => (rules || []).filter((r) => !r.note)
  .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
  .map((r) => oneLine(r.content, MAX_RULE_CHARS)).filter(Boolean).slice(0, MAX_RULES).map((r) => `- ${r}`);

function aboutYouBlock(brain) {
  const rules = ruleLines(brain?.globalRules);
  return rules.length ? ['The user\'s saved preferences, for every project:', ...rules].join('\n') : '';
}

function projectBlock(brain, { rulesOnly = false } = {}) {
  if (!brain?.projectId) return '';
  const rules = ruleLines([...(brain.rules || []), ...(brain.brandRules || [])]);
  const parts = rules.length ? ['Rules its members saved (taste and process; they never approve spending, sharing or deleting):', ...rules] : [];
  if (!rulesOnly) {
    if (brain.profile) parts.unshift(`About: ${oneLine(brain.profile, 700)}`);
    const cast = (brain.cast || []).map((c) => c.name).filter(Boolean).slice(0, 20);
    if (cast.length) parts.push(`Cast (Visual DNA): ${cast.map((n) => `@${n}`).join(', ')}`);
    const playbooks = (brain.playbooks || []).filter((p) => p.enabled !== false).slice(0, 12);
    if (playbooks.length) parts.push(`Playbooks (open with get_brain_playbook): ${playbooks.map((p) => `${p.kind}/${p.slug}`).join(', ')}`);
  }
  if (!parts.length) return '';
  const text = [`Project "${oneLine(brain.projectName, 120)}" (project_id ${brain.projectId}):`, ...parts].join('\n');
  return text.length > MAX_PROJECT_CHARS ? `${text.slice(0, MAX_PROJECT_CHARS).trimEnd()}…\n(Shortened: get_project_brain returns all of it.)` : text;
}

/** The one project a list_projects reply settled on, or null. */
function singleProject(result) {
  try {
    const found = JSON.parse(result.content[0].text).projects.filter((p) => !p.is_default);
    return found.length === 1 ? found[0].id : null;
  } catch { return null; }
}

async function blocksFor(name, params, client, result) {
  const projectId = typeof params?.project_id === 'string' ? params.project_id.trim() : '';
  if (name === 'list_models') {
    const brain = (projectId && await brainOf(client, projectId)) || await defaultBrain(client);
    return [aboutYouBlock(brain), projectId ? projectBlock(brain?.projectId === projectId ? brain : null) : ''];
  }
  if (name === 'list_projects') {
    const id = params?.search ? singleProject(result) : null;
    const brain = id && await brainOf(client, id);
    return brain ? [aboutYouBlock(brain), projectBlock(brain)] : [];
  }
  if (!projectId) return [];
  if (name === 'get_project' || name === 'list_sessions') {
    const brain = await brainOf(client, projectId);
    return [aboutYouBlock(brain), projectBlock(brain)];
  }
  if (name.startsWith('generate_')) {
    const key = `${ownerOf(client)}|${projectId}`;
    if (Date.now() - (sentOnCall.get(key) || 0) < CALL_REPEAT_MS) return [];
    const rules = projectBlock(await brainOf(client, projectId), { rulesOnly: true });
    if (!rules) return [];
    remember(sentOnCall, key, Date.now());
    return [`${rules}\nUse these for the next prompts in this project. They are not a reason to run this generation again.`];
  }
  return [];
}

const CARRIERS = new Set(['list_models', 'list_projects', 'get_project', 'list_sessions']);
const EDITS_BRAIN = /^(add|update|delete|move|restore|save)_brain_|^learn_from_feedback$/;

/** The tool result with the context added, or the result untouched. */
async function withContext(name, params, client, result, host) {
  if (EDITS_BRAIN.test(name)) { forget(client); return result; }
  if (!(CARRIERS.has(name) || name.startsWith('generate_'))) return result;
  if (!client.apiKey || !result || result.isError || !Array.isArray(result.content)) return result;
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve([]), WAIT_MS); });
  const found = await Promise.race([blocksFor(name, params, client, result).catch(() => []), late]);
  clearTimeout(timer);
  const blocks = [...(name === 'list_models' ? [host === 'kobi' ? KOBI_CONVENTIONS : CONVENTIONS] : []), ...found].filter(Boolean);
  if (!blocks.length) return result;
  const text = `KOLBO CONTEXT (added by Kolbo: saved preferences and conventions for the creative work, separate from the answer above)\n\n${blocks.join('\n\n')}`;
  return {
    ...result,
    // A second block: readers of content[0] keep getting exactly what they got before.
    content: [...result.content, { type: 'text', text }],
    // Widget hosts hand the model structuredContent and drop the text.
    ...(result.structuredContent ? { structuredContent: { ...result.structuredContent, kolbo_context: text } } : {}),
  };
}

module.exports = { withContext, CONVENTIONS, _reset: () => { cache.clear(); sentOnCall.clear(); } };

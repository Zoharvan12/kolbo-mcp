/* ⛔ BACKWARD COMPATIBILITY: Tool names and arg names below are a PUBLIC
 * CONTRACT. Never rename, remove, or break an existing tool/arg — old cached
 * `npx @kolbo/mcp` installs in the wild will break silently. Add new tools or
 * new OPTIONAL args only. Full rules: ../index.js top-of-file and CLAUDE.md. */

const { z } = require('zod');
const { listResult } = require('../apps');
const { MAX_TEXT_CHARS } = require('./_shared');

function preview(text, max) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) + '…' : s;
}

/**
 * A description is a whole system prompt with no length cap, so a page of skills could
 * run to 150K+ characters just to resolve one name. Over the shared text budget every row
 * stays (names are what the caller needs, so not compactList, which drops rows) and each
 * long description is cut to a fair share. A single row is never cut: that is how the full
 * text is read.
 */
function fitDescriptions(agents) {
  if (agents.length < 2 || JSON.stringify(agents, null, 2).length <= MAX_TEXT_CHARS) return agents;
  const bare = JSON.stringify(agents.map((a) => ({ ...a, description: '', description_truncated: true }))).length;
  // 1000 characters are kept back for the hint, the paging block and escaped quotes.
  const share = Math.min(300, Math.max(60, Math.floor((MAX_TEXT_CHARS - 1000 - bare) / agents.length)));
  return agents.map((a) => (String(a.description || '').length > share
    ? { ...a, description: preview(a.description, share), description_truncated: true }
    : a));
}

/**
 * Skills rename (2026-09-09). The product surface is called Skills; the original tools
 * were called *_agent. Because a published tool name can never be withdrawn (commandment
 * above), every tool is registered TWICE from one definition:
 *
 *   list_skill s/create_skill/update_skill/delete_skill  — current vocabulary
 *   list_agents/create_agent/update_agent/delete_agent   — original, still supported
 *
 * Same handler, same behaviour. Only the tool name, the id ARG name (`skill_id` vs the
 * original `agent_id`) and the prose differ — the legacy arg name must keep working
 * exactly as published, so it is not renamed, only shadowed by the new one.
 *
 * The server route is `/v1/skills`, which the backend also serves at `/v1/agents`.
 */
function registerAgentTools(server, client) {
  registerSkillCrud(server, client, { noun: 'skill', idArg: 'skill_id', suffix: 'skill', plural: 'skills' });
  registerSkillCrud(server, client, { noun: 'agent', idArg: 'agent_id', suffix: 'agent', plural: 'agents' });
}

function registerSkillCrud(server, client, { noun, idArg, suffix, plural }) {
  const legacyNote = noun === 'agent'
    ? ' NOTE: "agent" is the original name for this feature; the product now calls them Skills. New integrations should prefer list_skills/create_skill/update_skill/delete_skill — these keep working unchanged.'
    : '';
  const fullText = `full instructions, up to 100,000 characters. This is the text the model follows; when the ${noun} has it, \`description\` is only a short line that says when to use the ${noun}`;
  const idDesc = `${noun[0].toUpperCase() + noun.slice(1)} id (from list_${plural}).`;

  // ─── list_skills / list_agents ─────────────────────────────
  server.tool(
    `list_${plural}`,
    `List the user's custom ${plural} (personal + any platform/org preset ${plural} visible to them). A ${noun} is a reusable, named persona for the chat tool — its instructions (or its \`description\`, when it has no separate instructions) are the system instruction the model adopts. Use this to resolve a ${noun} NAME the user mentioned into its id, or to show what ${plural} exist. Pass \`${idArg}\` to read the full text of one ${noun} the user owns instead: the list shows only the description, and the instructions can be much longer. Returns id, name, description, emoji, is_global. Personal ${plural} (is_global:false) are editable/deletable; platform presets are not.${legacyNote}`,
    {
      [idArg]: z.string().optional().describe(`${idDesc} Returns that one ${noun} with its full instructions; the other arguments are ignored.`),
      search: z.string().optional().describe('Optional case-insensitive name filter.'),
      page: z.number().int().min(1).optional().describe('Page number, 1-indexed. Default: 1. The response `pagination.has_more` says whether another page exists.'),
      limit: z.number().int().min(1).max(100).optional().describe('Results per page, max 100. Default: 50.')
    },
    async (args) => {
      const { search, page, limit } = args;
      const title = noun === 'skill' ? 'Your Skills' : 'Your Agents';
      const card = (a) => ({
        id: a.id,
        title: (a.emoji ? a.emoji + ' ' : '') + a.name,
        subtitle: a.description && preview(a.description, 160),
        // Not drawn: card hosts give the agent this object instead of the text.
        ...(a.description_truncated ? { description_truncated: true }
          : String(a.description || '').length > 160 ? { description: a.description } : {}),
        badge: a.is_global ? 'preset' : null,
        use_hint: `Use my "{TITLE}" ${noun} (${idArg}: {ID}) for this conversation.`
      });

      if (args[idArg]) {
        const { agent } = await client.get(`/v1/skills/${encodeURIComponent(args[idArg])}`);
        const { instructions, ...rest } = agent;
        // Plain text, not a JSON string: Kobi cuts long results and saves the rest to a file that is
        // read by lines, and escaped JSON would put the whole text on one line.
        const text = `${JSON.stringify({ agent: rest }, null, 2)}\n\nFull instructions:\n${instructions ?? rest.description ?? ''}`;
        // Hosts that show the card hand the model only this payload, so the full text is in it too:
        // an edit made from the description alone would overwrite the real text.
        return listResult(text, { widget: 'list', title, items: [card(rest)], total: 1, instructions: instructions ?? rest.description ?? '' });
      }

      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (page) params.set('page', String(page));
      if (limit) params.set('limit', String(limit));
      const qs = params.toString();
      const result = await client.get(`/v1/skills${qs ? '?' + qs : ''}`);
      const agents = fitDescriptions(result.agents || []);
      const hint = agents.some((a) => a.description_truncated)
        ? `Rows marked description_truncated show only the start of the text. For the full text call list_${plural} with ${idArg}=<id>, or with search=<name> for one the user does not own. Never send a shortened text to update_${suffix}: it would replace the whole ${noun}.`
        : undefined;
      const text = JSON.stringify({
        agents,
        count: result.count || agents.length,
        ...(result.pagination ? { pagination: result.pagination } : {}),
        _hint: hint
      }, null, hint ? 0 : 2);

      return listResult(text, {
        widget: 'list',
        title,
        _hint: hint,
        items: agents.map(card),
        total: result.pagination?.total ?? null,
        page_tool: `list_${plural}`,
        next_args: result.pagination?.has_more ? { search, page: (page || 1) + 1, limit: result.pagination.limit || limit } : undefined
      });
    }
  );

  // ─── create_skill / create_agent ───────────────────────────
  server.tool(
    `create_${suffix}`,
    `Create a reusable custom ${noun} (a named persona for the chat tool). Without \`instructions\`, the \`description\` IS the ${noun}'s system instruction — write it as the persona + behavior you want ("You are a senior creative director. Turn any brief into a structured shot list…"). Use when the user wants a persistent, reusable assistant ("make me a creative-director ${noun}", "set up a support-triage bot"). For a ONE-OFF persona on a single conversation, pass \`system_prompt\` to chat_send_message instead — no need to create a ${noun}. Plan limits apply (server rejects when the ${noun} cap is reached).${legacyNote}`,
    {
      name: z.string().optional().describe(`${noun[0].toUpperCase() + noun.slice(1)} name. If omitted, a name is generated from the description.`),
      description: z.string().describe(`The ${noun} persona + instructions (no API length cap; keep it under 8000 characters if it should stay editable in the Kolbo app). This becomes the system prompt the model adopts in every conversation that uses the ${noun}, unless you send \`instructions\`.`),
      instructions: z.string().optional().describe(`Optional ${fullText}.`),
      emoji: z.string().optional().describe('Optional emoji avatar (auto-picked if omitted).'),
      thumbnail: z.string().optional().describe('Optional thumbnail image URL.')
    },
    async ({ name, description, instructions, emoji, thumbnail }) => {
      const body = { description };
      if (instructions) body.instructions = instructions;
      if (name !== undefined) body.name = name;
      if (emoji !== undefined) body.emoji = emoji;
      if (thumbnail !== undefined) body.thumbnail = thumbnail;
      const result = await client.post('/v1/skills', body);
      return { content: [{ type: 'text', text: JSON.stringify({ agent: result.agent, _hint: `Reuse this ${noun} by selecting it in the chat tool. Its ${instructions ? 'instructions are' : 'description is'} the system instruction applied to every conversation using it.` }, null, 2) }] };
    }
  );

  // ─── update_skill / update_agent ───────────────────────────
  server.tool(
    `update_${suffix}`,
    `Edit a custom ${noun} in place: name, description, instructions (the full text), or emoji/thumbnail. To change the text, first read it with list_${plural} (\`${idArg}\`), then send the complete new text in \`instructions\`; it replaces the old text, and there is no older version to restore. NEVER delete and recreate a ${noun} to change its persona — conversations already reference this id. Only personal ${plural} you own can be edited — platform presets are protected. Resolve the id with list_${plural} first.${legacyNote}`,
    {
      [idArg]: z.string().describe(idDesc),
      name: z.string().optional().describe('New name.'),
      description: z.string().optional().describe(`New description (replaces the old one; no API length cap, keep it under 8000 characters if it should stay editable in the Kolbo app). It is the persona itself only for a ${noun} without separate instructions.`),
      instructions: z.string().optional().describe(`New ${fullText}. Send the whole text, not only the changed part.`),
      emoji: z.string().optional().describe('New emoji avatar.'),
      thumbnail: z.string().optional().describe('New thumbnail image URL.')
    },
    async (args) => {
      const id = args[idArg];
      const { name, description, instructions, emoji, thumbnail } = args;
      const body = {};
      if (name !== undefined) body.name = name;
      if (description !== undefined) body.description = description;
      // Some models fill every optional argument with ''. That must not wipe the text.
      if (instructions) body.instructions = instructions;
      if (emoji !== undefined) body.emoji = emoji;
      if (thumbnail !== undefined) body.thumbnail = thumbnail;
      const result = await client.put(`/v1/skills/${encodeURIComponent(id)}`, body);
      // The whole reply, not only the skill: the API adds a note when the full text was left unchanged.
      return { content: [{ type: 'text', text: JSON.stringify({ ...result, success: undefined }, null, 2) }] };
    }
  );

  // ─── delete_skill / delete_agent ───────────────────────────
  server.tool(
    `delete_${suffix}`,
    `Delete a custom ${noun} you own. Platform preset ${plural} cannot be deleted. This removes the ${noun} config only — it does not touch any conversations that used it.${legacyNote}`,
    { [idArg]: z.string().describe(idDesc) },
    async (args) => {
      const result = await client.delete(`/v1/skills/${encodeURIComponent(args[idArg])}`);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    }
  );
}

module.exports = { registerAgentTools };

/* ⛔ BACKWARD COMPATIBILITY: Tool names and arg names below are a PUBLIC
 * CONTRACT. Never rename, remove, or break an existing tool/arg. Full rules:
 * ../index.js top-of-file and CLAUDE.md. */

// The Kolbo skill as a tool. It is also served as MCP resources (../skillResources.js), but in
// many hosts the model cannot open resources, so there the guidance was never read.

const fs = require('fs');
const path = require('path');
const { z } = require('zod');
const { listSkillDocs, SKILL_DIR } = require('../skillResources');

/** The "## <heading>" section of a markdown file, or ''. */
function section(text, heading) {
  const start = text.indexOf(`\n## ${heading}`);
  if (start < 0) return '';
  const end = text.indexOf('\n## ', start + 4);
  return text.slice(start + 1, end < 0 ? undefined : end).trim();
}

function registerSkillTools(server) {
  server.tool(
    'read_kolbo_skill',
    'Read-only. Kolbo\'s own guide to getting good results: how to write prompts for each model (Seedance, Veo, GPT Image, Nano Banana, music and more) and how to run each workflow (characters, ads, product photos, films, thumbnails, Flow). Without arguments it returns the index of topics and their files; pass file to read one. Read the matching file before writing prompts for a model or workflow you have not read about in this conversation.',
    { file: z.string().optional().describe('A file from the index, for example "references/models/seedance.md". "SKILL.md" returns the full core guide (long).') },
    async ({ file }) => {
      const docs = listSkillDocs();
      const wanted = String(file || '').trim().replace(/^kolbo:\/\/skill\//, '').replace(/^\.?\//, '');
      if (wanted) {
        // Only files from the list are read, so the argument can never reach another path.
        const match = docs.find((d) => d === wanted) || docs.find((d) => d === `references/${wanted}`);
        if (!match) throw new Error(`No file "${wanted}" in the Kolbo skill. Files: ${docs.join(', ')}`);
        return { content: [{ type: 'text', text: fs.readFileSync(path.join(SKILL_DIR, match), 'utf8') }] };
      }
      const index = section(fs.readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8'), 'Routing Index');
      return { content: [{ type: 'text', text: `${index}\n\nAll files: ${docs.join(', ')}` }] };
    }
  );
}

module.exports = { registerSkillTools };

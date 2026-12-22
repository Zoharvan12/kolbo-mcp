/* ⛔ BACKWARD COMPATIBILITY: Tool names and arg names below are a PUBLIC
 * CONTRACT. Never rename, remove, or break an existing tool/arg. Full rules:
 * ../index.js top-of-file and CLAUDE.md. */

// The Kolbo skill as a tool. It is also served as MCP resources (../skillResources.js), but in
// many hosts the model cannot open resources, so there the guidance was never read.

const fs = require('fs');
const path = require('path');
const { z } = require('zod');
const { listSkillDocs, SKILL_DIR } = require('../skillResources');

/** The "## " sections of a markdown file, as { heading, text }. */
const sections = (text) => text.split(/\n(?=## )/).filter((part) => part.startsWith('## '))
  .map((part) => ({ heading: part.slice(3).split('\n')[0].trim(), text: part.trim() }));

/** Letters and digits only, so a heading matches without its emoji, dashes or backticks. */
const plain = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** One section of a file, by its heading or a part of it. */
function findSection(text, wanted) {
  const all = sections(text);
  const name = plain(wanted);
  return all.find((s) => plain(s.heading) === name) || all.find((s) => plain(s.heading).includes(name));
}

function registerSkillTools(server) {
  server.tool(
    'read_kolbo_skill',
    'Read-only. Kolbo\'s own guide to getting good results: how to write prompts for each model (Seedance, Veo, GPT Image, Nano Banana, music and more) and how to run each workflow (characters, ads, product photos, films, thumbnails, Flow). Without arguments it returns the index of topics and their files; pass file to read one, and section to read one part of it. Read the matching file before writing prompts for a model or workflow you have not read about in this conversation.',
    { file: z.string().optional().describe('A file from the index, for example "references/models/seedance.md". "SKILL.md" returns the full core guide (long): read it by section.'),
      section: z.string().optional().describe('Optional. A heading in the file, or a part of one, for example "Generation lifecycle". Returns only that section. Without file it reads SKILL.md, whose sections are listed in the index.') },
    async ({ file, section }) => {
      const docs = listSkillDocs();
      const part = plain(section);
      const wanted = String(file || (part && 'SKILL.md')).trim().replace(/^kolbo:\/\/skill\//, '').replace(/^\.?\//, '');
      if (wanted) {
        // Only files from the list are read, so the argument can never reach another path.
        const match = docs.find((d) => d === wanted) || docs.find((d) => d === `references/${wanted}`);
        if (!match) throw new Error(`No file "${wanted}" in the Kolbo skill. Files: ${docs.join(', ')}`);
        const text = fs.readFileSync(path.join(SKILL_DIR, match), 'utf8');
        if (!part) return { content: [{ type: 'text', text }] };
        const found = findSection(text, part);
        if (!found) throw new Error(`No section "${section}" in ${match}. Sections: ${sections(text).map((s) => s.heading).join(' | ')}`);
        return { content: [{ type: 'text', text: found.text }] };
      }
      const core = fs.readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8');
      return { content: [{ type: 'text', text: `${findSection(core, 'Routing Index')?.text || ''}\n\nAll files: ${docs.join(', ')}\n\nSections of SKILL.md: ${sections(core).map((s) => s.heading).join(' | ')}` }] };
    }
  );
}

module.exports = { registerSkillTools };

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { textProblems } = require('../scripts/check-skill-tools.js');

const KOLBO = 'Make a film, an ad or an avatar, a client review link, a social post or meeting notes.';
const VIDEO = 'Cut clips, remove silences, make shorts, add captions, build Premiere and DaVinci timelines.';

function check(t, { guide = '', kolbo = KOLBO, video = VIDEO, script = '' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-text-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  write('skill/SKILL.md', `---\nversion: 1.0.0\nname: kolbo\ndescription: |\n  ${kolbo}\nallowed-tools: Read\n---\n\n${guide}\n`);
  write('skills/video-production/SKILL.md', `---\nname: video-production\ndescription: >\n  ${video}\n---\n`);
  write('skills/video-production/run.py', script);
  return textProblems({
    skillDir: path.join(root, 'skill'),
    appsDir: path.join(root, 'skills'),
    tools: new Set(['change_voice']),
  });
}

test('generic examples and shipped skills pass', (t) => {
  assert.deepEqual(check(t, {
    guide: [
      'Give curl `C:/Users/...`, `C:\\media\\shot1.mp4` or `/Users/you/clip.mp4`; see https://kolbo.ai/x.',
      'Load the `video-production` skill, then the `kolbo` skill.',
      'The lock is released on commit. `change_voice` takes `audio_url`.',
      '',
      'Dark mode is not released yet.',
    ].join('\n'),
  }), []);
});

for (const [name, guide, expected] of [
  ['a work drive', 'Evidence: `G:\\Projects\\Some Job\\notes.md`', /:9 {2}private path: G:\\Projects/],
  ['a named home folder', 'Saved to /Users/someone/Documents/cut.mp4', /private path: \/Users\/someone/],
  ['the owner\'s computer', 'On Zohar\'s Windows PC, download the renders', /private computer/],
  ['a database id', 'id `0123456789abcdef01234567`', /24-character id/],
  ['a skill that is not in the bundle', 'Full recipe: the `avatar-secret-reel`\nskill.', /does not ship: avatar-secret-reel/],
  ['a stale "not released" claim', '- `change_voice`: takes `audio_url`.\n  **Not released yet**, use the app.\n- Next', /beside change_voice/],
]) {
  test(`stops the release on ${name}`, (t) => {
    const found = check(t, { guide });
    assert.equal(found.length, 1, found.join('\n'));
    assert.match(found[0], expected);
  });
}

test('reads scripts of the app skills too', (t) => {
  assert.match(check(t, { script: 'SRC = r"C:\\Users\\Someone\\a.mp4"\n' }).join('\n'), /run\.py:1 {2}private path/);
});

test('the words users say must be in the first 400 characters', (t) => {
  const found = check(t, { kolbo: 'x'.repeat(400) + ' ' + KOLBO, video: VIDEO.replace('silences', 'gaps') });
  assert.equal(found.length, 2, found.join('\n'));
  assert.match(found[0], /^kolbo: .* film, ad, avatar, client review, social post, meeting$/);
  assert.match(found[1], /^video-production: .* silences$/);
});

test('SKILL.md over 48 KB stops the release, counted in bytes', (t) => {
  assert.deepEqual(check(t, { guide: 'a'.repeat(47 * 1024) }), []);
  assert.match(check(t, { guide: 'א'.repeat(25 * 1024) }).join('\n'), /over 49152/);
});

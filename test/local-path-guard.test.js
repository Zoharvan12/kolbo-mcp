'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { isSensitiveLocalPath } = require('../src/localPathPolicy');

test('settings files that hold API keys are refused like the other credential files', () => {
  for (const p of ['C:\\Users\\u\\AppData\\Roaming\\Claude\\claude_desktop_config.json', '/Users/u/Library/Application Support/Claude/claude_desktop_config.json',
    '/home/u/.cursor/mcp.json', '/proj/.vscode/mcp.json', '/proj/.mcp.json', '/home/u/.gemini/config/mcp_config.json', '/home/u/.codex/config.toml',
    '/home/u/.claude/settings.json', '/proj/.claude/settings.local.json', 'C:/Users/u/AppData/Roaming/gcloud/credentials.db',
    'C:/Users/u/AppData/Roaming/gcloud/application_default_credentials.json', '/keys/application_default_credentials.json', 'C:/Users/u/AppData/Roaming/GitHub CLI/hosts.yml']) {
    assert.strictEqual(isSensitiveLocalPath(p), true, p);
  }
  for (const p of ['/proj/mcp.json', '/proj/config.toml', '/proj/settings.json', '/home/u/.claude/skills/kolbo/hero.png', '/home/u/.cursor/shot.png', '/proj/github-client/logo.png']) {
    assert.strictEqual(isSensitiveLocalPath(p), false, p);
  }
});

// On Windows //host/logo.png opens a network share on a host the page chose. It is also
// how a web page writes a normal web address, so an agent copies it without noticing.
const fs = require('node:fs');
const { assertNotWebAddress, assertLocalPathAllowed } = require('../src/localPathPolicy');
const { rehostLocalPaths } = require('../src/tools/local-rehost');
const { resolveToBuffer } = require('../src/tools/_shared');
const { uploadLargeFromPath } = require('../src/tools/large-upload');
const { registerMediaTools } = require('../src/tools/media');

function onPlatform(t, name) {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...real, value: name });
  t.after(() => Object.defineProperty(process, 'platform', real));
}
/** Records, and never performs, any disk access to a share path. */
function watchShares(t) {
  const hits = [];
  for (const name of ['existsSync', 'statSync', 'realpathSync', 'openSync', 'readFileSync', 'lstatSync', 'createReadStream']) {
    const real = fs[name];
    const wrap = function (p, ...rest) {
      if (typeof p !== 'string' || !/^[\\/]{2}/.test(p)) return real.call(this, p, ...rest);
      hits.push(name);
      if (name === 'existsSync') return false;
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    };
    fs[name] = Object.assign(wrap, real);
    t.after(() => { fs[name] = real; });
  }
  return hits;
}

test('Windows: a //host address is refused before the disk or the network is touched', async (t) => {
  onPlatform(t, 'win32');
  const hits = watchShares(t);
  const client = { post: async () => { throw new Error('must not reach the API'); }, postMultipart: async () => { throw new Error('must not upload'); } };
  const refused = /https:\/\//;
  await assert.rejects(rehostLocalPaths(client, { source_images: ['//files.test/share/logo.png'] }), refused);
  await assert.rejects(resolveToBuffer('//files.test/logo.png', 'image'), refused);
  await assert.rejects(uploadLargeFromPath(client, '//files.test/clip.mp4', { purpose: 'review' }), refused);
  let upload;
  registerMediaTools({ tool: (name, ...rest) => { if (name === 'upload_media') upload = rest.at(-1); } }, client);
  await assert.rejects(upload({ source: '//files.test/logo.png' }), refused);
  await assert.rejects(upload({ source: '//files.test/clip.mp4', purpose: 'review' }), refused);
  assert.deepStrictEqual(hits, []);
  // The setting that lifts the credential block is no reason to open a stranger's share.
  process.env.KOLBO_ALLOW_SENSITIVE_LOCAL_FILES = '1';
  t.after(() => { delete process.env.KOLBO_ALLOW_SENSITIVE_LOCAL_FILES; });
  assert.throws(() => assertLocalPathAllowed('//files.test/logo.png'), refused);
  // Same machine paths and the studio shares people pass on purpose are not affected.
  for (const p of ['C:/a/b.png', 'C:\\a\\b.png', '\\\\?\\C:\\a\\b.png', '\\\\nas\\share\\b.png', '/tmp/a.png']) assertNotWebAddress(p);
});

test('Linux and macOS: //tmp/x.png is an ordinary path', async (t) => {
  onPlatform(t, 'linux');
  assertNotWebAddress('//tmp/x.png');
});

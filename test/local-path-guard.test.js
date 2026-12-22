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

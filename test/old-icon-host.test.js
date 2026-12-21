const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');

// The shared runtime is a string; pull the two helpers out and run them.
const src = fs.readFileSync(require.resolve('../src/apps/html.js'), 'utf8');
const live = new Function(`${src.match(/function liveIconUrl[\s\S]*?\n}\n/)[0]}return liveIconUrl;`)();

test('the retired icon host is rewritten to the live CDN', () => {
  const file = 'models_icons/Bytedance%20icon.png';
  assert.strictEqual(live(`https://kolbo-general-media.fra1.cdn.digitaloceanspaces.com/${file}`), `https://cdn.kolbo.ai/${file}`);
  assert.strictEqual(live(`https://kolbo-general-media.fra1.digitaloceanspaces.com/${file}`), `https://cdn.kolbo.ai/${file}`);
});

test('live and unrelated URLs are left alone', () => {
  for (const url of ['https://cdn.kolbo.ai/models_icons/a.png', 'https://media.kolbo.ai/x.png', 'https://other.digitaloceanspaces.com/x.png', null, undefined, '']) {
    assert.strictEqual(live(url), url);
  }
});

test('a saved card with the retired host draws the live icon', async () => {
  const harness = fs.readFileSync(require.resolve('../scripts/check-widget-render.js'), 'utf8')
    .split('// Out of credits:')[0].replace(/^#!.*\n/, '');
  const { mountWidget } = new Function('require', harness + '\nreturn { mountWidget };')(require);
  const w = mountWidget();
  w.deliver({ widget: 'generation', phase: 'completed', kind: 'image', tool: 'generate_image', model_name: 'Seedream 5.0 Pro',
    model_icon: 'https://kolbo-general-media.fra1.cdn.digitaloceanspaces.com/models_icons/Bytedance%20icon.png',
    urls: ['https://media.kolbo.ai/a.png'] });
  w.scrollIntoView(); w.drain(0);
  for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));
  assert.match(w.html('chips'), /src="https:\/\/cdn\.kolbo\.ai\/models_icons\/Bytedance%20icon\.png"/);
  assert.doesNotMatch(w.html('chips'), /digitaloceanspaces/);
});

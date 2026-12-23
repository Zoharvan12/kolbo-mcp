'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mountCard } = require('./helpers/mount-card');
const { mediaGridWidgetHtml } = require('../src/apps/widgets/mediaGrid');

const proxied = (u) => 'https://api.kolbo.ai/mcp/download?url=' + encodeURIComponent(u);
function download(url) {
  const card = mountCard(mediaGridWidgetHtml());
  card.deliver({ structuredContent: { widget: 'media-grid', title: 'Stock', items: [{ id: '1', title: 'Rain', media_type: 'image', url }] } });
  card.click(card.$('[data-dl]'));
  return card.did('openLink')[0];
}

test('Download on a stock result opens the provider file, which the Kolbo proxy refuses', () => {
  for (const url of [
    'https://images.pexels.com/photos/1/rain.jpg?w=1', 'https://videos.pexels.com/video-files/1.mp4', 'https://cdn.pixabay.com/a.jpg',
    // Close to a Kolbo host, but not one.
    'https://media.kolbo.ai.example.test/a.png', 'https://example.test/https://media.kolbo.ai/a.png', 'http://media.kolbo.ai/a.png',
  ]) assert.equal(download(url), url);
});

test('a Kolbo file still downloads through the proxy', () => {
  // The allowlist of kolbo-api src/modules/mcpConnector/download.js, host by host.
  for (const host of [
    'media.kolbo.ai', 'media-staging.kolbo.ai', 'media-dev.kolbo.ai', 'cdn.kolbo.ai',
    'kolboai-production.ams3.digitaloceanspaces.com', 'kolboai-production.ams3.cdn.digitaloceanspaces.com',
    'kolboai-development.ams3.digitaloceanspaces.com', 'kolboai-development.ams3.cdn.digitaloceanspaces.com',
    'kolboai-staging.ams3.digitaloceanspaces.com', 'kolboai-staging.ams3.cdn.digitaloceanspaces.com',
    'kolbo-general-media.fra1.digitaloceanspaces.com', 'kolbo-general-media.fra1.cdn.digitaloceanspaces.com',
  ]) assert.equal(download(`https://${host}/a b.png`), proxied(`https://${host}/a b.png`));
});

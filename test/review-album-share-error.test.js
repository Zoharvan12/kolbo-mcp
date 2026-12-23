'use strict';
// The client link is the last step of create_review_album. If it fails, the album and its files still exist.
const test = require('node:test');
const assert = require('node:assert/strict');
const { realServer, json } = require('./support/real-server');

const routes = (share) => ({
  'POST /v1/review/collections': { success: true, collection: { id: 'col_1', name: 'Ads', project_id: 'p1' } },
  'POST /v1/review/assets': (body, nth) => ({ success: true, asset: { id: `a${nth}`, name: body.name } }),
  'POST /v1/review/collections/col_1/share-links': share,
});
const args = { name: 'Ads', share: true, items: [1, 2, 3].map((n) => ({ name: `ad ${n}`, media_url: `https://x.test/${n}.jpg` })) };

test('a failed client link does not hide the album that was made', async (t) => {
  const { call } = realServer(t, routes({ status: 500, body: { success: false, error: 'Internal error' } }));
  const result = await call('create_review_album', args);
  assert.ok(!result.isError);
  const out = json(result);
  assert.equal(out.success, true);
  assert.equal(out.album.id, 'col_1');
  assert.deepEqual(out.assets.map((a) => a.id), ['a1', 'a2', 'a3']);
  assert.match(out.share_link_error, /Internal error/);
  assert.equal(out.share_link, undefined);
  assert.match(out._hint, /create_review_share_link\(\{ target_type: "collection", target_id: album.id/);
});

test('a working client link answers as before', async (t) => {
  const { call } = realServer(t, routes({ success: true, share_link: { id: 's1', share_url: 'https://x.test/s' } }));
  const out = json(await call('create_review_album', args));
  assert.equal(out.share_link.share_url, 'https://x.test/s');
  assert.equal('share_link_error' in out, false);
  assert.doesNotMatch(out._hint, /create_review_share_link/);
});

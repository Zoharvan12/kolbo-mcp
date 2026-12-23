'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { z } = require('zod');
const { registerMediaTools } = require('../src/tools/media');

function setup(reply) {
  const tools = {}, urls = [];
  registerMediaTools({ tool(name, description, schema, handler) { tools[name] = { description, schema, handler }; } }, {
    async get(url) { urls.push(url); return reply(new URL(url, 'https://example.test').searchParams); },
  });
  // Through the published schema, like a real call: an argument it does not list is dropped.
  const list = (args) => tools.list_media.handler(z.object(tools.list_media.schema).parse(args));
  return { tools, urls, list };
}
const row = (id) => ({ id, filename: id, media_type: 'image', url: `https://media.kolbo.ai/${id}.png` });

// F122. include_deleted is the name the published Kolbo guide already tells agents to
// use; dropped, "empty my trash" would list the live library and then delete it for good.
for (const arg of ['trashed', 'include_deleted']) {
  test(`list_media ${arg}: true lists the trash, on the following pages too`, async () => {
    const { list, urls } = setup(() => ({ media: [row('t')], pagination: { page: 1, page_size: 50, total_items: 60, has_next: true } }));
    const res = await list({ [arg]: true, project_id: 'p1' });
    assert.equal(urls[0], '/v1/media?project_id=p1&include_deleted=true');
    assert.equal(res.structuredContent.title, 'Trash');
    await list({ ...JSON.parse(JSON.stringify(res.structuredContent.query)), page: 2 });
    assert.equal(urls[1], '/v1/media?project_id=p1&page=2&include_deleted=true');
  });
}

test('a normal listing does not ask for the trash, and the restore tools say how to find it', async () => {
  const { list, urls, tools } = setup(() => ({ media: [], pagination: null }));
  assert.equal((await list({})).structuredContent.title, 'Media Library');
  assert.equal(urls[0], '/v1/media');
  assert.match(tools.restore_media.description, /list_media.*trashed: true/);
  assert.match(tools.bulk_restore_media.description, /list_media.*trashed: true/);
});

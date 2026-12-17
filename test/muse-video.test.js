const test = require('node:test');
const assert = require('node:assert/strict');
const { registerGenerateTools } = require('../src/tools/generate');

for (const apps of [false, true]) {
  test(`Muse sends ordered reference media and preserves the voice track in results (apps=${apps})`, async () => {
    const model = 'meta/muse-video-2/video-to-video';
    const voice = 'https://media.kolbo.ai/voice.wav';
    const source = 'https://media.kolbo.ai/source.mp4';
    const extra = 'https://media.kolbo.ai/second.mp4';
    let handler, submitted;
    const client = {
      async get(route) {
        if (route.includes('models')) return { models: [{ identifier: model }] };
        return { state: 'completed', result: { urls: ['https://media.kolbo.ai/render.mp4'] } };
      },
      async post(route, body) {
        assert.equal(route, '/v1/generate/video-from-video');
        submitted = body;
        return { generation_id: 'muse' };
      },
    };
    registerGenerateTools({ tool(name, ...args) {
      if (name === 'generate_video_from_video') handler = args.at(-1);
    } }, client, { apps, remote: true });
    const result = await handler({ model, source_video: source, prompt: 'Match @Video1 to @Video2 using @Audio1.',
      duration: 6, resolution: '720p', reference_videos: [extra], reference_audio_urls: [voice] });
    assert.equal(submitted.video_url, source);
    assert.deepEqual(submitted.reference_videos, [extra]);
    assert.deepEqual(submitted.reference_audio_urls, [voice]);
    assert.deepEqual(result.structuredContent.reference_audio, [voice]);
  });
}

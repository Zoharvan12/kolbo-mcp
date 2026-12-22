#!/usr/bin/env node
/**
 * smoke.js — simulate a real `npx -y @kolbo/mcp` install and boot the server.
 *
 * Why this is painful instead of `require('../src/index.js')`:
 *   The dev node_modules is pinned by the lockfile, so it hides exactly the
 *   bug class we were burned by in 1.2.0 — the SDK dep was declared with
 *   `^1.26.0`, locally resolved to 1.26.0, smoke passed, but `npx` resolved
 *   to 1.29.0 on users' machines and exploded on `server.tool()` because
 *   the schema shape had been broken by an SDK bump. Dev was fine, prod was
 *   dead. The only test that catches that is a FRESH install.
 *
 * What this does:
 *   1. `npm pack` — build the exact tarball that would be published.
 *   2. Extract it into a temp dir.
 *   3. `npm install --omit=dev` in that temp dir — fresh resolution, no
 *      lockfile, no dev deps. This is what `npx` does under the hood.
 *   4. Boot the server with a dummy key + stdin closed, wait for it to
 *      either fail (bad) or start blocking on stdin (good — registration
 *      succeeded and it's now waiting for the MCP transport).
 *   5. Kill it, clean up, report.
 *
 * Runs as `prepublishOnly`, so a broken install CANNOT ship.
 */

const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PKG_ROOT = path.resolve(__dirname, '..');
const BOOT_WAIT_MS = 4000; // how long to wait for the server to prove it's alive

function sh(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', ...opts });
  if (res.status !== 0) {
    const out = (res.stdout || '').toString();
    const err = (res.stderr || '').toString();
    throw new Error(`${cmd} ${args.join(' ')} failed (exit ${res.status})\nstdout:\n${out}\nstderr:\n${err}`);
  }
  return (res.stdout || '').toString();
}

function rmrf(p) {
  try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {}
}

async function main() {
  // 0a. Host detection must cover both the standard MCP Apps capability and
  // Codex Desktop's current compatibility handshake, without turning Codex
  // CLI (a text surface) into an async widget client.
  {
    const { appsEnabled } = require(path.join(PKG_ROOT, 'src', 'apps'));
    const previousOverride = process.env.KOLBO_MCP_APPS;
    const previousOrigin = process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE;
    const mockServer = (caps, info) => ({ server: {
      getClientCapabilities: () => caps,
      getClientVersion: () => info,
    } });
    try {
      delete process.env.KOLBO_MCP_APPS;
      delete process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE;
      if (!appsEnabled(mockServer({ extensions: { 'io.modelcontextprotocol/ui': {} } }, { name: 'standard-host' }))) {
        throw new Error('standard MCP Apps capability was not detected');
      }
      process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE = 'Codex Desktop';
      if (!appsEnabled(mockServer({}, { name: 'codex-mcp-client', title: 'Codex' }))) {
        throw new Error('Codex Desktop compatibility host was not detected');
      }
      process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE = 'Codex CLI';
      if (appsEnabled(mockServer({}, { name: 'codex-mcp-client', title: 'Codex' }))) {
        throw new Error('Codex CLI was incorrectly treated as a widget host');
      }
      process.env.KOLBO_MCP_APPS = '0';
      process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE = 'Codex Desktop';
      if (appsEnabled(mockServer({}, { name: 'codex-mcp-client', title: 'Codex' }))) {
        throw new Error('KOLBO_MCP_APPS=0 did not override host detection');
      }
    } finally {
      if (previousOverride === undefined) delete process.env.KOLBO_MCP_APPS;
      else process.env.KOLBO_MCP_APPS = previousOverride;
      if (previousOrigin === undefined) delete process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE;
      else process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE = previousOrigin;
    }
    console.log('[smoke] MCP Apps host detection OK');
  }

  // 0b. A real Codex Desktop generation must return the submitted widget
  // contract immediately and must not enter the blocking status poll.
  {
    const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
    const { registerGenerateTools } = require(path.join(PKG_ROOT, 'src', 'tools', 'generate'));
    const previousOrigin = process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE;
    const previousOverride = process.env.KOLBO_MCP_APPS;
    const server = new McpServer({ name: 'apps-smoke', version: '1.0.0' });
    server.server._clientVersion = { name: 'codex-mcp-client', title: 'Codex', version: 'smoke' };
    server.server._clientCapabilities = {};
    const statusReads = [];
    let allowStatusReads = false;
    const client = {
      apiBase: 'smoke',
      post: async (url) => ({ generation_id: url.includes('creative-director') ? 'director-1' : 'video-1', session_id: 'session-1' }),
      get: async (url) => {
        if (url === '/v1/models') return { models: [] };
        statusReads.push(url);
        if (allowStatusReads) {
          if (url.includes('/creative-director/')) {
            return { state: 'completed', scenes: [{ scene_number: 1, status: 'completed', image_urls: ['https://cdn.example/scene.png'] }] };
          }
          return { state: 'completed', result: { urls: ['https://cdn.example/video.mp4'] } };
        }
        throw new Error(`unexpected blocking status read: ${url}`);
      },
    };
    try {
      delete process.env.KOLBO_MCP_APPS;
      process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE = 'Codex Desktop';
      registerGenerateTools(server, client, {});
      const video = await server._registeredTools.generate_video.handler({ prompt: 'smoke video', model: 'seedance-2' });
      const director = await server._registeredTools.generate_creative_director.handler({ prompt: 'smoke scenes', scene_count: 4, model: 'z-image/turbo' });
      const music = await server._registeredTools.generate_music.handler({ prompt: 'smoke music', model: 'suno-v5.5' });
      const speech = await server._registeredTools.generate_speech.handler({ text: 'smoke speech', model: 'eleven_v3' });
      const sound = await server._registeredTools.generate_sound.handler({ prompt: 'smoke sound', model: 'elevenlabs-sound-effects-v1' });
      const imageEditRefs = ['https://cdn.example/base.png', 'https://cdn.example/logo.png'];
      const elementRefs = ['https://cdn.example/product.png', 'https://cdn.example/person.png'];
      const frameRefs = ['https://cdn.example/first.png', 'https://cdn.example/last.png'];
      const imageEdit = await server._registeredTools.generate_image_edit.handler({
        prompt: 'combine these', source_images: imageEditRefs, model: 'z-image/turbo',
      });
      const elements = await server._registeredTools.generate_elements.handler({
        prompt: 'animate together', reference_images: elementRefs, model: 'seedance-2',
      });
      const firstLast = await server._registeredTools.generate_first_last_frame.handler({
        first_frame_url: frameRefs[0], last_frame_url: frameRefs[1],
      });
      if (video.structuredContent?.phase !== 'generating' || video.structuredContent?.generation_id !== 'video-1') {
        throw new Error('Codex video did not return the submitted widget contract');
      }
      if (video.structuredContent?.status_args?.wait !== true) {
        throw new Error('Codex video widget did not use the long-wait status contract');
      }
      if (director.structuredContent?.phase !== 'generating' || director.structuredContent?.poll_tool !== 'get_creative_director_status') {
        throw new Error('Codex Creative Director did not return the async widget contract');
      }
      if (director.structuredContent?.status_args?.wait !== true) {
        throw new Error('Codex Creative Director widget did not use the long-wait status contract');
      }
      for (const [name, result] of [['music', music], ['speech', speech], ['sound', sound]]) {
        if (result.structuredContent?.phase !== 'generating' ||
            result.structuredContent?.kind !== 'audio' ||
            result.structuredContent?.status_args?.wait !== true) {
          throw new Error(`Codex ${name} did not return the async audio-widget contract`);
        }
      }
      for (const [name, result, expected] of [
        ['image edit', imageEdit, imageEditRefs],
        ['elements', elements, elementRefs],
        ['first/last frame', firstLast, frameRefs],
      ]) {
        if (JSON.stringify(result.structuredContent?.reference_images) !== JSON.stringify(expected)) {
          throw new Error(`Codex ${name} widget did not preserve every reference image`);
        }
      }
      if (statusReads.length) throw new Error(`Codex widget path performed blocking status reads: ${statusReads.join(', ')}`);
      allowStatusReads = true;
      const videoStatus = await server._registeredTools.get_generation_status.handler({ generation_id: 'video-1', wait: true });
      const directorStatus = await server._registeredTools.get_creative_director_status.handler({ generation_id: 'director-1', wait: true });
      const videoStatusJson = JSON.parse(videoStatus.content[0].text);
      const directorStatusJson = JSON.parse(directorStatus.content[0].text);
      if (videoStatusJson.state !== 'completed' || directorStatusJson.state !== 'completed') {
        throw new Error('Long-wait status tools did not return terminal results');
      }
    } finally {
      if (previousOverride === undefined) delete process.env.KOLBO_MCP_APPS;
      else process.env.KOLBO_MCP_APPS = previousOverride;
      if (previousOrigin === undefined) delete process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE;
      else process.env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE = previousOrigin;
    }
    console.log('[smoke] Codex async generation contracts OK');
  }

  // 0c-bis. get_generation_status with wait=true must OUTLIVE nothing — it must
  // fit INSIDE the transport. The old flat 180s window was longer than every hop
  // in front of the remote connector, so a 185s music generation made wait=true
  // fail with "the connector's server isn't responding" every single time, on a
  // perfectly healthy paid generation. Two things must stay true forever:
  //   1. the remote window + result assembly fits under the tightest hop, and
  //   2. a generation that outlives the window comes back as a RESULT that tells
  //      the caller to call again — never a thrown error, and never the old
  //      "call it ONCE with wait=true" advice, which is what broke.
  {
    const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
    const { registerGenerateTools } = require(path.join(PKG_ROOT, 'src', 'tools', 'generate'));
    const {
      waitWindowMs, TRANSPORT_CEILING_MS, RESULT_ASSEMBLY_BUDGET_MS,
    } = require(path.join(PKG_ROOT, 'src', 'polling'));

    const remote = waitWindowMs({ apps: true });
    if (remote + RESULT_ASSEMBLY_BUDGET_MS > TRANSPORT_CEILING_MS) {
      throw new Error(
        `remote wait window ${remote}ms + ${RESULT_ASSEMBLY_BUDGET_MS}ms assembly exceeds the ` +
        `${TRANSPORT_CEILING_MS}ms transport ceiling — wait=true will fail with a transport error`
      );
    }

    const previousWait = process.env.KOLBO_MCP_WAIT_MS;
    process.env.KOLBO_MCP_WAIT_MS = '900'; // keep the gate fast; behaviour is identical
    try {
      const server = new McpServer({ name: 'wait-smoke', version: '1.0.0' });
      const client = {
        apiBase: 'smoke',
        // A generation that NEVER finishes — exactly the 185s music case.
        get: async (url) => (url === '/v1/models' ? { models: [] } : { state: 'processing', progress: 52 }),
        post: async () => ({ generation_id: 'never-1' }),
      };
      registerGenerateTools(server, client, { apps: true });

      const started = Date.now();
      const res = await server._registeredTools.get_generation_status.handler(
        { generation_ids: ['never-1', 'never-2'], wait: true }
      );
      const elapsed = Date.now() - started;
      // Must land at ~the window, NOT a whole poll interval past it — the loop
      // used to oversleep its own deadline, which is how a window sized to fit
      // the transport still overshot it.
      if (elapsed > 5000) throw new Error(`wait=true blocked ${elapsed}ms for a 900ms window — deadline overshot`);
      if (res.isError) throw new Error('wait=true surfaced an ERROR for a still-running generation');

      const json = JSON.parse(res.content[0].text);
      if (json.all_done !== false || json.still_processing.length !== 2) {
        throw new Error('wait=true did not report the still-running generations as a normal result');
      }
      // The exact advice that broke: one call, blocking until finished.
      if (/\bONCE\b/.test(json._hint) || /block until (they|it) finish/i.test(json._hint)) {
        throw new Error(`_hint still tells the caller to make a single blocking call: ${json._hint}`);
      }
      if (!/again/i.test(json._hint) || !/wait=true/.test(json._hint)) {
        throw new Error(`_hint does not tell the caller to re-issue wait=true: ${json._hint}`);
      }

      // Single-id shape keeps the same contract (the widget reads this one).
      const single = JSON.parse(
        (await server._registeredTools.get_generation_status.handler({ generation_id: 'never-1', wait: true }))
          .content[0].text
      );
      if (single.state !== 'processing' || !/again/i.test(single._hint)) {
        throw new Error('single-id wait=true did not return a re-issuable processing result');
      }
    } finally {
      if (previousWait === undefined) delete process.env.KOLBO_MCP_WAIT_MS;
      else process.env.KOLBO_MCP_WAIT_MS = previousWait;
    }
    console.log('[smoke] get_generation_status wait window fits the transport OK');
  }

  // 0d. A prompts[] batch over the cap must be REJECTED, never truncated. This
  // used to `.slice(0, 8)`: a 9-prompt call quietly produced 8 generations, no
  // error, no warning — the caller only noticed by counting the results.
  {
    const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
    const { registerGenerateTools } = require(path.join(PKG_ROOT, 'src', 'tools', 'generate'));
    const submitted = [];
    const client = {
      apiBase: 'smoke',
      post: async (_url, body) => { submitted.push(body); return { generation_id: `img-${submitted.length}` }; },
      get: async (url) => (url === '/v1/models'
        ? { models: [] }
        : { state: 'completed', result: { urls: ['https://cdn.example/i.png'] } }),
    };
    const server = new McpServer({ name: 'batch-smoke', version: '1.0.0' });
    registerGenerateTools(server, client, {});
    const call = (n) => server._registeredTools.generate_image.handler({
      prompts: Array.from({ length: n }, (_, i) => `smoke prompt ${i + 1}`),
      model: 'z-image/turbo',
    });
    await call(9).then(
      () => { throw new Error('9 prompts were accepted — the batch cap is silently truncating again'); },
      (err) => {
        if (!/\b9\b/.test(err.message) || !/\b8\b/.test(err.message)) {
          throw new Error(`over-cap rejection must name the received count and the cap, got: ${err.message}`);
        }
      }
    );
    if (submitted.length) throw new Error(`a rejected batch still submitted ${submitted.length} generations`);
    await call(8);
    if (submitted.length !== 8) throw new Error(`an at-cap batch submitted ${submitted.length}/8 prompts`);

    // generate_video_from_image's items[] batch routes through the SAME guard,
    // but each item carries its own image_url next to its own prompt. Assert
    // both the cap AND the pairing — a fan-out that shuffles image against
    // prompt animates the right count of the wrong shots, and looks fine.
    submitted.length = 0;
    const frame = (i) => `https://cdn.example/frame-${i + 1}.png`;
    const animate = (n) => server._registeredTools.generate_video_from_image.handler({
      items: Array.from({ length: n }, (_, i) => ({ image_url: frame(i), prompt: `motion ${i + 1}` })),
      model: 'kling-video/v3/pro/image-to-video',
    });
    await animate(9).then(
      () => { throw new Error('9 items were accepted — the image-to-video batch cap is silently truncating'); },
      (err) => {
        if (!/\b9\b/.test(err.message) || !/\b8\b/.test(err.message)) {
          throw new Error(`over-cap items[] rejection must name the received count and the cap, got: ${err.message}`);
        }
      }
    );
    if (submitted.length) throw new Error(`a rejected items[] batch still submitted ${submitted.length} generations`);
    await animate(8);
    if (submitted.length !== 8) throw new Error(`an at-cap items[] batch submitted ${submitted.length}/8 clips`);
    submitted.forEach((body, i) => {
      if (body.image_url !== frame(i) || body.prompt !== `motion ${i + 1}`) {
        throw new Error(`items[] batch clip ${i + 1} lost its image/prompt pairing: ${JSON.stringify(body)}`);
      }
    });
    // The single-item form must still work untouched (additive change).
    submitted.length = 0;
    await server._registeredTools.generate_video_from_image.handler({
      image_url: frame(0), prompt: 'motion 1', model: 'kling-video/v3/pro/image-to-video',
    });
    if (submitted.length !== 1 || submitted[0].image_url !== frame(0)) {
      throw new Error('single-image generate_video_from_image regressed when items[] was added');
    }
    console.log('[smoke] prompts[] + items[] batch caps reject instead of truncating OK');
  }

  // 0e. A requested preset must survive the public tool contract and reach the
  // API body. This guards both creation and editing: the latter historically
  // had no preset_id field, so a host could acknowledge the request and then
  // silently submit an unstyled edit.
  {
    const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
    const { registerGenerateTools } = require(path.join(PKG_ROOT, 'src', 'tools', 'generate'));
    const sent = [];
    const client = {
      apiBase: 'smoke',
      post: async (url, body) => {
        sent.push({ url, body });
        return { generation_id: `preset-${sent.length}`, session_id: 'preset-session' };
      },
      get: async (url) => (url === '/v1/models' ? { models: [] } : { state: 'processing' }),
    };
    const server = new McpServer({ name: 'preset-smoke', version: '1.0.0' });
    const savedWait = process.env.KOLBO_MCP_WAIT_MS;
    process.env.KOLBO_MCP_WAIT_MS = '50'; // the fake jobs never finish; read at registration
    registerGenerateTools(server, client, { apps: true });
    if (savedWait === undefined) delete process.env.KOLBO_MCP_WAIT_MS; else process.env.KOLBO_MCP_WAIT_MS = savedWait;

    if (!server._registeredTools.generate_image.inputSchema.shape.preset_id) {
      throw new Error('generate_image schema lost preset_id');
    }
    if (!server._registeredTools.generate_image_edit.inputSchema.shape.preset_id) {
      throw new Error('generate_image_edit schema does not expose preset_id');
    }

    await server._registeredTools.generate_image.handler({
      prompt: 'preset image', model: 'z-image/turbo', preset_id: 'image-preset-1',
    });
    await server._registeredTools.generate_image_edit.handler({
      prompt: 'preset edit', source_images: ['https://cdn.example/source.png'],
      model: 'z-image/turbo', preset_id: 'edit-preset-1',
    });

    if (sent[0]?.url !== '/v1/generate/image' || sent[0]?.body?.preset_id !== 'image-preset-1') {
      throw new Error(`generate_image dropped preset_id: ${JSON.stringify(sent[0])}`);
    }
    if (sent[1]?.url !== '/v1/generate/image-edit' || sent[1]?.body?.preset_id !== 'edit-preset-1') {
      throw new Error(`generate_image_edit dropped preset_id: ${JSON.stringify(sent[1])}`);
    }
    console.log('[smoke] image creation + editing preset_id contracts OK');
  }

  // 0f. `session_id` must survive the round trip on every single-output
  // generation tool: into the request body, and back out of the result. This is
  // the ONLY deterministic way an agent groups a related set — the server's
  // daily-session bucket keys on the session NAME, which the generation
  // controllers rename after the first generation, so it stops matching and
  // each further call opens a fresh session (12 clips → 12 sessions).
  {
    const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
    const { registerGenerateTools } = require(path.join(PKG_ROOT, 'src', 'tools', 'generate'));
    const SESSION = 'sess-abc123';
    const sent = [];
    const client = {
      apiBase: 'smoke',
      post: async (url, body) => { sent.push({ url, body }); return { generation_id: 'gen-1', session_id: SESSION }; },
      postMultipart: async (url, form) => {
        // form-data exposes the serialized body; assert the field made it in.
        sent.push({ url, body: { session_id: form.getBuffer().toString().includes('name="session_id"') ? SESSION : undefined } });
        return { generation_id: 'gen-1', session_id: SESSION };
      },
      get: async (url) => (url === '/v1/models'
        ? { models: [] }
        : { state: 'completed', result: { urls: ['https://cdn.example/a.mp4'] } }),
    };
    const server = new McpServer({ name: 'session-smoke', version: '1.0.0' });
    registerGenerateTools(server, client, {});
    const cases = [
      ['generate_image', { prompt: 'p', model: 'z-image/turbo' }],
      ['generate_image_edit', { prompt: 'p', source_images: ['https://cdn.example/a.png'], model: 'z-image/turbo' }],
      ['generate_video', { prompt: 'p', model: 'seedance-2' }],
      ['generate_video_from_image', { image_url: 'https://cdn.example/a.png', prompt: 'p', model: 'seedance-2' }],
      ['generate_music', { prompt: 'p' }],
      ['generate_speech', { text: 'p' }],
      ['generate_sound', { prompt: 'p' }],
      ['generate_elements', { prompt: 'p', reference_images: ['https://cdn.example/a.png'] }],
      ['generate_first_last_frame', { first_frame_url: 'https://cdn.example/a.png', last_frame_url: 'https://cdn.example/b.png' }],
      ['generate_lipsync', { source: 'https://cdn.example/a.png', audio: 'https://cdn.example/a.mp3' }],
      ['generate_video_from_video', { source_video: 'https://cdn.example/a.mp4', prompt: 'p' }],
      ['transcribe_audio', { source: 'https://cdn.example/a.mp3' }],
      ['image_tools', { image_url: 'https://cdn.example/a.png', operation: 'upscale' }],
      ['video_tools', { video_url: 'https://cdn.example/a.mp4', operation: 'upscale' }],
    ];
    for (const [name, args] of cases) {
      const tool = server._registeredTools[name];
      if (!tool) throw new Error(`${name} is not registered`);
      if (!tool.inputSchema?.shape?.session_id) {
        throw new Error(`${name} no longer accepts session_id — an agent cannot group a related set through it`);
      }
      sent.length = 0;
      const result = await tool.handler({ ...args, session_id: SESSION });
      if (!sent.some(r => r.body && r.body.session_id === SESSION)) {
        throw new Error(`${name} dropped session_id on the way to the API`);
      }
      if (JSON.parse(result.content[0].text).session_id !== SESSION) {
        throw new Error(`${name} did not return session_id, so the model cannot thread it to the next call`);
      }
    }
    console.log('[smoke] session_id round-trips on every single-output generation tool OK');
  }

  // ── Avatars: remove_background reaches the API, the finished-video action posts to its route ──
  {
    const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
    const { registerAvatarTools } = require(path.join(PKG_ROOT, 'src', 'tools', 'avatars'));
    const calls = [];
    const client = {
      post: async (url, body) => { calls.push({ url, body }); return { video: { video_id: 'v2' }, credits: 1 }; },
      get: async () => ({}), put: async () => ({}), delete: async () => ({}),
    };
    const server = new McpServer({ name: 'avatars-smoke', version: '1.0.0' });
    registerAvatarTools(server, client);
    const tools = server._registeredTools;
    for (const name of ['quote_avatar_video', 'create_avatar_video']) {
      if (!tools[name].inputSchema.shape.remove_background) throw new Error(`${name} has no remove_background arg`);
      calls.length = 0;
      await tools[name].handler({ avatar_id: 'a1', mode: 'omni', script: 'hi', remove_background: true });
      if (calls[0]?.body?.remove_background !== true) throw new Error(`${name} did not send remove_background`);
    }
    calls.length = 0;
    await tools.remove_avatar_video_background.handler({ video_id: 'v1' });
    if (calls[0]?.url !== '/v1/avatars/videos/v1/remove-background') throw new Error(`remove_avatar_video_background posted to ${calls[0]?.url}`);
    const described = JSON.stringify(Object.values(tools).map(t => t.description)).toLowerCase();
    for (const engine of [/\bbria\b/, /\bfal\b/, /\bveed\b/]) if (engine.test(described)) throw new Error(`avatar tools name an engine: ${engine}`);
    console.log('[smoke] OK — avatar remove_background args and action reach the API.');

    // A preset makes the scene first, and the preview then runs on that scene.
    const shaped = { post: async (url, body) => {
      calls.push({ url, body });
      if (/\/preview$/.test(url)) return { status: 'ready', preview_url: 'https://x/s.jpg', tries_left: 4 };
      if (/\/scenes$/.test(url)) return { scene: { scene_id: 's1' } };
      if (/\/videos$/.test(url)) return { video: { video_id: 'v3' } };
      return { avatar: { avatar_id: 'a9' } };
    }, get: async () => ({}), put: async () => ({}), delete: async () => ({}) };
    const flows = new McpServer({ name: 'avatars-flows-smoke', version: '1.0.0' });
    registerAvatarTools(flows, shaped);
    const flowTools = flows._registeredTools;
    calls.length = 0;
    const shown = JSON.parse((await flowTools.preview_avatar_scene.handler({ avatar_id: 'a1', preset_key: 'office' })).content[0].text);
    if (calls[0].url !== '/v1/avatars/a1/scenes' || calls[1].url !== '/v1/avatars/a1/scenes/s1/preview' || shown.scene_id !== 's1' || !shown.preview_url) throw new Error('preview_avatar_scene did not make the scene, then the image');
    calls.length = 0;
    const made = JSON.parse((await flowTools.talking_photo.handler({ photo_url: 'https://x/me.jpg', consent: true, audio_url: 'https://x/a.mp3' })).content[0].text);
    if (calls[0].body.quick !== true || calls[1].body.as_is !== true || calls[2].body.mode !== 'photo' || calls[2].body.scene_id !== 's1' || calls[2].body.audio_url !== 'https://x/a.mp3' || made.video_id !== 'v3') throw new Error('talking_photo did not run quick avatar, as-is scene, Photo video');
    calls.length = 0;
    await flowTools.talking_photo.handler({ photo_url: 'https://x/me.jpg', consent: true, script: 'hi' }).then(() => { throw new Error('talking_photo took a script with no voice'); }, (e) => { if (!/needs a voice/.test(e.message)) throw e; });
    if (calls.length) throw new Error('talking_photo saved an avatar before refusing the input');
    console.log('[smoke] OK — avatar preview and talking_photo reach the API in order.');
  }

  // ── Media sources route by WHAT they are, not which arg carried them ──────
  // A public URL must reach the API as a URL. Downloading one only to re-upload
  // it costs the round-trip, risks the route's own upload ceiling, and
  // duplicates an asset that already lives on the CDN. And a LOCAL file has to
  // upload under its real kind: kolbo-api's elements controller buckets
  // req.files by `file.mimetype`, so a .mp3 forced to 'image' is never seen as
  // audio at all — elements is the one tool that takes all three modalities.
  {
    const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
    const { registerGenerateTools } = require(path.join(PKG_ROOT, 'src', 'tools', 'generate'));
    const calls = [];
    const client = {
      apiBase: 'smoke',
      post: async (url, body) => { calls.push({ url, kind: 'json', body }); return { generation_id: 'gen-1', session_id: 's' }; },
      postMultipart: async (url, form) => {
        calls.push({ url, kind: 'multipart', raw: form.getBuffer().toString('latin1') });
        return { generation_id: 'gen-1', session_id: 's' };
      },
      get: async (url) => (url === '/v1/models'
        ? { models: [] }
        : { state: 'completed', result: { urls: ['https://cdn.example/a.mp4'] } }),
    };
    const server = new McpServer({ name: 'sources-smoke', version: '1.0.0' });
    registerGenerateTools(server, client, {});
    const call = async (name, args) => { calls.length = 0; await server._registeredTools[name].handler(args); return calls; };

    // 1. Every source is a URL — including a video handed to the untyped
    //    `files` catch-all — so nothing uploads and the video lands in the
    //    VIDEO list, not the image list.
    const urlOnly = await call('generate_elements', {
      prompt: 'p',
      reference_images: ['https://cdn.example/a.png'],
      files: ['https://cdn.example/clip.mp4', 'https://cdn.example/track.mp3'],
    });
    if (urlOnly.some(c => c.kind === 'multipart')) {
      throw new Error('generate_elements re-uploaded URLs instead of forwarding them');
    }
    const body = urlOnly.find(c => c.url === '/v1/generate/elements').body;
    if (!(body.reference_videos || []).includes('https://cdn.example/clip.mp4')) {
      throw new Error('a video URL passed via files did not reach reference_videos');
    }
    if (!(body.reference_audio_urls || []).includes('https://cdn.example/track.mp3')) {
      throw new Error('an audio URL passed via files did not reach reference_audio_urls');
    }
    if ((body.reference_images || []).length !== 1) {
      throw new Error('non-image sources leaked into reference_images');
    }

    // 2. A LOCAL audio file uploads as audio, and the URL image reference
    //    survives alongside it. reference_images must go as REPEATED fields:
    //    the API reads it with a walker that never JSON-decodes, so a
    //    stringified array is silently dropped (videos/audio use the opposite
    //    parser and need the JSON string).
    const tmpAudio = path.join(os.tmpdir(), `kolbo-smoke-${process.pid}.mp3`);
    fs.writeFileSync(tmpAudio, Buffer.from('ID3'));
    try {
      const mixed = await call('generate_elements', {
        prompt: 'p',
        reference_images: ['https://cdn.example/a.png'],
        reference_audio_urls: [tmpAudio],
      });
      const multi = mixed.find(c => c.kind === 'multipart');
      if (!multi) throw new Error('a local file did not trigger a multipart upload');
      if (!multi.raw.includes('audio/mpeg')) {
        throw new Error('a local .mp3 uploaded with the wrong content type — the elements controller buckets req.files by mimetype, so it would never be seen as audio');
      }
      if (multi.raw.includes('["https://cdn.example/a.png"]')) {
        throw new Error('image URLs went as a stringified array — the API walker never JSON-decodes one, so every image reference is silently dropped');
      }
      if (!/name="reference_images"[\s\S]{0,8}https:\/\/cdn\.example\/a\.png/.test(multi.raw)) {
        throw new Error('image URLs were not sent as repeated form fields, so the API drops them');
      }
    } finally {
      fs.unlinkSync(tmpAudio);
    }

    // 3. The two first/last-frame arg pairs are interchangeable — a URL in
    //    first_frame/last_frame is forwarded, not downloaded and re-uploaded
    //    through a route with a 10MB ceiling a URL never touches.
    const flf = await call('generate_first_last_frame', {
      first_frame: 'https://cdn.example/a.png',
      last_frame: 'https://cdn.example/b.png',
    });
    const flfCall = flf.find(c => c.url === '/v1/generate/first-last-frame');
    if (flfCall.kind !== 'json' || flfCall.body.first_frame_url !== 'https://cdn.example/a.png') {
      throw new Error('generate_first_last_frame re-uploaded frame URLs instead of forwarding them');
    }
    console.log('[smoke] media sources route by kind; URLs are never re-uploaded OK');
  }

  // 0c. Every media-input tool must carry the transport-correct local-file
  // route in its description. A name that drifts out of FILE_INPUT_TOOLS fails
  // silently, and the tool goes back to promising "absolute local path" over a
  // remote connector — which is what makes the model answer "I can't upload
  // your file" instead of calling the upload tools.
  {
    const { createServer } = require(path.join(PKG_ROOT, 'src', 'index.js'));
    const { FILE_INPUT_TOOLS } = require(path.join(PKG_ROOT, 'src', 'tools', '_shared'));
    const previousKey = process.env.KOLBO_API_KEY;
    process.env.KOLBO_API_KEY = 'kolbo_smoke_dummy';
    try {
      for (const [label, opts, mustSay] of [
        ['remote connector', { apps: true }, 'media_upload_widget'],
        ['stdio install', {}, 'Absolute local paths work here'],
      ]) {
        const tools = createServer(opts)._registeredTools;
        for (const name of FILE_INPUT_TOOLS) {
          if (!tools[name]) throw new Error(`FILE_INPUT_TOOLS lists "${name}", which is not a registered tool`);
          if (!tools[name].description.includes(mustSay)) {
            throw new Error(`${name} is missing the ${label} local-file route in its description`);
          }
        }
      }
    } finally {
      if (previousKey === undefined) delete process.env.KOLBO_API_KEY;
      else process.env.KOLBO_API_KEY = previousKey;
    }
    console.log('[smoke] local-file routing hints attached OK');
    // Hosts with no open Social Planner platform build the server without the social tools; every
    // social tool must count as profile-optional or the annotation contract throws (1.152.0: list_pinterest_boards).
    process.env.KOLBO_API_KEY = 'kolbo_smoke_dummy';
    try { createServer({ socialPlanner: false }); } finally { if (previousKey === undefined) delete process.env.KOLBO_API_KEY; else process.env.KOLBO_API_KEY = previousKey; }
    console.log('[smoke] server builds without the Social Planner tools OK');
  }

  // 0e. A long wait must never go silent on the wire. Without a keepalive the
  // connection carries zero bytes for the whole poll window (up to 3 min on
  // get_generation_status wait=true), and idle-timeout intermediaries — office
  // proxies, VPNs — hang up. The user reports that as "Kolbo disconnected".
  {
    const progress = require(path.join(PKG_ROOT, 'src', 'progress'));
    const { pollUntilDone } = require(path.join(PKG_ROOT, 'src', 'polling'));
    const sent = [];
    const extra = {
      _meta: { progressToken: 'smoke-token' },
      sendNotification: async (n) => { sent.push(n); },
    };
    let calls = 0;
    const client = { get: async () => (++calls < 3 ? { state: 'processing' } : { state: 'completed', result: {} }) };
    await progress.run(extra, () => pollUntilDone(client, 'gen-1', { interval: 1, timeout: 10000 }));
    if (sent.length !== 2) throw new Error(`expected a keepalive per pending poll, got ${sent.length}`);
    const values = sent.map(n => n.params.progress);
    if (values.some((v, i) => i > 0 && v <= values[i - 1])) {
      throw new Error(`progress values must strictly increase, got ${values.join(',')}`);
    }
    // A host that refuses the notification must not fail the generation.
    await progress.run(
      { _meta: { progressToken: 't' }, sendNotification: async () => { throw new Error('host rejected'); } },
      () => pollUntilDone({ get: async () => ({ state: 'processing' }) }, 'gen-2', { interval: 1, timeout: 30 })
    ).then(
      () => { throw new Error('poll should have timed out, not resolved'); },
      (err) => { if (!err.timedOut) throw new Error(`keepalive failure leaked out as: ${err.message}`); }
    );
    // The generation_id notice is opt-in (test/generation-notice.test.js): Claude Code's
    // client treated it as an unknown progress token and dropped the whole stdio connection.
    for (const notice of [false, true]) {
      const got = [];
      await progress.run({ _meta: { progressToken: 'g' }, __kolboGenerationNotice: notice, sendNotification: async (n) => { got.push(n); } },
        () => progress.generation('gen-3'));
      if (got.length !== (notice ? 1 : 0)) throw new Error(`generation notice sent=${got.length} with __kolboGenerationNotice=${notice}`);
    }
    console.log('[smoke] long-wait keepalive OK');
  }

  // 0. Widget scripts must PARSE. The widgets are assembled from template
  // literals, where a quoting slip (e.g. \' collapsing to ') ships a widget
  // whose inline <script> is a syntax error → an empty card in claude.ai that
  // no server-side test notices. Caught a real production bug (v1.30.2).
  {
    const { widgetHtml, UI } = require(path.join(PKG_ROOT, 'src', 'apps'));
    for (const uri of Object.values(UI)) {
      const html = widgetHtml(uri);
      const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
      if (!scripts.length) throw new Error(`widget ${uri} has no inline scripts`);
      scripts.forEach((s, i) => {
        try { new Function(s); } catch (e) {
          throw new Error(`widget ${uri} script #${i} does not parse: ${e.message}`);
        }
      });
    }
    const generationHtml = widgetHtml(UI.generation);
    for (const requiredAudioContract of [
      'class="k-audio-player"',
      'data-audio-download=',
      'preload="metadata"',
      'sc.tracks && sc.tracks[i]',
    ]) {
      if (!generationHtml.includes(requiredAudioContract)) {
        throw new Error(`generation widget is missing audio preview contract: ${requiredAudioContract}`);
      }
    }
    // The card must show WHICH knobs produced the output. `quality` was dropped
    // for months: low/medium/high rendered identical settings blocks even though
    // they billed 4 / 12 / 43 credits. Both halves of that contract are checked —
    // the tool must put it in `settings`, the widget must render it.
    if (!/if \(s\.quality\)/.test(generationHtml)) {
      throw new Error('generation widget no longer renders settings.quality');
    }
    {
      const genSrc = fs.readFileSync(path.join(PKG_ROOT, 'src', 'tools', 'generate.js'), 'utf8');
      if (/settings: \{ resolution, aspect_ratio \}/.test(genSrc)) {
        throw new Error('an image tool is back to the truncated settings block — quality would be dropped from the card');
      }
    }
    // OpenAI rejected the ChatGPT app (2.0.0, 2026-09-06) for the pricing iframe:
    // "frameDomains is reserved for limited cases where embedding a third-party
    // experience is essential". The plans card renders natively and no widget
    // may iframe anything.
    const plansHtml = widgetHtml(UI.plans);
    if (/<iframe|pricing\/embed/.test(plansHtml)) {
      throw new Error('plans widget must not iframe the pricing page — OpenAI rejects frameDomains');
    }
    if (!plansHtml.includes('k-plan-grid')) {
      throw new Error('plans widget no longer renders the native plan grid');
    }
    const { WIDGET_CSP } = require('../src/apps');
    if ((WIDGET_CSP.frameDomains || []).length) {
      throw new Error('WIDGET_CSP.frameDomains must stay empty — OpenAI rejects frameDomains');
    }
    console.log('[smoke] widget scripts parse OK');
  }

  // 0c. Generation cards must identify the model and voice by their CLEAN
  // catalog name + icon/portrait, never by the raw id the API round-trips
  // ("google_tts", "he-IL-Chirp3-HD-Rasalgethi"). The lookup is cached: a
  // catalog fetch per generation would put two extra round trips on every
  // submit, on the hot path, for a catalog that changes weekly.
  {
    const { uiGenerating } = require(path.join(PKG_ROOT, 'src', 'tools', '_shared'));
    const { voiceInfo } = require(path.join(PKG_ROOT, 'src', 'apps'));
    const hits = {};
    const client = {
      apiBase: 'smoke',
      async request(_m, p) {
        hits[p] = (hits[p] || 0) + 1;
        if (p === '/v1/models') return { models: [{ identifier: 'google_tts', name: 'Google TTS', avatar: 'google-gemini-icon.svg' }] };
        if (p === '/v1/voices') return { voices: [{ voice_id: 'he-IL-Chirp3-HD-Rasalgethi', name: 'Or', thumbnail: 'https://cdn.example/or.webp' }] };
        throw new Error(`unexpected catalog request ${p}`);
      },
    };
    const voice = await voiceInfo(client, 'he-IL-Chirp3-HD-Rasalgethi');
    if (!voice || voice.name !== 'Or' || !voice.thumbnail) {
      throw new Error('voice lookup no longer resolves name + thumbnail from the catalog');
    }
    if (await voiceInfo(client, 'en-US-Chirp3-HD-Rasalgethi') !== null) {
      throw new Error('voice lookup invented a record for an id the catalog does not have');
    }
    for (let i = 0; i < 3; i++) {
      const sc = (await uiGenerating({
      wait_ms: 50, // the fake job never finishes
        tool: 'generate_speech', kind: 'audio', client, model: 'google_tts',
        prompt: 'hello', voice, gen: { generation_id: `g${i}` },
      })).structuredContent;
      if (sc.model_name !== 'Google TTS') throw new Error(`model chip shows "${sc.model_name}" instead of the catalog name`);
      if (!sc.model_icon) throw new Error('model chip lost its icon');
      if (sc.voice_name !== 'Or' || !sc.voice_thumbnail) throw new Error('voice chip lost its name/portrait');
    }
    if (hits['/v1/models'] !== 1 || hits['/v1/voices'] !== 1) {
      throw new Error(`catalog lookups are not cached: ${JSON.stringify(hits)}`);
    }
    console.log('[smoke] model/voice display names resolve from the catalog (cached) OK');
  }

  {
    const { uiGenerating } = require(path.join(PKG_ROOT, 'src', 'tools', '_shared'));
    const hits = {};
    const client = {
      apiBase: 'smoke-chips',
      async request(_m, p) {
        hits[p] = (hits[p] || 0) + 1;
        if (p === '/v1/models') return { models: [{ identifier: 'gpt-image-2', name: 'GPT Image 2', avatar: 'chatgpt-icon.svg' }] };
        if (p === '/v1/visual-dna?scope=mine') return { visual_dnas: [] };
        if (p === '/v1/visual-dna/dna_rock') {
          return { visual_dna: { id: 'dna_rock', name: 'Rock Lead', sheet_url: 'https://media.kolbo.ai/rock.jpg' } };
        }
        if (p === '/v1/presets') {
          return { presets: [{ id: 'bible-1', name: 'Character Bible', thumbnail_url: 'https://media.kolbo.ai/bible.jpg' }] };
        }
        throw new Error(`unexpected catalog request ${p}`);
      },
      async get(p) { return this.request('GET', p); },
    };
    const sc = (await uiGenerating({
      wait_ms: 50, // the fake job never finishes
      tool: 'generate_image', kind: 'image', client, model: 'gpt-image-2',
      prompt: 'bible sheet', gen: { generation_id: 'g-chip' },
      settings: { visual_dna_ids: ['dna_rock'], preset_id: 'bible-1', resolution: '4K' },
    })).structuredContent;
    if (sc.model_name !== 'GPT Image 2') throw new Error(`model chip shows "${sc.model_name}"`);
    if (!String(sc.model_icon || '').includes('chatgpt-icon.svg')) throw new Error(`model icon was not the CDN file: ${sc.model_icon}`);
    if (!sc.visual_dnas || sc.visual_dnas[0]?.name !== 'Rock Lead' || !sc.visual_dnas[0]?.thumbnail) {
      throw new Error(`DNA chip was not resolved: ${JSON.stringify(sc.visual_dnas)}`);
    }
    if (sc.settings?.preset_name !== 'Character Bible') {
      throw new Error(`preset chip kept a raw id: ${JSON.stringify(sc.settings)}`);
    }
    console.log('[smoke] generating card resolves DNA thumbs + preset names OK');
  }

  // Internal variant ids ("seedance-2-5-draft-enhance") are not catalog rows;
  // they must resolve to the base model's name + icon, not a letter monogram.
  {
    const { modelInfo } = require('../src/apps');
    const client = {
      apiBase: 'smoke-variant',
      async request() {
        return { models: [
          { identifier: 'seedance-2', name: 'Seedance 2.0', avatar: 'seedance.svg' },
          { identifier: 'seedance-2-5', name: 'Seedance 2.5', avatar: 'seedance.svg' },
        ] };
      },
    };
    const info = await modelInfo(client, 'seedance-2-5-draft-enhance');
    if (info.name !== 'Seedance 2.5') throw new Error(`variant id resolved to "${info.name}" instead of Seedance 2.5`);
    console.log('[smoke] variant model ids resolve to the base catalog model OK');

    // video_tools draft_enhance passes no model: the server picks a hidden engine.
    // The card must still name it as Seedance 2.5 Draft Enhance with the
    // Seedance icon, never "Smart Select".
    const { uiGenerating } = require('../src/tools/_shared');
    const sc = (await uiGenerating({
      wait_ms: 50, // the fake job never finishes
      tool: 'video_tools', kind: 'video', client, prompt: '',
      gen: { generation_id: 'g-draft' }, settings: { mode: 'draft_enhance' },
    })).structuredContent;
    if (sc.model_name !== 'Seedance 2.5 Draft Enhance') throw new Error(`draft_enhance chip shows "${sc.model_name}"`);
    if (!String(sc.model_icon || '').includes('seedance.svg')) throw new Error(`draft_enhance chip icon: ${sc.model_icon}`);
    console.log('[smoke] draft_enhance card names Seedance 2.5 Draft Enhance OK');

    // Midjourney returns 4 images per generation whatever num_images says; the
    // card must expect 4 per prompt (2 prompts = 8), not one per prompt.
    const mjClient = {
      apiBase: 'smoke-mj',
      async request() { return { models: [{ identifier: 'midjourney', name: 'Midjourney', avatar: 'mj.svg', images_per_request: 4 }] }; },
    };
    const mj = (await uiGenerating({
      wait_ms: 50, // the fake job never finishes
      tool: 'generate_image', kind: 'image', client: mjClient, model: 'midjourney', prompt: 'a',
      gen: { generation_id: 'g-mj' }, count: 2, generation_ids: ['g1', 'g2'],
    })).structuredContent;
    if (mj.count !== 8) throw new Error(`Midjourney x2 prompts card expects ${mj.count} images, not 8`);
    console.log('[smoke] Midjourney cards expect 4 images per prompt OK');
  }

  // 0d. Every HTTP request must be bounded. An unbounded fetch is the failure
  // users report as "the tool never finishes": pollUntilDone only checks its
  // deadline BETWEEN polls, so one request that never settles hangs the tool
  // past its declared timeout with no error at all. Assert against a server
  // that accepts the connection and then goes silent — the exact shape of it.
  {
    const http = require('http');
    const srv = http.createServer(() => { /* deliberately never responds */ });
    await new Promise((resolve) => srv.listen(0, resolve));
    const prevUrl = process.env.KOLBO_API_URL;
    const prevKey = process.env.KOLBO_API_KEY;
    const prevTimeout = process.env.KOLBO_HTTP_TIMEOUT_MS;
    try {
      process.env.KOLBO_API_URL = `http://127.0.0.1:${srv.address().port}/api`;
      process.env.KOLBO_API_KEY = 'smoke-dummy';
      process.env.KOLBO_HTTP_TIMEOUT_MS = '1500';
      delete require.cache[require.resolve(path.join(PKG_ROOT, 'src', 'client.js'))];
      const KolboClient = require(path.join(PKG_ROOT, 'src', 'client.js'));
      const client = new KolboClient({ allowBrowserLogin: false });

      const started = Date.now();
      let code = null;
      try { await client.get('/v1/account/credits'); } catch (err) { code = err.code; }
      const elapsed = Date.now() - started;

      if (code !== 'REQUEST_TIMEOUT') {
        throw new Error(`hanging request did not time out cleanly (code=${code}) — src/client.js must bound every fetch`);
      }
      if (elapsed > 10000) {
        throw new Error(`request timeout took ${elapsed}ms — the abort signal is not being applied`);
      }
    } finally {
      srv.close();
      if (prevUrl === undefined) delete process.env.KOLBO_API_URL; else process.env.KOLBO_API_URL = prevUrl;
      if (prevKey === undefined) delete process.env.KOLBO_API_KEY; else process.env.KOLBO_API_KEY = prevKey;
      if (prevTimeout === undefined) delete process.env.KOLBO_HTTP_TIMEOUT_MS; else process.env.KOLBO_HTTP_TIMEOUT_MS = prevTimeout;
      delete require.cache[require.resolve(path.join(PKG_ROOT, 'src', 'client.js'))];
    }
    console.log('[smoke] HTTP requests are timeout-bounded OK');
  }

  // 0f. A rate limit nobody can see is a rate limit every batch trips. Two
  // halves, both real failures we shipped: the ticket must ANNOUNCE the cap so a
  // caller paces before it starts, and a 429 on the upload path must be absorbed
  // once using the server's Retry-After instead of surfacing as a failed upload.
  // Bounded on purpose — one retry, and only for a wait the server named.
  {
    const { registerMediaTools } = require(path.join(PKG_ROOT, 'src', 'tools', 'media.js'));
    const ticketTools = {};
    registerMediaTools(
      { tool: (name, description, schema, handler) => { ticketTools[name] = { description, handler }; } },
      { post: async () => ({ token: 't', upload_url: 'https://api.example/mcp/upload', expires_in: 900, rate_limit: { max_uploads: 40, per_seconds: 60 } }) }
    );
    const ticketTool = ticketTools.create_upload_ticket;
    if (!/rate limit/i.test(ticketTool.description)) {
      throw new Error('create_upload_ticket no longer states the upload rate limit — batch callers cannot pace');
    }
    const payload = JSON.parse((await ticketTool.handler({})).content[0].text);
    if (!payload.rate_limit || payload.rate_limit.max_uploads !== 40) {
      throw new Error('create_upload_ticket response dropped rate_limit — the cap is invisible again');
    }
    if (!/429/.test(payload.how_to_upload.pacing || '')) {
      throw new Error('create_upload_ticket no longer tells the caller what to do with a 429');
    }

    let calls = 0;
    const srv = require('http').createServer((req, res) => {
      calls++;
      if (calls === 1) {
        res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '1' });
        return res.end(JSON.stringify({ success: false, error: 'Too many uploads', retry_after_seconds: 1 }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, media: { url: 'https://cdn.example/x.png' } }));
    });
    await new Promise((resolve) => srv.listen(0, resolve));
    const prevUrl = process.env.KOLBO_API_URL;
    const prevKey = process.env.KOLBO_API_KEY;
    try {
      process.env.KOLBO_API_URL = `http://127.0.0.1:${srv.address().port}/api`;
      process.env.KOLBO_API_KEY = 'smoke-dummy';
      delete require.cache[require.resolve(path.join(PKG_ROOT, 'src', 'client.js'))];
      const KolboClient = require(path.join(PKG_ROOT, 'src', 'client.js'));
      const FormData = require('form-data');
      const form = new FormData();
      form.append('file', Buffer.from('x'), { filename: 'x.png', contentType: 'image/png' });
      const out = await new KolboClient({ allowBrowserLogin: false }).postMultipart('/v1/media/upload', form);
      if (!out.success || calls !== 2) {
        throw new Error(`upload did not retry once on 429 (calls=${calls}) — src/client.js must honour Retry-After`);
      }
      // ...and exactly once. A second 429 has to surface, not spin.
      calls = 0;
      const always429 = require('http').createServer((req, res) => {
        calls++;
        res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '1' });
        res.end(JSON.stringify({ success: false, error: 'Too many uploads' }));
      });
      await new Promise((resolve) => always429.listen(0, resolve));
      process.env.KOLBO_API_URL = `http://127.0.0.1:${always429.address().port}/api`;
      delete require.cache[require.resolve(path.join(PKG_ROOT, 'src', 'client.js'))];
      const Client2 = require(path.join(PKG_ROOT, 'src', 'client.js'));
      const form2 = new FormData();
      form2.append('file', Buffer.from('x'), { filename: 'x.png', contentType: 'image/png' });
      let status = null;
      try { await new Client2({ allowBrowserLogin: false }).postMultipart('/v1/media/upload', form2); }
      catch (err) { status = err.status; }
      always429.close();
      if (status !== 429 || calls !== 2) {
        throw new Error(`429 retry is not bounded to one attempt (calls=${calls}, status=${status})`);
      }
    } finally {
      srv.close();
      if (prevUrl === undefined) delete process.env.KOLBO_API_URL; else process.env.KOLBO_API_URL = prevUrl;
      if (prevKey === undefined) delete process.env.KOLBO_API_KEY; else process.env.KOLBO_API_KEY = prevKey;
      delete require.cache[require.resolve(path.join(PKG_ROOT, 'src', 'client.js'))];
    }
    console.log('[smoke] upload rate limit is announced + bounded-retried OK');

    // ─── out-of-credits → upgrade card ─────────────────────────────────────
    // A refusal for credits is the one failure with an obvious next step, so it
    // renders the plans card instead of raw error prose. Both halves matter:
    // the card must carry the shortfall AND must still tell the agent that
    // nothing generated — structuredContent shadows the text on widget hosts,
    // so an agent reading only the object must not think the job ran.
    {
      const { insufficientCreditsResult } = require(path.join(PKG_ROOT, 'src', 'tools', '_shared.js'));
      const { UI } = require(path.join(PKG_ROOT, 'src', 'apps'));

      // Thrown by the real client: a hand-built error hid that the client
      // dropped balance/required, so the card never knew the shortfall.
      const Client = require(path.join(PKG_ROOT, 'src', 'client.js'));
      const realFetch = global.fetch;
      global.fetch = async () => new Response(JSON.stringify({
        success: false,
        error: 'Insufficient credits for image. Your balance is 2, minimum required: 8.',
        code: 'INSUFFICIENT_CREDITS',
        balance: 2,
        required: 8,
        pricing_url: 'https://app.kolbo.ai/pricing',
      }), { status: 403 });
      let err;
      try { await new Client({ apiKey: 'smoke', apiBase: 'https://example.test/api' }).post('/v1/generate/image', {}); }
      catch (e) { err = e; }
      finally { global.fetch = realFetch; }

      const fakeClient = {
        get: async () => ({
          credits: { total: 2 },
          current_plan: { key: 'free-plan', name: 'Free' },
          plans: [{ key: 'plus', name: 'PLUS', interval: 'year', credits: 1000, price: 468, currency: 'usd' }],
          credit_packs: [
            { key: 'pack-l', name: 'Large', interval: 'one_time', credits: 500, price: 40, currency: 'usd' },
            { key: 'pack-xs', name: 'Tiny', interval: 'one_time', credits: 5, price: 1, currency: 'usd' },
            { key: 'pack-s', name: 'Small', interval: 'one_time', credits: 50, price: 5, currency: 'usd' },
          ],
          pricing_url: 'https://app.kolbo.ai/pricing',
        }),
      };

      const card = await insufficientCreditsResult(fakeClient, err);
      if (!card) throw new Error('INSUFFICIENT_CREDITS did not produce an upgrade card');
      const sc = card.structuredContent;
      if (!sc || sc.widget !== 'plans') throw new Error('upgrade card is not the plans widget');
      if (sc.shortfall !== 6) throw new Error(`upgrade card shortfall wrong: ${sc.shortfall}`);
      if (!sc.plans.length) throw new Error('upgrade card carries no plans');
      if (!sc.error || !/_hint/.test(JSON.stringify(Object.keys(sc)))) {
        throw new Error('upgrade card structuredContent omits the refusal reason — an agent reading it would think the generation ran');
      }
      // Packs out-convert plans for users who just ran out (56% vs 17.5% on
      // the web app): the card leads with the SMALLEST pack that covers the
      // shortfall (6 → the 50-credit pack, not the 5 that falls short).
      if (sc.recommended_pack?.key !== 'pack-s' || !sc.recommended_pack.covers_shortfall) {
        throw new Error(`upgrade card should lead with the smallest covering pack, got ${JSON.stringify(sc.recommended_pack)}`);
      }
      if (!JSON.parse(card.content[0].text).recommended_pack?.url) {
        throw new Error('text hosts do not see the recommended pack');
      }
      // Every link out of the card is attributable to it.
      const links = [sc.pricing_url, sc.pack_url, sc.home_url, sc.recommended_pack.url];
      for (const link of links) {
        const u = new URL(link);
        const q = Object.fromEntries(u.searchParams);
        if (u.origin !== 'https://app.kolbo.ai' || q.utm_source !== 'mcp' || q.utm_medium !== 'upgrade_card'
          || q.utm_campaign !== 'out_of_credits' || q.upgrade_entry !== 'mcp_upgrade_card'
          || q.attribution_trigger !== 'mcp_insufficient_credits'
          || q.attribution_link_id !== `mcp_upgrade_card_${q.utm_content}`
          || !/^[\p{L}\p{N}._:-]+$/u.test(q.attribution_link_id)) {
          throw new Error(`untracked upgrade-card link: ${link}`);
        }
      }
      // kolbo-map /pricing only understands ?category=month|annual|one_time.
      if (new URL(sc.pack_url).searchParams.get('category') !== 'one_time') {
        throw new Error(`pack link does not open the credit-pack tab: ${sc.pack_url}`);
      }
      // No pack covers it → the largest pack, flagged as not covering.
      const big = new Error('Insufficient credits.');
      big.code = 'INSUFFICIENT_CREDITS';
      big.data = { balance: 0, required: 9000 };
      const bigCard = await insufficientCreditsResult(fakeClient, big);
      if (bigCard.structuredContent.recommended_pack?.key !== 'pack-l' || bigCard.structuredContent.recommended_pack.covers_shortfall) {
        throw new Error('uncovered shortfall should fall back to the largest pack, marked as not covering');
      }
      // ChatGPT profile (commerce:false) must stay link- and price-free: OpenAI
      // rejected the app for commerce surfaces (and for the pricing iframe).
      const gpt = await insufficientCreditsResult(fakeClient, err, { commerce: false });
      const gptJson = JSON.stringify(gpt);
      if (gpt.structuredContent.widget !== 'generation' || /app.kolbo.ai|recommended_pack|utm_/.test(gptJson)) {
        throw new Error('commerce:false out-of-credits card leaks pricing links or packs');
      }
      if (!gpt.structuredContent.error) throw new Error('commerce:false card lost the refusal reason');
      if (card._meta?.['ui/resourceUri'] !== UI.plans && !JSON.stringify(card).includes('plans.html')) {
        throw new Error('upgrade card does not point at the plans widget resource');
      }
      // Any other error must pass straight through — this path must never
      // swallow a real failure and show a billing card for it.
      const other = new Error('boom');
      other.code = 'SOMETHING_ELSE';
      if (await insufficientCreditsResult(fakeClient, other)) {
        throw new Error('non-credit error was converted into an upgrade card');
      }
      // A dead plans endpoint still has to produce the card, not throw.
      const offline = await insufficientCreditsResult(
        { get: async () => { throw new Error('offline'); } }, err);
      if (!offline || offline.structuredContent.widget !== 'plans') {
        throw new Error('upgrade card must survive a failing plans fetch');
      }
    }
    console.log('[smoke] out-of-credits renders the upgrade card OK');
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kolbo-mcp-smoke-'));
  const installDir = path.join(tmpRoot, 'install');
  fs.mkdirSync(installDir, { recursive: true });

  try {
    // 1. Pack the current source into a tarball in tmpRoot.
    console.log('[smoke] packing tarball...');
    const packOut = sh('npm', ['pack', '--pack-destination', tmpRoot], { cwd: PKG_ROOT });
    // npm pack prints the filename on the last non-empty line of stdout.
    const tarballName = packOut.trim().split('\n').map(l => l.trim()).filter(Boolean).pop();
    const tarballPath = path.join(tmpRoot, tarballName);
    if (!fs.existsSync(tarballPath)) {
      throw new Error(`npm pack produced "${tarballName}" but no file at ${tarballPath}`);
    }

    // 2. Install that tarball into an empty dir — fresh resolution, no lockfile.
    //    This is the same resolution path `npx -y @kolbo/mcp` takes.
    console.log('[smoke] installing into fresh temp dir (this is the real test)...');
    fs.writeFileSync(path.join(installDir, 'package.json'), JSON.stringify({ name: 'kolbo-mcp-smoke-probe', version: '0.0.0', private: true }, null, 2));
    sh('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', '--loglevel=error', tarballPath], { cwd: installDir });

    // 3. Boot the freshly-installed server and verify registration succeeds.
    //    We can't do a full handshake without an MCP client, but we CAN
    //    verify that the process doesn't die during tool registration (which
    //    is what broke 1.2.0). Strategy: spawn, wait BOOT_WAIT_MS, check it's
    //    still alive and hasn't printed "Failed to start".
    const entry = path.join(installDir, 'node_modules', '@kolbo', 'mcp', 'src', 'index.js');
    if (!fs.existsSync(entry)) {
      throw new Error(`Installed package is missing expected entry: ${entry}`);
    }
    console.log('[smoke] booting server (pid will be killed after ~4s)...');
    const child = spawn(process.execPath, [entry], {
      cwd: installDir,
      env: { ...process.env, KOLBO_API_KEY: 'dummy_smoke_test' },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let stderr = '';
    let stdout = '';
    child.stderr.on('data', d => { stderr += d.toString(); });
    child.stdout.on('data', d => { stdout += d.toString(); });

    const exited = new Promise(resolve => child.once('exit', code => resolve(code)));
    const timer = new Promise(resolve => setTimeout(() => resolve('timeout'), BOOT_WAIT_MS));
    const outcome = await Promise.race([exited, timer]);

    if (outcome !== 'timeout') {
      // Process exited before we killed it — that's a bug (it should be
      // blocking on stdio waiting for MCP JSON-RPC frames).
      throw new Error(`server exited on its own with code ${outcome}.\nstderr:\n${stderr}\nstdout:\n${stdout}`);
    }
    // Still alive → registration succeeded → we're good. Kill it.
    child.kill('SIGTERM');
    await exited.catch(() => {});

    if (/Failed to start/i.test(stderr)) {
      throw new Error(`server printed a startup error:\n${stderr}`);
    }

    console.log('[smoke] OK — fresh install boots cleanly, all tools registered.');
  } finally {
    rmrf(tmpRoot);
  }
}

main().catch(err => {
  console.error('[smoke] FAILED:', err.message || err);
  process.exit(1);
});

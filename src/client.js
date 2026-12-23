const fs = require('fs');
const path = require('path');
const os = require('os');
const progress = require('./progress');
const { waitWindowMs } = require('./polling');
const { rewriteTree } = require('./cdn');

const UPSTREAM_NAME = /\b(?:fal(?:\.ai)?|kie(?:\.ai)?|toapis?|kinovi|piapi|yike|goapi|wavespeed|openrouter|cometapi|dashscope|volcengine|laozhang)\b/i;
const UPSTREAM_LABEL = /(^|\|\s*)\s*(?:fal(?:\.ai)?|kie(?:\.ai)?|toapis?|kinovi|piapi|yike|goapi|wavespeed|openrouter|cometapi|dashscope|volcengine|laozhang|bytedance|replicate|pika)\s*:\s*/gi;
const UPSTREAM_TAG = /\[\s*(?:fal(?:\.ai)?|kie(?:\.ai)?|toapis?|kinovi|piapi|yike|goapi|wavespeed|openrouter|cometapi|dashscope|volcengine|laozhang|bytedance|replicate|pika)\s*\]\s*/gi;

function publicApiErrorMessage(value, fallback) {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const stripped = value.replace(UPSTREAM_LABEL, '$1').replace(UPSTREAM_TAG, '').replace(/^\s*\|\s*/, '').trim();
  return (!stripped || UPSTREAM_NAME.test(stripped) || /\bpika\b(?!\s*\d)/i.test(stripped))
    ? fallback
    : stripped;
}

/** The API's list of what exactly was wrong (story blocks, sessions, editor fields), as " (a; b)". */
function publicApiErrorReasons(data) {
  const rows = [data.errors, data.failed, data.details].filter(Array.isArray).flat()
    .filter((row) => row && typeof row.message === 'string');
  if (!rows.length) return '';
  const list = rows.slice(0, 5).map((row) => {
    const label = Number.isInteger(row.index) ? `block ${row.index}` : row.session_id || row.path;
    return `${label ? `${label}: ` : ''}${publicApiErrorMessage(row.message, 'not accepted')}`;
  }).join('; ') + (rows.length > 5 ? `; and ${rows.length - 5} more` : '');
  return ` (${list.length > 500 ? `${list.slice(0, 500)}…` : list})`;
}

function publicApiErrorData(data) {
  if (!data || typeof data !== 'object') return null;
  // The customer's own credits, never a cost of ours. The out-of-credits card needs both
  // numbers to pick a pack; a route calls what is left `balance` or `available`.
  const credits = /(^|_)INSUFFICIENT_CREDITS$/.test(data.code || '');
  const balance = Number.isFinite(data.balance) ? data.balance : data.available;
  return {
    ...(data.code && { code: data.code }),
    ...(credits && Number.isFinite(balance) && { balance }),
    ...(credits && Number.isFinite(data.required) && { required: data.required }),
    ...(credits && typeof data.required_is_minimum === 'boolean' && { required_is_minimum: data.required_is_minimum }),
    ...(typeof data.retryable === 'boolean' && { retryable: data.retryable }),
    ...(data.category && { category: data.category }),
    ...(data.failure && typeof data.failure === 'object' && {
      failure: {
        ...(data.failure.code && { code: data.failure.code }),
        ...(data.failure.category && { category: data.failure.category }),
        ...(typeof data.failure.retryable === 'boolean' && { retryable: data.failure.retryable }),
      }
    }),
  };
}

/**
 * Kolbo API HTTP client wrapper
 *
 * Auth resolution (first match wins):
 *   1. KOLBO_API_KEY env var          — explicit key, always honored
 *   2. CLI auth store (auth.json)     — auto-shared with `kolbo auth login`
 *
 * API base resolution (mirrors CLI partner.ts):
 *   1. KOLBO_API_URL env var          — explicit override
 *   2. KOLBO_API_BASE env var         — same as CLI
 *   3. partner.json on disk           — whitelabel config
 *   4. https://api.kolbo.ai/api       — default
 */

class KolboApiError extends Error {
  constructor(message, { code, status, data } = {}) {
    super(message);
    this.name = 'KolboApiError';
    this.code = code || null;
    this.status = status ?? null; // 0 = no answer at all (NETWORK_ERROR)
    this.data = data || null;
  }
}

// fetch() reports every connection problem as "fetch failed". Status 0 keeps it a passing
// problem for polling.js, so one dropped status read never ends the wait for a paid job.
// Node puts the code on the cause; Bun (Kolbo Code) on the error itself, with a text of its own.
const NEVER_SENT = new Set(['ECONNREFUSED', 'ConnectionRefused', 'FailedToOpenSocket', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);
const NETWORK_CODE = /^(E(?!RR_)|Connection|FailedToOpenSocket)/;
const MAYBE_STARTED = ' If this was a generation, check get_generation_status or list_media before trying again; it may have started.';
/** A plain file upload starts no job, so losing its answer costs nothing: it may simply be sent again. */
const startsWork = (method, reqPath) => method === 'POST' && !/^\/v1\/(media\/upload$|uploads\/)/.test(reqPath);
function networkError(err, url, method, reqPath) {
  if (err.name === 'TypeError' && err.message !== 'fetch failed' && !NETWORK_CODE.test(err.code)) return err; // a bad address, not the network
  const mayHaveStarted = startsWork(method, reqPath) && !NEVER_SENT.has(err.cause?.code || err.code);
  const error = new KolboApiError(
    `Could not reach Kolbo at ${new URL(url).host}. Check the internet connection, VPN or firewall.${mayHaveStarted ? MAYBE_STARTED : ''}`,
    { code: 'NETWORK_ERROR', status: 0 }
  );
  error.cause = err;
  error.mayHaveStarted = mayHaveStarted; // paid tools that answer inline warn about the charge on this
  return error;
}

/** The key, checked before fetch() sees it: fetch answers one it cannot send with a riddle that may contain the key. */
function sendableKey(key) {
  if (/^[\t\r\n ]*[\x21-\x7e]+[\t\r\n ]*$/.test(key)) return key;
  throw new KolboApiError('The Kolbo API key contains a character that does not belong in it (a curly quote, a space or a line break). Copy it again from https://app.kolbo.ai/developer.', { code: 'INVALID_API_KEY' });
}

/** The body as JSON, or undefined for a gateway page or a cut-off answer. Read it before the abort signals are let go. */
const readJson = (response) => response.json().catch((err) => { if (isAbortError(err)) throw err; });

/** An answer that is not the API's JSON. After a submit it says nothing about whether the job started. */
function unreadableAnswer(response, method, reqPath, hint = '') {
  const mayHaveStarted = startsWork(method, reqPath) && (response.ok || response.status >= 500);
  const error = new KolboApiError(
    `${`API error: ${response.status} ${response.statusText}`.trimEnd()}${hint}${mayHaveStarted ? `.${MAYBE_STARTED}` : ''}`,
    { status: response.status, data: null }
  );
  error.mayHaveStarted = mayHaveStarted;
  return error;
}

// Per-REQUEST ceilings. These are not the generation timeouts — a long job is a
// poll LOOP of many short requests, and pollUntilDone only checks its own
// deadline BETWEEN polls. So an individual request that never settles hangs the
// whole tool straight past its declared window, with no error, forever. Bound
// each request instead; the loop keeps its own budget.
const REQUEST_TIMEOUT_MS = Number(process.env.KOLBO_HTTP_TIMEOUT_MS) || 120000;
// Uploads legitimately run long — up to 25MB/file over a slow uplink.
const UPLOAD_TIMEOUT_MS = Number(process.env.KOLBO_UPLOAD_TIMEOUT_MS) || 600000;

// Cloudflare refuses a request body over 100 MB (100,000,000 bytes) in front of these API
// hosts. Each has a DNS-only `upload-` twin that accepts this one route directly
// (kolbo-api cloudflareOrigin.middleware.js; 500 MB there). Other hosts have no twin.
const PROXY_BODY_BYTES = 95 * 1024 * 1024;
function uploadUrl(url, reqPath, bytes) {
  if (reqPath !== '/v1/media/upload' || bytes <= PROXY_BODY_BYTES) return url;
  return url.replace(/^https:\/\/(api|stagingapi|sapirapi)\.kolbo\.ai\//, 'https://upload-$1.kolbo.ai/');
}

// AbortSignal.timeout is Node 18+; package engines already require >=18.
function timeoutSignal(ms) {
  return typeof AbortSignal !== 'undefined' && AbortSignal.timeout
    ? AbortSignal.timeout(ms)
    : undefined;
}

const UPLOAD_CHUNK_BYTES = 1024 * 1024;

/**
 * A form as { bytes, open() }: its exact size, and a stream over the memory it already sits
 * in, so nothing is copied. form-data's own getBuffer() copies everything collected so far
 * for each piece it adds, and fetch copies a Buffer once more: a 400 MB video took 1.7 GB
 * and froze the server for seconds. A stream is read once, so every attempt opens its own.
 */
function multipartBody(form) {
  if (!Array.isArray(form._streams)) {
    const whole = form.getBuffer();
    return { bytes: whole.length, open: () => whole };
  }
  const boundary = form.getBoundary();
  const pieces = [];
  for (const piece of form._streams) {
    if (typeof piece === 'function') continue;
    pieces.push(Buffer.isBuffer(piece) ? piece : Buffer.from(piece));
    // Same rule as getBuffer(): a line break after everything that is not a part header.
    if (typeof piece !== 'string' || piece.substring(2, boundary.length + 2) !== boundary) pieces.push(Buffer.from('\r\n'));
  }
  pieces.push(Buffer.from(form._lastBoundary()));
  const open = () => {
    let index = 0;
    let from = 0;
    return new ReadableStream({
      pull(out) {
        while (index < pieces.length && from >= pieces[index].length) { index++; from = 0; }
        if (index === pieces.length) return out.close();
        out.enqueue(pieces[index].subarray(from, from + UPLOAD_CHUNK_BYTES));
        from += UPLOAD_CHUNK_BYTES;
      },
    });
  };
  return { bytes: pieces.reduce((sum, piece) => sum + piece.length, 0), open };
}

function isAbortError(err) {
  return err && (err.name === 'TimeoutError' || err.name === 'AbortError');
}

function composeSignals(signals) {
  const active = signals.filter(Boolean);
  if (active.length === 0) return { signal: undefined, cleanup: () => {} };
  if (active.length === 1) return { signal: active[0], cleanup: () => {} };

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  for (const item of active) {
    if (item.aborted) {
      controller.abort();
      break;
    }
    item.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => active.forEach(item => item.removeEventListener('abort', onAbort))
  };
}

// ---------------------------------------------------------------------------
// 429 handling
// ---------------------------------------------------------------------------
// A 429 is rejected by the rate-limit middleware BEFORE the handler runs: no
// credits spent, no generation started, nothing half-done. That makes it the
// one status it is safe to replay — but only ONCE, and only when the server
// told us how long to wait. An unbounded backoff loop would hide a real
// capacity problem and stall the tool call past the host's own timeout.
const RETRY_429_MAX_WAIT_S = 65;

function retryAfterSeconds(response) {
  const raw = response.headers.get('retry-after');
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

async function retryOnce429(attempt, maxWaitS = RETRY_429_MAX_WAIT_S) {
  try {
    return await attempt();
  } catch (err) {
    const wait = err && err.status === 429 ? err.retryAfterSeconds : null;
    if (wait === null || wait === undefined || wait > maxWaitS) throw err;
    // The wait can be up to a minute: keepalive every 15s, and a Stop ends it.
    for (let left = (wait + 1) * 1000; left > 0; left -= 15000) {
      await progress.tick();
      await progress.wait(Math.min(left, 15000));
    }
    return attempt();
  }
}

// ---------------------------------------------------------------------------
// Partner / whitelabel resolution (mirrors CLI's brand/partner.ts)
// ---------------------------------------------------------------------------

function readJsonSync(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return null;
  }
}

/**
 * Resolve the API base URL, checking the same sources as the CLI:
 *   1. KOLBO_API_URL / KOLBO_API_BASE env vars
 *   2. partner.json files (KOLBO_PARTNER_PROFILE, XDG_CONFIG_HOME, ~/.config)
 *   3. Default: https://api.kolbo.ai/api
 */
function resolveApiBase() {
  // Env vars take priority
  const fromEnv = process.env.KOLBO_API_URL || process.env.KOLBO_API_BASE;
  if (fromEnv) return fromEnv.replace(/\/$/, '');

  // Partner profile files (same order as CLI)
  const candidates = [];
  if (process.env.KOLBO_PARTNER_PROFILE) {
    candidates.push(process.env.KOLBO_PARTNER_PROFILE);
  }
  const xdgConfig = process.env.XDG_CONFIG_HOME || (
    process.platform === 'win32'
      ? path.join(os.homedir(), '.config')
      : path.join(os.homedir(), '.config')
  );
  candidates.push(path.join(xdgConfig, 'kolbo', 'partner.json'));

  for (const file of candidates) {
    const data = readJsonSync(file);
    if (data && data.apiBase) return data.apiBase.replace(/\/$/, '');
  }

  return 'https://api.kolbo.ai/api';
}

// ---------------------------------------------------------------------------
// CLI auth store reader
// ---------------------------------------------------------------------------

/**
 * XDG data dir — same logic as the `xdg-basedir` npm package the CLI uses.
 * On Windows with Git Bash / MSYS2 this resolves to ~/.local/share (matching
 * what the CLI actually writes to).
 */
function xdgDataDir() {
  if (process.env.XDG_DATA_HOME) return process.env.XDG_DATA_HOME;
  if (process.platform === 'win32') {
    // xdg-basedir on Windows: LOCALAPPDATA → ~/.local/share fallback
    return process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support');
  }
  return path.join(os.homedir(), '.local', 'share');
}

/**
 * Read the Kolbo Code auth store. Kolbo Code writes credentials to
 * <xdg-data>/kolbo/auth.json after device-code login.
 *
 * On Windows (Git Bash / MSYS2) xdg-basedir resolves to ~/.local/share,
 * so we check multiple candidates to be safe.
 */
function readCliAuthKey() {
  const dataDir = xdgDataDir();
  const candidates = [
    path.join(dataDir, 'kolbo', 'auth.json'),
  ];
  // Windows fallback: also check ~/.local/share if LOCALAPPDATA was primary
  if (process.platform === 'win32' && dataDir !== path.join(os.homedir(), '.local', 'share')) {
    candidates.push(path.join(os.homedir(), '.local', 'share', 'kolbo', 'auth.json'));
  }

  // Determine the API host for namespaced auth lookup
  const apiBase = process.env.KOLBO_API_URL || process.env.KOLBO_API_BASE || '';
  let apiHost = null;
  try { apiHost = new URL(apiBase).host; } catch (_) {}
  if (!apiHost) {
    // Check partner.json for the API host
    const partnerCandidates = [];
    if (process.env.KOLBO_PARTNER_PROFILE) partnerCandidates.push(process.env.KOLBO_PARTNER_PROFILE);
    const xdgCfg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
    partnerCandidates.push(path.join(xdgCfg, 'kolbo', 'partner.json'));
    for (const f of partnerCandidates) {
      const p = readJsonSync(f);
      if (p && p.apiBase) { try { apiHost = new URL(p.apiBase).host; } catch (_) {} break; }
    }
  }
  if (!apiHost) apiHost = 'api.kolbo.ai';

  for (const file of candidates) {
    try {
      const auth = JSON.parse(fs.readFileSync(file, 'utf8'));
      // Try namespaced key first (e.g. "kolbo@api.kolbo.ai"), then bare "kolbo"
      const entry = auth[`kolbo@${apiHost}`] || auth.kolbo;
      if (!entry) continue;
      if (entry.type === 'oauth' && entry.refresh) return entry.refresh;
      if (entry.type === 'api' && entry.key) return entry.key;
    } catch (_) {
      // File doesn't exist or isn't valid JSON — try next
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// HTTP client
// ---------------------------------------------------------------------------

class KolboClient {
  /**
   * @param {object} [opts]
   * @param {string} [opts.apiKey]  Explicit key. Takes precedence over env +
   *   auth store. Used by a remote HTTP host that injects the caller's key per
   *   request (one KolboClient per request) instead of reading a process-wide
   *   env var. When set, the auth-store 401 refresh path is disabled — the host
   *   owns the key lifecycle.
   * @param {string} [opts.apiBase] Explicit API base URL override.
   * @param {boolean} [opts.waitOnRateLimit] GET and POST sit out the per-minute limit once
   *   (see request()). Only for a host that passes the user's Stop on to a running call.
   */
  constructor(opts = {}) {
    this.baseUrl = opts.apiBase ? String(opts.apiBase).replace(/\/$/, '') : resolveApiBase();
    // One shared object, not plain fields: withLocalRehost() wraps this client with
    // Object.create(), so a key set through the wrapper must reach the client under it.
    // source: 'host' (injected per request) | 'env' | 'store' | 'login' (this process).
    const envKey = process.env.KOLBO_API_KEY || null;
    this._auth = {
      key: opts.apiKey || envKey || readCliAuthKey(),
      source: opts.apiKey ? 'host' : envKey ? 'env' : 'store',
      login: null, // the sign-in in progress
    };
    // Local stdio servers (raw `npx @kolbo/mcp` in Claude Desktop / Code / Cursor)
    // may start with no key and log in via the browser on first use. Disabled when:
    //   - the host opts out (remote HTTP connector passes allowBrowserLogin:false —
    //     it always injects the caller's key, and opening a browser on a server is
    //     nonsensical), or
    //   - we're spawned by Kolbo Code (it sets KOLBO_CALLER_SESSION_ID and runs its
    //     OWN in-app sign-in off the [KOLBO_AUTH_MISSING] error — don't double up).
    this._allowBrowserLogin =
      opts.allowBrowserLogin !== undefined
        ? opts.allowBrowserLogin
        : !process.env.KOLBO_CALLER_SESSION_ID;

    // Below the shortest host limit (60s), so the user gets the link, not a timeout.
    this._loginWaitMs = 40000;
    this._waitOnRateLimit = opts.waitOnRateLimit === true;
    // Over the hosted connector the host drops a call after 60s: an upload must go out before that.
    this._maxUploadWaitS = Math.min(RETRY_429_MAX_WAIT_S, waitWindowMs(opts) / 1000);

    if (!this.apiKey && !this._allowBrowserLogin) {
      throw new Error(
        'Kolbo API key not found. Sign in to Kolbo to continue. [KOLBO_AUTH_MISSING]'
      );
    }
    // When allowBrowserLogin is on and there's no key yet, we DON'T throw —
    // the first request triggers an interactive browser login (see _ensureLogin).
  }

  get apiKey() { return this._auth.key; }
  set apiKey(key) { this._auth.key = key; }

  /**
   * Ensure we have a key before a request. If none, run the browser login.
   */
  async _ensureLogin() {
    if (this.apiKey) return;
    if (!this._allowBrowserLogin) {
      throw new Error('Kolbo API key not found. Sign in to Kolbo to continue. [KOLBO_AUTH_MISSING]');
    }
    await this._login();
  }

  /** A key the user typed into their config can only be replaced there. Kolbo Code sets its own. */
  _envKeyHint() {
    return this._auth.source === 'env' && this._allowBrowserLogin
      ? ' The key in KOLBO_API_KEY was refused: create a new one at https://app.kolbo.ai/developer, or remove KOLBO_API_KEY to sign in with your browser.'
      : '';
  }

  /**
   * Browser login, single-flight: concurrent calls share one login window. A call stops
   * waiting after _loginWaitMs and hands over the link; the sign-in itself goes on, and
   * the next call joins it or uses its key.
   */
  async _login() {
    const auth = this._auth;
    if (!auth.login) {
      const { browserLogin } = require('./auth');
      auth.loginUrl = null;
      auth.login = browserLogin({ apiBase: this.baseUrl, onUrl: (url) => { auth.loginUrl = url; } })
        .then((key) => { auth.key = key; auth.source = 'login'; })
        .finally(() => { auth.login = null; });
    }
    let timer;
    const waited = new Promise((resolve) => { timer = setTimeout(resolve, this._loginWaitMs, true); });
    try {
      // race() also takes a refusal that comes after this call gave up.
      if (!await Promise.race([auth.login, waited])) return;
    } finally { clearTimeout(timer); }
    throw new KolboApiError(auth.loginUrl
      ? `Kolbo is waiting for you to sign in. Open this link in your browser, click Allow, then ask again: ${auth.loginUrl}`
      : 'The Kolbo sign-in page is taking too long to load. Ask again in a moment.', { code: 'LOGIN_PENDING' });
  }

  /**
   * On 401, re-read the CLI auth store in case the user re-authenticated
   * since the MCP server started. Returns true if a new key was found.
   */
  _tryRefreshKey() {
    const fresh = readCliAuthKey();
    if (!fresh || fresh === this.apiKey) return false;
    this.apiKey = fresh;
    this._auth.source = 'store';
    return true;
  }

  /**
   * Run a request; when the server refuses the key, get a working one and retry ONCE.
   * A 401 is refused before the route runs, so replaying a paid submit is safe. Saved
   * logins die on a password change and after a year: take a newer key from the auth
   * store, else sign in again. Never for a key the host injected (the host owns it)
   * or the user typed.
   * `background` reads (cards repeat a status read on a timer) never open a browser, and
   * neither does a 401 a route passed on from somewhere else (err.keyRefused is unset).
   */
  async _withAuth(attempt, { background = false } = {}) {
    const auth = this._auth;
    if (!auth.key) await this._ensureLogin();
    const usedKey = auth.key;
    try {
      return await attempt();
    } catch (err) {
      // A key the user typed names the account to bill: a saved login may be another one.
      const typed = auth.source === 'env' && this._allowBrowserLogin;
      if (err?.status !== 401 || auth.source === 'host' || typed || require('./usd').refusal(err)) throw err;
      // Another call may have replaced the key while this one was in flight.
      if (auth.key === usedKey && !this._tryRefreshKey()) {
        if (background || !err.keyRefused || !this._allowBrowserLogin) throw err;
        await this._login();
      }
      return attempt();
    }
  }

  async request(method, reqPath, body = null, requestOptions = {}) {
    const attempt = () => this._withAuth(
      () => this._doRequest(method, reqPath, body, requestOptions),
      { background: method === 'GET' && /\/status(\?|$)/.test(reqPath) }
    );
    // Waiting means a paid job can start up to a minute after the call was made. The hosted
    // connector has no room for that (its host gives up at 60s, and image and audio calls also
    // wait for the result), and a host that embeds the tools may not pass on a Stop, so only
    // the stdio server turns it on. `retry429: false` is for reads that must answer at once:
    // status checks, and lookups that only decorate a card.
    const waits = this._waitOnRateLimit && requestOptions.retry429 !== false && (method === 'GET' || method === 'POST');
    return waits ? retryOnce429(attempt) : attempt();
  }

  async _doRequest(method, reqPath, body = null, requestOptions = {}) {
    const url = `${this.baseUrl}${reqPath}`;
    const headers = {
      'X-API-Key': sendableKey(this.apiKey),
      'Content-Type': 'application/json'
    };
    // Stable per-app-launch identifier from the parent process (Kolbo Code
    // sets this in the MCP env when spawning us). kolbo-api tags every
    // CreditUsage record with it so the desktop UI and the get_session_usage
    // tool can aggregate spend without enumerating individual generations.
    const callerSessionId = process.env.KOLBO_CALLER_SESSION_ID;
    if (callerSessionId) {
      headers['X-Kolbo-Caller-Session-Id'] = callerSessionId;
    }
    const options = {
      method,
      headers,
    };

    if (body) {
      options.body = JSON.stringify(body);
    }

    const callerSignal = requestOptions.ignoreCallerSignal ? null : progress.signal();
    const requestTimeoutMs = requestOptions.timeoutMs || REQUEST_TIMEOUT_MS;
    const composed = composeSignals([callerSignal, timeoutSignal(requestTimeoutMs)]);
    options.signal = composed.signal;

    let response, data;
    try {
      response = await fetch(url, options);
      data = await readJson(response);
    } catch (err) {
      if (isAbortError(err)) {
        if (callerSignal?.aborted) {
          throw new KolboApiError(
            `Request cancelled by caller: ${method} ${reqPath}`,
            { code: 'REQUEST_CANCELLED', status: 499 }
          );
        }
        throw new KolboApiError(
          `Request timed out after ${requestTimeoutMs / 1000}s: ${method} ${reqPath}. ` +
          'The job may still be running server-side — poll get_generation_status before retrying. ' +
          'Raise KOLBO_HTTP_TIMEOUT_MS if this is a legitimately slow endpoint.',
          { code: 'REQUEST_TIMEOUT', status: 504 }
        );
      }
      throw networkError(err, url, method, reqPath);
    } finally {
      composed.cleanup();
    }

    if (data === undefined) throw unreadableAnswer(response, method, reqPath);

    if (!response.ok || data.success === false) {
      // Some routes answer { error: { code, message } } instead of { error, code }.
      if (data.error && typeof data.error === 'object') data = { ...data, code: data.code || data.error.code, error: data.error.message };
      const message = publicApiErrorMessage(
        data.error || data.message,
        `The Kolbo request could not be completed (HTTP ${response.status}).`
      ) + publicApiErrorReasons(data);
      const code = data.code || null;
      let fullMessage = code ? `${message} [${code}]` : message;
      if (response.status === 401) {
        // Tag the message so the Kolbo Code parent process can intercept this error before the
        // agent sees it — trigger the in-app reconnect flow, refresh the key,
        // and transparently retry the tool call. Never instruct the user to
        // open a terminal: most users run Kolbo Code as a desktop / web app
        // and have no terminal context.
        fullMessage = `${fullMessage}${this._envKeyHint()} [KOLBO_AUTH_EXPIRED]`;
      }
      const apiError = new KolboApiError(fullMessage, {
        code,
        status: response.status,
        data: publicApiErrorData(data)
      });
      // kolbo-api's key check, and only it, sends `tokenExpired` with a 401.
      if (response.status === 401) apiError.keyRefused = typeof data.tokenExpired === 'boolean';
      if (response.status === 429) apiError.retryAfterSeconds = retryAfterSeconds(response);
      throw apiError;
    }

    const generationId = data?.generation_id || data?.generationId;
    if (method === 'POST' && generationId) {
      await progress.generation(generationId);
      if (!requestOptions.suppressGenerationTracking) {
        progress.trackGeneration(generationId, () => this._cancelAfterCallerAbort(generationId));
      }
    }
    return rewriteTree(data);
  }

  async _cancelAfterCallerAbort(generationId) {
    try {
      await this._doRequest(
        'POST',
        `/v1/generate/${encodeURIComponent(generationId)}/cancel`,
        {},
        {
          ignoreCallerSignal: true,
          suppressGenerationTracking: true,
          timeoutMs: 30000
        }
      );
    } catch (_) {
      // The host has already cancelled the visible tool call. This is a
      // best-effort cleanup and must never become an unhandled rejection.
    }
  }

  async post(reqPath, body, requestOptions) {
    return this.request('POST', reqPath, body, requestOptions);
  }

  async get(reqPath, requestOptions) {
    return this.request('GET', reqPath, null, requestOptions);
  }

  async put(reqPath, body = null) {
    return this.request('PUT', reqPath, body);
  }

  async patch(reqPath, body = null) {
    return this.request('PATCH', reqPath, body);
  }

  async delete(reqPath, body = null) {
    return this.request('DELETE', reqPath, body);
  }

  // Uploads are the one thing agents genuinely do in a tight loop (`upload_media`
  // per file), so a batch trips 429 long before the user's patience does. Absorb
  // exactly one of those, honouring the server's Retry-After. On for every host.
  async postMultipart(reqPath, formData) {
    return this._multipart('POST', reqPath, formData);
  }

  async putMultipart(reqPath, formData) {
    return this._multipart('PUT', reqPath, formData);
  }

  async _multipart(method, reqPath, formData) {
    const body = multipartBody(formData);
    return retryOnce429(() => this._withAuth(() => this._doMultipart(method, reqPath, formData, body)), this._maxUploadWaitS);
  }

  async _doMultipart(method, reqPath, formData, body) {
    const headers = {
      'X-API-Key': sendableKey(this.apiKey),
      ...formData.getHeaders()
    };
    // Same caller-session header as JSON requests — see _doRequest.
    const callerSessionId = process.env.KOLBO_CALLER_SESSION_ID;
    if (callerSessionId) {
      headers['X-Kolbo-Caller-Session-Id'] = callerSessionId;
    }

    // Never the form itself: Node's built-in fetch (undici) can't consume legacy
    // Node.js streams from the `form-data` package, causing "fetch failed" on
    // local file uploads. The length keeps the request from going out chunked.
    headers['Content-Length'] = String(body.bytes);
    const url = uploadUrl(`${this.baseUrl}${reqPath}`, reqPath, body.bytes);

    const callerSignal = progress.signal();
    const composed = composeSignals([callerSignal, timeoutSignal(UPLOAD_TIMEOUT_MS)]);
    let response, data;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: body.open(),
        duplex: 'half', // fetch asks for it with a stream
        // The key is a header. Without this, Node 24.14 reports a 401 to a stream as
        // "fetch failed", and a new sign-in is never picked up.
        credentials: 'omit',
        signal: composed.signal
      });
      data = await readJson(response);
    } catch (err) {
      if (isAbortError(err)) {
        if (callerSignal?.aborted) {
          throw new KolboApiError(
            `Upload cancelled by caller: ${method} ${reqPath}`,
            { code: 'REQUEST_CANCELLED', status: 499 }
          );
        }
        throw new KolboApiError(
          `Upload timed out after ${UPLOAD_TIMEOUT_MS / 1000}s: ${method} ${reqPath} ` +
          `(${Math.round(body.bytes / 1024)}KB). Raise KOLBO_UPLOAD_TIMEOUT_MS for slow links.`,
          { code: 'UPLOAD_TIMEOUT', status: 504 }
        );
      }
      throw networkError(err, url, method, reqPath);
    } finally {
      composed.cleanup();
    }

    if (data === undefined) {
      const hint = response.status === 413 && reqPath !== '/v1/media/upload'
        ? '. The file is too large to send with this call: upload it with upload_media first, then pass the URL it returns' : '';
      throw unreadableAnswer(response, method, reqPath, hint);
    }

    if (!response.ok || data.success === false) {
      // Some routes answer { error: { code, message } } instead of { error, code }.
      if (data.error && typeof data.error === 'object') data = { ...data, code: data.code || data.error.code, error: data.error.message };
      const message = publicApiErrorMessage(
        data.error || data.message,
        `The Kolbo request could not be completed (HTTP ${response.status}).`
      ) + publicApiErrorReasons(data);
      const code = data.code || null;
      let fullMessage = code ? `${message} [${code}]` : message;
      if (response.status === 401) {
        // Multipart uploads: same auth-expired contract as _doRequest. The
        // Kolbo Code parent process intercepts [KOLBO_AUTH_EXPIRED] and runs
        // the in-app reconnect flow — no terminal command needed.
        fullMessage = `${fullMessage}${this._envKeyHint()} [KOLBO_AUTH_EXPIRED]`;
      }
      const apiError = new KolboApiError(fullMessage, {
        code,
        status: response.status,
        data: publicApiErrorData(data)
      });
      // kolbo-api's key check, and only it, sends `tokenExpired` with a 401.
      if (response.status === 401) apiError.keyRefused = typeof data.tokenExpired === 'boolean';
      if (response.status === 429) apiError.retryAfterSeconds = retryAfterSeconds(response);
      throw apiError;
    }

    const generationId = data?.generation_id || data?.generationId;
    if (generationId) {
      await progress.generation(generationId);
      progress.trackGeneration(generationId, () => this._cancelAfterCallerAbort(generationId));
    }
    return rewriteTree(data);
  }
}

module.exports = KolboClient;
module.exports.KolboApiError = KolboApiError;
module.exports.publicApiErrorMessage = publicApiErrorMessage;
module.exports.networkError = networkError;
module.exports.sendableKey = sendableKey;

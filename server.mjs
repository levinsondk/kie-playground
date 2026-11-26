import express from 'express';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { parseEnv } from 'node:util';
import { ALLOWED_IMAGE_MIMES, ApiError, MIME_EXTENSIONS, isPublicAddress } from './lib/common.mjs';
import { PROVIDER_LIST, getProvider, mergeCatalog, providerOfModel, publicProviderMeta } from './lib/providers/index.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const defaultEnvFile = path.join(root, '.env');
const runtime = process.env.STORAGE_DIR ? path.resolve(process.env.STORAGE_DIR) : path.join(root, 'data/runtime');
const bundledCatalogPath = path.join(root, 'data/catalog.json');
const catalogDataDir = process.env.CATALOG_DATA_DIR ? path.resolve(process.env.CATALOG_DATA_DIR) : null;

// This machine's addresses on the local network.
const networkAddresses = () => Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal).map(a => a.address);
const isLoopbackIp = ip => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip);

const LOGIN_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0"/>
<meta name="theme-color" content="#171819"/>
<title>Sign in — Image Playground</title>
<style>
  :root{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#d8dadb;background:#191a1b;color-scheme:dark}
  *{box-sizing:border-box}body{margin:0;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:20px}
  .card{width:100%;max-width:380px;background:#232725;border:1px solid #414844;border-radius:12px;padding:28px;box-shadow:0 20px 60px #0006}
  .brand{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:600;margin-bottom:20px;color:#e3e7e4}
  .mark{width:28px;height:28px;border-radius:6px;background:#d9ddd7;color:#171a17;display:grid;place-items:center;font-weight:700;font-size:16px}
  h1{font-size:21px;font-weight:500;margin:0 0 8px;letter-spacing:-.4px}
  p{font-size:13px;color:#96a49e;margin:0 0 20px;line-height:1.55}
  label{display:block;font-size:13px;margin-bottom:7px;color:#cbd2cf}
  input{width:100%;padding:10px 12px;border-radius:6px;border:1px solid #3c4240;background:#1b1f1e;color:#e8ecea;font:inherit;font-size:14px}
  input:focus{outline:none;border-color:#91a87e;box-shadow:0 0 0 2px #c5f29a18}
  button{margin-top:16px;width:100%;padding:11px;border-radius:6px;border:0;background:#c5f29a;color:#232d1c;font:inherit;font-weight:650;font-size:14px;cursor:pointer}
  button:hover:not(:disabled){background:#d4ffad}button:disabled{opacity:.5;cursor:not-allowed}
  .err{margin-top:12px;padding:10px 12px;border-radius:6px;background:#3a2927;border:1px solid #65403a;color:#edb5ae;font-size:13px;display:none}
</style>
</head>
<body>
  <main class="card">
    <div class="brand"><span class="mark">P</span><span>Image Playground</span></div>
    <h1>Sign in</h1>
    <p>Enter your access passcode to unlock this playground.</p>
    <form id="f">
      <label for="t">Access passcode</label>
      <input id="t" name="token" type="password" autocomplete="current-password" autofocus required placeholder="Passcode or access token"/>
      <div id="e" class="err" role="alert"></div>
      <button id="b" type="submit">Continue</button>
    </form>
  </main>
  <script>
    const f=document.getElementById('f'),t=document.getElementById('t'),e=document.getElementById('e'),b=document.getElementById('b');
    f.addEventListener('submit',async ev=>{
      ev.preventDefault();e.style.display='none';b.disabled=true;b.textContent='Checking…';
      try{
        const r=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:t.value.trim()})});
        if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.error||'Invalid passcode');}
        location.replace('/');
      }catch(err){e.textContent=err.message;e.style.display='block';b.disabled=false;b.textContent='Continue';t.focus();}
    });
  </script>
</body>
</html>`;

export async function createApp({
  fetchImpl = fetch,
  envFile = defaultEnvFile,
  storageDir = runtime,
  catalogFile = null,
  lan = false,
  publicHosts = null,
  passcode = null,
  useProcessEnv = envFile === defaultEnvFile,
} = {}) {
  const app = express();
  app.disable('x-powered-by');

  const allowedPublicHosts = (publicHosts ?? (process.env.PUBLIC_HOST || process.env.ALLOWED_HOSTS || '').split(','))
    .map(h => h.trim().toLowerCase())
    .filter(Boolean);
  const isHosted = allowedPublicHosts.length > 0;
  if (isHosted || process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

  const historyPath = path.join(storageDir, 'jobs.json');
  const workspacePath = path.join(storageDir, 'workspace.json');
  const refsDir = path.join(storageDir, 'refs');
  await fs.mkdir(storageDir, { recursive: true, mode: 0o700 });
  await fs.mkdir(refsDir, { recursive: true, mode: 0o700 });

  // .env is created empty for local users to fill in, and read whenever a key is needed so edits apply without a restart.
  if (!isHosted || envFile !== defaultEnvFile) {
    await fs.writeFile(
      envFile,
      '# API keys for this playground. Keys entered in the UI override .env until the server restarts.\nKIE_API_KEY=\nARK_API_KEY=\n',
      { mode: 0o600, flag: 'wx' },
    ).catch(e => { if (e.code !== 'EEXIST') throw e; });
  }

  const readEnvMap = () => {
    try { return parseEnv(readFileSync(envFile, 'utf8')); } catch { return {}; }
  };

  const readEnvVar = name => {
    const fileVal = readEnvMap()[name]?.trim();
    if (fileVal) return fileVal;
    if (useProcessEnv && process.env[name]?.trim()) return process.env[name].trim();
    return '';
  };

  const envKeyFor = provider => {
    for (const name of provider.envVars || []) {
      const value = readEnvVar(name);
      if (value) return value;
    }
    return '';
  };

  // Per-provider in-memory state (UI override key, cached credits, region/config).
  const providerState = Object.fromEntries(PROVIDER_LIST.map(provider => [provider.id, {
    apiKey: '',
    credits: null,
    region: provider.id === 'byteplus' ? (readEnvVar('ARK_REGION') || provider.defaultRegion) : undefined,
  }]));

  const providerConfig = provider => {
    const state = providerState[provider.id];
    if (provider.id === 'byteplus') {
      const baseUrl = readEnvVar('ARK_BASE_URL');
      return { region: state.region || provider.defaultRegion, ...(baseUrl ? { baseUrl } : {}) };
    }
    return {};
  };

  const keyFor = provider => providerState[provider.id].apiKey || envKeyFor(provider);
  const needKey = provider => {
    const key = keyFor(provider);
    if (!key) throw new ApiError(`Connect your ${provider.name} API key first`, 401);
    return key;
  };

  const connectionFor = provider => {
    const state = providerState[provider.id];
    const hasEnv = Boolean(envKeyFor(provider));
    return {
      ...publicProviderMeta(provider),
      connected: Boolean(state.apiKey) || hasEnv,
      credits: state.credits,
      override: Boolean(state.apiKey),
      envKey: hasEnv,
      ...(provider.regions ? { region: state.region || provider.defaultRegion } : {}),
    };
  };

  const allConnections = () => Object.fromEntries(PROVIDER_LIST.map(p => [p.id, connectionFor(p)]));

  // Access token / passcode for LAN or hosted deployments.
  let accessToken = (passcode ?? (useProcessEnv ? readEnvVar('ACCESS_PASSCODE') : '')).trim();
  const requireAuth = Boolean(accessToken) || lan || isHosted;
  if (requireAuth && !accessToken) {
    const tokenPath = path.join(storageDir, 'access-token');
    accessToken = await fs.readFile(tokenPath, 'utf8').then(text => text.trim(), () => '');
    if (!accessToken) {
      accessToken = crypto.randomBytes(18).toString('base64url');
      await fs.writeFile(tokenPath, accessToken, { mode: 0o600 });
    }
  }
  app.locals.accessToken = accessToken;

  const tokenMatches = value => {
    const given = Buffer.from(typeof value === 'string' ? value : '');
    const wanted = Buffer.from(accessToken);
    return wanted.length > 0 && given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
  };

  let jobs = [];
  let refreshing = false;
  try { jobs = JSON.parse(await fs.readFile(historyPath, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }

  let workspace = null;
  try { workspace = JSON.parse(await fs.readFile(workspacePath, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }

  // Files are written one at a time through a temporary file, so a crash never leaves half of one.
  let saveChain = Promise.resolve();
  const save = (file, data) => {
    const text = JSON.stringify(data, null, 2);
    saveChain = saveChain.catch(() => {}).then(async () => {
      await fs.writeFile(`${file}.tmp`, text, { mode: 0o600 });
      await fs.rename(`${file}.tmp`, file);
    });
    return saveChain;
  };
  const saveJobs = () => save(historyPath, jobs);

  async function readBaseCatalog() {
    if (catalogFile) return JSON.parse(await fs.readFile(catalogFile, 'utf8'));
    if (catalogDataDir) {
      const dynamicCatalog = path.join(catalogDataDir, 'catalog.json');
      try { return JSON.parse(await fs.readFile(dynamicCatalog, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    return JSON.parse(await fs.readFile(bundledCatalogPath, 'utf8'));
  }

  async function catalog() {
    return mergeCatalog(await readBaseCatalog());
  }

  const publicJob = job => {
    const { providerTaskId, ...rest } = job;
    return { provider: job.provider || 'kie', ...rest };
  };
  const getJob = id => {
    const job = jobs.find(j => j.id === id);
    if (!job) throw new ApiError('Task not found', 404);
    return job;
  };

  const refPath = id => path.join(refsDir, `${id}.image`);
  const readLocalReference = async refUrl => {
    const match = /^\/api\/reference\/([0-9a-f-]{36})$/i.exec(refUrl);
    if (!match) throw new ApiError('Invalid local reference URL', 400);
    const id = match[1];
    try {
      const [buffer, metaText] = await Promise.all([
        fs.readFile(refPath(id)),
        fs.readFile(`${refPath(id)}.json`, 'utf8'),
      ]);
      const meta = JSON.parse(metaText);
      return { buffer, mime: meta.mime, filename: meta.filename || 'reference.png' };
    } catch {
      throw new ApiError('Uploaded reference image was not found on the server. Upload it again.', 404);
    }
  };

  const cookieOptions = req => {
    const secure = req.secure || req.get('X-Forwarded-Proto') === 'https';
    return { httpOnly: true, sameSite: 'lax', ...(secure ? { secure: true } : {}), maxAge: 365 * 864e5 };
  };

  app.use((req, res, next) => {
    const host = (req.hostname || '').toLowerCase();
    const hostAllowed =
      ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(host) ||
      (accessToken && networkAddresses().includes(host)) ||
      allowedPublicHosts.includes(host);
    if (!hostAllowed) return res.status(403).json({ error: 'Host not allowed' });

    const directLoopback = isLoopbackIp(req.socket.remoteAddress) && !req.get('X-Forwarded-For') && !allowedPublicHosts.includes(host);

    // Health check on direct loopback stays open for Docker healthchecks.
    if (req.path === '/api/health' && directLoopback) return next();

    if (requireAuth && !directLoopback) {
      const cookie = req.get('Cookie')?.match(/(?:^|;\s*)kie_access=([^;]*)/)?.[1];
      const time = new Date().toISOString();
      if (req.path === '/api/auth/login' && req.method === 'POST') {
        // Login handler validates token below.
      } else if (tokenMatches(req.query.token)) {
        res.cookie('kie_access', accessToken, cookieOptions(req));
        console.log(`${time} signed in ${req.ip || req.socket.remoteAddress}`);
        if (isHosted && req.method === 'GET' && !req.path.startsWith('/api/')) {
          return res.redirect(302, req.path || '/');
        }
      } else if (!tokenMatches(cookie)) {
        console.log(`${time} refused ${req.method} ${req.path} from ${req.ip || req.socket.remoteAddress}: ${req.query.token ? 'wrong token' : cookie ? 'wrong cookie' : 'no token or cookie'}`);
        if (req.path.startsWith('/api/')) {
          return res.status(401).json({ error: 'Authentication required' });
        }
        if (isHosted) {
          res.set('Cache-Control', 'no-store');
          return res.status(401).type('html').send(LOGIN_HTML);
        }
        return res.status(401).type('text').send('Open the link the Playground server printed for this network.');
      }
    }

    if (req.path.startsWith('/api/')) {
      res.set('Cache-Control', 'no-store');
      const origin = req.get('Origin');
      const reqHost = req.get('Host');
      if ((origin && origin !== `http://${reqHost}` && origin !== `https://${reqHost}`) || req.get('Sec-Fetch-Site') === 'cross-site') {
        return res.status(403).json({ error: 'Cross-origin access denied' });
      }
    }
    next();
  });

  app.use('/api', express.json({ limit: '2mb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.post('/api/auth/login', (req, res) => {
    if (!requireAuth) return res.json({ ok: true });
    const given = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!tokenMatches(given)) throw new ApiError('Invalid passcode', 401);
    res.cookie('kie_access', accessToken, cookieOptions(req));
    res.json({ ok: true });
  });

  app.post('/api/auth/logout', (req, res) => {
    res.clearCookie('kie_access', { httpOnly: true, sameSite: 'lax' });
    res.json({ ok: true });
  });

  app.get('/api/meta', (req, res) => res.json({
    hosted: isHosted,
    host: isHosted ? allowedPublicHosts[0] : 'local',
    authEnabled: requireAuth,
  }));

  app.get('/api/catalog', async (req, res) => res.json(await catalog()));

  app.post('/api/catalog/refresh', async (req, res, next) => {
    if (refreshing) throw new ApiError('Catalog refresh already running', 409);
    refreshing = true;
    try {
      await new Promise((resolve, reject) => {
        const env = {
          ...process.env,
          KIE_API_KEY: '',
          ARK_API_KEY: '',
          BYTEPLUS_API_KEY: '',
          ...(catalogDataDir ? { CATALOG_DATA_DIR: catalogDataDir } : {}),
        };
        const child = spawn(process.execPath, ['scripts/sync-catalog.mjs'], {
          cwd: root,
          stdio: ['ignore', 'pipe', 'pipe'],
          env,
        });
        let stderr = '';
        child.stderr.on('data', d => { stderr = (stderr + d).slice(-1500); });
        child.stdout.resume();
        const timer = setTimeout(() => {
          child.kill('SIGTERM');
          reject(new Error('Catalog refresh timed out; the previous catalog is intact'));
        }, 240000);
        child.on('error', e => { clearTimeout(timer); reject(e); });
        child.on('exit', code => {
          clearTimeout(timer);
          code === 0 ? resolve() : reject(new Error(`Catalog refresh failed; previous catalog retained. ${stderr}`));
        });
      });
      res.json(await catalog());
    } catch (e) {
      next(new ApiError(e.message, 502));
    } finally {
      refreshing = false;
    }
  });

  // Multi-provider connection endpoints.
  app.get('/api/connections', (req, res) => res.json(allConnections()));

  app.post('/api/connections/:provider', async (req, res) => {
    const provider = getProvider(req.params.provider);
    const state = providerState[provider.id];
    const hasKey = typeof req.body?.key === 'string' && req.body.key.trim().length > 0;
    const region = typeof req.body?.region === 'string' ? req.body.region.trim() : '';

    if (region && provider.regions) {
      if (!provider.regions.some(r => r.id === region)) throw new ApiError(`Unknown region: ${region}`, 400);
      state.region = region;
    }

    if (hasKey) {
      const key = req.body.key.trim().replace(/^Bearer\s+/i, '');
      if (!key || key.length > 4096 || /[\r\n]/.test(key)) throw new ApiError('Enter a valid API key');
      const result = await provider.validateKey(key, { fetchImpl, config: providerConfig(provider) });
      state.apiKey = key;
      state.credits = result.credits ?? null;
    } else if (!region) {
      throw new ApiError('Enter a valid API key');
    }
    res.json(connectionFor(provider));
  });

  app.delete('/api/connections/:provider', (req, res) => {
    const provider = getProvider(req.params.provider);
    providerState[provider.id].apiKey = '';
    providerState[provider.id].credits = null;
    res.json(connectionFor(provider));
  });

  app.get('/api/credits/:provider', async (req, res) => {
    const provider = getProvider(req.params.provider);
    if (!provider.supportsCredits || !provider.getCredits) return res.json({ credits: null });
    const credits = await provider.getCredits(needKey(provider), { fetchImpl, config: providerConfig(provider) });
    providerState[provider.id].credits = credits;
    res.json({ credits });
  });

  // Legacy single-provider (Kie) aliases kept for backwards compatibility.
  const legacyKieConnection = () => {
    const c = connectionFor(getProvider('kie'));
    return { connected: c.connected, credits: c.credits, override: c.override, envKey: c.envKey };
  };
  app.get('/api/connection', (req, res) => res.json(legacyKieConnection()));
  app.post('/api/connection', async (req, res) => {
    const provider = getProvider('kie');
    const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
    if (!key || key.length > 4096 || /[\r\n]/.test(key)) throw new ApiError('Enter a valid API key');
    const result = await provider.validateKey(key, { fetchImpl });
    providerState.kie.apiKey = key;
    providerState.kie.credits = result.credits;
    res.json(legacyKieConnection());
  });
  app.delete('/api/connection', (req, res) => {
    providerState.kie.apiKey = '';
    providerState.kie.credits = null;
    res.json(legacyKieConnection());
  });
  app.get('/api/credits', async (req, res) => {
    const provider = getProvider('kie');
    const credits = await provider.getCredits(needKey(provider), { fetchImpl });
    providerState.kie.credits = credits;
    res.json({ credits });
  });

  app.get('/api/workspace', (req, res) => res.json(workspace));
  app.put('/api/workspace', async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) throw new ApiError('The workspace must be an object');
    workspace = req.body;
    await save(workspacePath, workspace);
    res.json({ ok: true });
  });

  app.get('/api/jobs', (req, res) => res.json(jobs.map(publicJob)));

  const findModel = async id => {
    const model = (await catalog()).models.find(m => m.id === id);
    if (!model) throw new ApiError('Unknown model; refresh the catalog', 422);
    return model;
  };

  const cacheFile = (job, index) => path.join(storageDir, `${job.id}-${index}.image`);
  const inFlight = new Map();
  let submitting = false;

  async function submit(model, input, options, slot) {
    const provider = providerOfModel(model);
    const key = needKey(provider);
    if (submitting) throw new ApiError('A request is already being submitted', 409);
    const config = providerConfig(provider);
    const payload = provider.buildPayload(model, input, options, { config });
    submitting = true;
    try {
      const now = new Date().toISOString();
      if (provider.mode === 'sync') {
        const job = {
          id: crypto.randomUUID(),
          provider: provider.id,
          model: model.id,
          modelName: model.name,
          input: input || {},
          options: options || {},
          ...(slot && { slot }),
          state: 'generating',
          createdAt: now,
          updatedAt: now,
          urls: [],
        };
        jobs.unshift(job);
        await saveJobs();
        // Run synchronous provider call in background so reverse proxies / Cloudflare never time out.
        const run = (async () => {
          try {
            const result = await provider.submit(model, payload, key, { fetchImpl, config, readLocalReference });
            if (Array.isArray(result.cachedImages)) {
              for (let i = 0; i < result.cachedImages.length; i++) {
                const entry = result.cachedImages[i];
                if (!entry) continue;
                const file = cacheFile(job, i);
                await fs.writeFile(file, entry.buffer, { mode: 0o600 });
                await fs.writeFile(`${file}.json`, JSON.stringify({ mime: entry.mime }), { mode: 0o600 });
              }
            }
            job.state = result.state;
            job.urls = result.urls || [];
            if (result.raw !== undefined) job.raw = result.raw;
            if (result.error) job.error = result.error;
            if (result.usage) job.usage = result.usage;
            job.updatedAt = new Date().toISOString();
            await saveJobs();
          } catch (err) {
            job.state = 'fail';
            job.error = err instanceof ApiError ? err.message : 'Generation failed';
            job.updatedAt = new Date().toISOString();
            await saveJobs();
          }
        })().finally(() => inFlight.delete(job.id));
        inFlight.set(job.id, run);
        return publicJob(job);
      }

      const result = await provider.submit(model, payload, key, { fetchImpl, config, readLocalReference });
      const job = {
        id: crypto.randomUUID(),
        provider: provider.id,
        providerTaskId: result.providerTaskId,
        model: model.id,
        modelName: model.name,
        input: payload.input ?? input ?? {},
        options: options || {},
        ...(slot && { slot }),
        state: result.state || 'waiting',
        createdAt: now,
        updatedAt: now,
        urls: result.urls || [],
      };
      jobs.unshift(job);
      await saveJobs();
      return publicJob(job);
    } finally {
      submitting = false;
    }
  }

  app.post('/api/jobs', async (req, res) => {
    const model = await findModel(req.body.model);
    needKey(providerOfModel(model));
    res.status(201).json(await submit(model, req.body.input, req.body.options));
  });

  app.post('/api/jobs/:id/retry', async (req, res) => {
    const job = getJob(req.params.id);
    const index = Number(req.body?.index || 0);
    if (!Number.isInteger(index) || index < 0 || index >= Math.max(1, job.urls.length)) throw new ApiError('Image not found', 404);
    const model = await findModel(job.model);
    needKey(providerOfModel(model));
    res.status(201).json(await submit(model, job.input, job.options, job.slot || { job: job.id, index }));
  });

  const polling = new Map();
  app.get('/api/jobs/:id', async (req, res) => {
    const job = getJob(req.params.id);
    if (['success', 'fail'].includes(job.state)) return res.json(publicJob(job));
    const provider = getProvider(job.provider || 'kie');
    if (provider.mode === 'sync') {
      if (!inFlight.has(job.id)) {
        job.state = 'fail';
        job.error = 'Request was interrupted before the provider returned a result.';
        job.updatedAt = new Date().toISOString();
        await saveJobs();
      }
      return res.json(publicJob(job));
    }
    const key = needKey(provider);
    if (!polling.has(job.id)) {
      polling.set(job.id, (async () => {
        const update = await provider.poll(job, key, { fetchImpl, config: providerConfig(provider) });
        job.state = update.state;
        job.updatedAt = new Date().toISOString();
        if (update.error !== undefined) job.error = update.error;
        if (update.urls !== undefined) job.urls = update.urls;
        if (update.raw !== undefined) job.raw = update.raw;
        if (typeof update.creditsConsumed === 'number') job.creditsConsumed = update.creditsConsumed;
        await saveJobs();
      })().finally(() => polling.delete(job.id)));
    }
    await polling.get(job.id);
    res.json(publicJob(job));
  });

  app.post('/api/upload', express.raw({ type: ['image/*', 'application/octet-stream'], limit: '25mb' }), async (req, res) => {
    const provider = getProvider(req.get('X-Provider') || (typeof req.query.provider === 'string' ? req.query.provider : 'kie'));
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new ApiError('Choose an image file');
    let name;
    try { name = decodeURIComponent(req.get('X-Filename') || 'reference.png'); } catch { throw new ApiError('Invalid filename'); }
    const mime = req.get('Content-Type')?.split(';')[0] || 'image/png';
    if (!ALLOWED_IMAGE_MIMES.includes(mime)) throw new ApiError('Use PNG, JPEG, WebP, GIF, or AVIF');

    if (provider.uploadReference) {
      const key = needKey(provider);
      const uploaded = await provider.uploadReference(req.body, { mime, filename: name, key, fetchImpl, config: providerConfig(provider) });
      return res.json(uploaded);
    }

    // Store locally for providers that accept base64 data URIs directly (like BytePlus ModelArk).
    const id = crypto.randomUUID();
    const file = refPath(id);
    await fs.writeFile(file, req.body, { mode: 0o600 });
    await fs.writeFile(`${file}.json`, JSON.stringify({ mime, filename: path.basename(name) }), { mode: 0o600 });
    res.json({ url: `/api/reference/${id}` });
  });

  app.get('/api/reference/:id', async (req, res, next) => {
    try {
      const id = String(req.params.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError('Reference image not found', 404);
      const file = refPath(id);
      const meta = JSON.parse(await fs.readFile(`${file}.json`, 'utf8'));
      res.type(meta.mime);
      res.set('X-Content-Type-Options', 'nosniff');
      res.sendFile(file, { dotfiles: 'allow' });
    } catch (e) {
      next(e instanceof ApiError ? e : new ApiError('Reference image not found', 404));
    }
  });

  const imageLoads = new Map();
  async function image(req, res, attachment) {
    const job = getJob(String(req.query.job || ''));
    const index = Number(req.query.index || 0);
    if (!Number.isInteger(index) || index < 0 || !job.urls[index]) throw new ApiError('Image not found', 404);
    const cachePath = cacheFile(job, index);
    const metaPath = `${cachePath}.json`;
    const cacheKey = cachePath;
    if (!imageLoads.has(cacheKey)) {
      imageLoads.set(cacheKey, (async () => {
        try {
          const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
          await fs.access(cachePath);
          return meta;
        } catch { /* cache miss */ }
        let url = job.urls[index];
        if (url.startsWith('local://')) throw new ApiError('Cached image is no longer available on disk', 404);
        let response;
        for (let i = 0; i < 4; i++) {
          const parsed = new URL(url);
          if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new ApiError('Invalid image URL', 502);
          const addresses = await dns.lookup(parsed.hostname, { all: true });
          if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
            throw new ApiError('Private image address blocked', 403);
          }
          response = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(60000) });
          if ([301, 302, 303, 307, 308].includes(response.status)) {
            url = new URL(response.headers.get('location'), url).href;
            continue;
          }
          break;
        }
        if (!response?.ok) throw new ApiError('Unable to download generated image; the provider URL may have expired', 502);
        const mime = response.headers.get('content-type')?.split(';')[0] || '';
        if (!ALLOWED_IMAGE_MIMES.includes(mime)) throw new ApiError('Result is not a supported image', 422);
        let length = 0;
        const parts = [];
        for await (const chunk of response.body) {
          length += chunk.length;
          if (length > 80 * 1024 * 1024) throw new ApiError('Image exceeds the 80 MB download limit', 413);
          parts.push(chunk);
        }
        await fs.writeFile(cachePath, Buffer.concat(parts), { mode: 0o600 });
        const meta = { mime };
        await fs.writeFile(metaPath, JSON.stringify(meta), { mode: 0o600 });
        return meta;
      })().finally(() => imageLoads.delete(cacheKey)));
    }
    const meta = await imageLoads.get(cacheKey);
    res.type(meta.mime);
    res.set('X-Content-Type-Options', 'nosniff');
    if (attachment) {
      const ext = MIME_EXTENSIONS[meta.mime] || 'png';
      const prefix = (job.provider || 'kie').replace(/[^a-z0-9_-]/gi, '');
      res.set('Content-Disposition', `attachment; filename="${prefix}-${job.id}-${index + 1}.${ext}"`);
    }
    res.sendFile(cachePath, { dotfiles: 'allow' });
  }

  app.get('/api/image', (req, res, next) => image(req, res, false).catch(next));
  app.get('/api/download', (req, res, next) => image(req, res, true).catch(next));

  // Deletion is local only; nothing is removed at the provider.
  app.delete('/api/jobs/:id', async (req, res) => {
    const job = getJob(req.params.id);
    const index = Number(req.query.index || 0);
    const kept = job.urls.filter(Boolean).length;
    if (!['success', 'fail'].includes(job.state)) throw new ApiError('Wait for the task to finish before deleting it', 409);
    if (kept && !job.urls[index]) throw new ApiError('Image not found', 404);
    const files = (kept > 1 ? [index] : [...job.urls.keys()]).map(i => cacheFile(job, i));
    if (kept > 1) job.urls[index] = '';
    else jobs = jobs.filter(item => item !== job);
    await saveJobs();
    await Promise.allSettled(files.map(file => imageLoads.get(file)));
    await Promise.all(files.flatMap(file => [file, `${file}.json`]).map(file => fs.rm(file, { force: true })));
    res.json(jobs.map(publicJob));
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown API route' }));
  app.use((err, req, res, next) => {
    if (!req.path.startsWith('/api/')) return next(err);
    res.status(err.status || 500).json({
      error: err instanceof ApiError ? err.message : err.type === 'entity.too.large' ? 'File or request too large' : 'Local server error',
      ...(err.details ? { details: err.details } : {}),
    });
  });

  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || '127.0.0.1';
  const lan = !['127.0.0.1', 'localhost', '::1'].includes(host) && !process.env.PUBLIC_HOST;
  const app = await createApp({ lan });
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.join(root, 'dist')));
    app.get('/{*splat}', (req, res) => res.sendFile(path.join(root, 'dist/index.html')));
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'spa' });
    const hidden = file => {
      file = path.resolve(file).toLowerCase();
      const data = runtime.toLowerCase();
      return (path.dirname(file) === root.toLowerCase() && path.basename(file).startsWith('.env')) || file === data || file.startsWith(data + path.sep);
    };
    app.use((req, res, next) => {
      let url;
      try { url = decodeURIComponent(req.path).replace(/^\/@(fs|id)(?=\/)/, ''); } catch { return res.status(400).end(); }
      if (hidden(path.join(root, url)) || hidden(url)) return res.status(403).end();
      next();
    });
    app.use(vite.middlewares);
  }
  const port = Number(process.env.PORT || 5173);
  const server = app.listen(port, host, () => {
    console.log(`Image Playground · http://127.0.0.1:${port}`);
    if (process.env.PUBLIC_HOST) {
      console.log(`Public host · https://${process.env.PUBLIC_HOST}`);
    } else if (lan) {
      for (const address of networkAddresses()) console.log(`On your network · http://${address}:${port}/?token=${app.locals.accessToken}`);
    }
  });
  server.on('error', e => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use` : e.message);
    process.exit(1);
  });
}

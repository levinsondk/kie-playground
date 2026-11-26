import crypto from 'node:crypto';
import path from 'node:path';
import { ApiError, schemaPropertyNames, validatePayload } from '../common.mjs';

export function buildPayload(model, input = {}, options = {}) {
  if (!model.supported || model.transport !== 'market' || model.endpoint !== '/api/v1/jobs/createTask') {
    throw new ApiError(model.reason || 'This legacy endpoint is not connected to the Market task API', 422);
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ApiError('Input must be an object', 422);
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new ApiError('Request options must be an object', 422);
  const allowedInputNames = schemaPropertyNames(model.inputSchema);
  for (const k of Object.keys(input)) {
    if (!allowedInputNames.has(k)) throw new ApiError(`Unknown input parameter: ${k}`, 422);
  }
  const safeOptions = {};
  for (const [k, v] of Object.entries(options)) {
    if (['model', 'input', '__proto__', 'prototype', 'constructor'].includes(k) || !Object.hasOwn(model.requestSchema.properties || {}, k)) {
      throw new ApiError(`Unknown request option: ${k}`, 422);
    }
    safeOptions[k] = v;
  }
  validatePayload(model.inputSchema, input);
  const payload = { ...safeOptions, model: model.apiModel || model.id, input };
  validatePayload(model.requestSchema, payload);
  return payload;
}

export async function kieRequest(urlPath, key, { method = 'GET', body, fetchImpl = fetch, timeout = 60000 } = {}) {
  if (!key) throw new ApiError('Connect your Kie API key first', 401);
  let response;
  try {
    response = await fetchImpl(`https://api.kie.ai${urlPath}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeout),
      redirect: 'error',
    });
  } catch (e) {
    throw new ApiError(
      e.name === 'TimeoutError'
        ? 'Kie request timed out. Check task history before submitting again.'
        : 'Unable to reach Kie. Check your connection.',
      502,
    );
  }
  let data;
  try { data = await response.json(); } catch { throw new ApiError(`Kie returned a non-JSON response (HTTP ${response.status})`, 502); }
  if (!response.ok || (data.code !== undefined && Number(data.code) !== 200) || data.success === false) {
    const code = Number(data.code) || response.status;
    throw new ApiError(
      String(data.msg || data.message || `Kie returned HTTP ${response.status}`).slice(0, 2000),
      [400, 401, 402, 403, 404, 422, 429].includes(code) ? code : 502,
    );
  }
  return data;
}

export function unpackResult(data) {
  let result = data.response;
  if (data.resultJson) {
    try { result = typeof data.resultJson === 'string' ? JSON.parse(data.resultJson) : data.resultJson; }
    catch { throw new ApiError('Kie marked the task complete but returned invalid result JSON', 502); }
  }
  const candidates = result?.resultUrls || [];
  const urls = Array.isArray(candidates) ? candidates.filter(u => {
    try { return typeof u === 'string' && new URL(u).protocol === 'https:'; } catch { return false; }
  }) : [];
  return { urls, raw: result || {} };
}

export async function uploadToKie(buffer, { mime, filename, key, fetchImpl = fetch }) {
  if (!key) throw new ApiError('Connect your Kie API key first', 401);
  const form = new FormData();
  const safeName = `${crypto.randomUUID()}-${path.basename(filename || 'reference.png').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  form.append('file', new Blob([buffer], { type: mime }), safeName);
  form.append('uploadPath', 'images/kie-playground');
  form.append('fileName', safeName);
  let response;
  for (let attempt = 1; !response; attempt++) {
    try {
      response = await fetchImpl('https://kieai.redpandaai.co/api/file-stream-upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        signal: AbortSignal.timeout(120000),
        redirect: 'error',
      });
    } catch (e) {
      if (e.name === 'TimeoutError') throw new ApiError('Upload to Kie timed out after 2 minutes', 504);
      if (attempt === 3) {
        throw new ApiError(`Upload could not reach Kie${/^[A-Z_]+$/.test(e.cause?.code || '') ? ` (${e.cause.code})` : ''}. Try again.`, 502);
      }
      await new Promise(resolve => setTimeout(resolve, attempt * 500));
    }
  }
  let data;
  try { data = await response.json(); } catch { throw new ApiError('Upload returned an invalid response', 502); }
  if (!response.ok || Number(data.code) !== 200 || data.success === false) throw new ApiError(data.msg || 'Upload failed', 502);
  const url = data.data?.downloadUrl;
  if (typeof url !== 'string' || !url.startsWith('https://')) throw new ApiError('Upload returned no HTTPS URL', 502);
  return { url };
}

// Re-upload any local /api/reference/<id> URLs to Kie on the fly so references work across providers.
async function resolveReferencesForKie(value, { key, fetchImpl, readLocalReference }) {
  if (typeof value === 'string' && value.startsWith('/api/reference/') && readLocalReference) {
    const ref = await readLocalReference(value);
    const { url } = await uploadToKie(ref.buffer, { mime: ref.mime, filename: ref.filename, key, fetchImpl });
    return url;
  }
  if (Array.isArray(value)) {
    return Promise.all(value.map(item => resolveReferencesForKie(item, { key, fetchImpl, readLocalReference })));
  }
  if (value && typeof value === 'object') {
    const entries = await Promise.all(
      Object.entries(value).map(async ([k, v]) => [k, await resolveReferencesForKie(v, { key, fetchImpl, readLocalReference })]),
    );
    return Object.fromEntries(entries);
  }
  return value;
}

export const kieProvider = {
  id: 'kie',
  name: 'Kie.ai',
  shortName: 'Kie',
  envVars: ['KIE_API_KEY'],
  keyUrl: 'https://kie.ai/api-key',
  keyLabel: 'Kie API key',
  keyHint: 'Connecting only checks your balance. It does not generate images.',
  supportsCredits: true,
  supportsRefresh: true,
  mode: 'async',

  async validateKey(key, { fetchImpl = fetch } = {}) {
    const result = await kieRequest('/api/v1/chat/credit', key, { fetchImpl });
    return { credits: result.data };
  },

  async getCredits(key, { fetchImpl = fetch } = {}) {
    const result = await kieRequest('/api/v1/chat/credit', key, { fetchImpl });
    return result.data;
  },

  buildPayload,

  async submit(model, payload, key, { fetchImpl = fetch, readLocalReference } = {}) {
    const resolvedPayload = readLocalReference
      ? { ...payload, input: await resolveReferencesForKie(payload.input, { key, fetchImpl, readLocalReference }) }
      : payload;
    // Intentionally no automatic POST retry: a timeout can still mean a billable task was created.
    const result = await kieRequest(model.endpoint, key, { method: 'POST', body: resolvedPayload, fetchImpl });
    const taskId = result.data?.taskId;
    if (typeof taskId !== 'string' || !taskId) {
      throw new ApiError('Kie returned no task ID. Check your Kie task history before retrying.', 502);
    }
    return { state: 'waiting', providerTaskId: taskId };
  },

  async poll(job, key, { fetchImpl = fetch } = {}) {
    const result = await kieRequest(`/api/v1/jobs/recordInfo?taskId=${encodeURIComponent(job.providerTaskId)}`, key, { fetchImpl });
    const data = result.data;
    if (!data || !['waiting', 'queuing', 'generating', 'success', 'fail'].includes(data.state)) {
      throw new ApiError('Kie returned an unrecognized task state', 502);
    }
    const update = { state: data.state };
    if (data.state === 'fail') update.error = data.failMsg || `Generation failed (${data.failCode || 'unknown'})`;
    if (data.state === 'success') {
      const unpacked = unpackResult(data);
      update.urls = unpacked.urls;
      update.raw = unpacked.raw;
      if (!unpacked.urls.length) update.error = 'Task completed without a preview image. Inspect the raw result.';
    }
    if (typeof data.creditsConsumed === 'number') update.creditsConsumed = data.creditsConsumed;
    return update;
  },

  async uploadReference(buffer, ctx) {
    return uploadToKie(buffer, ctx);
  },
};

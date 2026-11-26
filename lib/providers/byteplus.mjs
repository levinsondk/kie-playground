import { ApiError, schemaPropertyNames, validatePayload } from '../common.mjs';

export const BYTEPLUS_REGIONS = [
  { id: 'ap-southeast-1', label: 'Asia Pacific (Singapore)', baseUrl: 'https://ark.ap-southeast.bytepluses.com/api/v3' },
  { id: 'eu-west-1', label: 'Europe (Ireland)', baseUrl: 'https://ark.eu-west.bytepluses.com/api/v3' },
];
export const DEFAULT_BYTEPLUS_REGION = 'ap-southeast-1';

const DOCS_URL = 'https://docs.byteplus.com/en/docs/modelark/image-generation-api';

const SIZE_EXAMPLES_5_5 = [
  '2K', '1.5K', '1K', 'auto',
  '2048x2048', '2816x1584', '1584x2816', '2368x1776', '1776x2368', '2496x1664', '1664x2496', '3136x1344',
  '1024x1024', '1424x800', '800x1424',
];
const SIZE_EXAMPLES_5_0_LITE = [
  '2K', '3K', '4K',
  '2048x2048', '2848x1600', '1600x2848', '2304x1728', '1728x2304', '2496x1664', '1664x2496', '3072x3072', '4096x4096',
];
const SIZE_EXAMPLES_4_0 = [
  '2K', '1K', '4K',
  '2048x2048', '2848x1600', '1600x2848', '2304x1728', '1728x2304', '1024x1024', '1280x720', '720x1280', '4096x4096',
];

const endpointOptionsSchema = {
  type: 'object',
  properties: {
    endpoint_id: {
      type: 'string',
      title: 'Endpoint ID override',
      description: 'Optional ModelArk Inference Endpoint ID (e.g. ep-2026...). When set, sent as "model" instead of the default Model ID — use this for custom endpoints with Content filter set to Skip or custom rate limits.',
    },
  },
};

function makeSeedreamModel({
  apiModel,
  name,
  description,
  maxReferences,
  sizeDefault,
  sizeExamples,
  sizeDescription,
  outputFormatDefault,
  hasOutputFormat = true,
  backgroundOptions,
  backgroundDefault,
  optimizeModes = ['standard'],
  hasLayerDecomposition = false,
  hasLayerOptions = false,
  hasSequential = false,
  hasSafetyIdentifier = false,
}) {
  const properties = {
    prompt: {
      type: 'string',
      ...(hasLayerDecomposition ? { default: '' } : {}),
      description: hasLayerDecomposition
        ? 'Text prompt for generation (required in image generation mode; optional in layer decomposition mode). Recommended ≤ 600 English words or 300 Chinese characters.'
        : 'Text prompt describing the image to generate. Recommended ≤ 600 English words or 300 Chinese characters.',
    },
    image: {
      type: 'array',
      title: 'Reference images',
      items: { type: 'string' },
      maxItems: maxReferences,
      description: `Optional reference image(s) as HTTPS URLs or uploaded files (up to ${maxReferences}). When layer decomposition is enabled, provide exactly 1 image.`,
    },
    size: {
      type: 'string',
      default: sizeDefault,
      examples: sizeExamples,
      description: sizeDescription,
    },
    ...(hasOutputFormat ? {
      output_format: {
        type: 'string',
        enum: ['png', 'jpeg'],
        default: outputFormatDefault,
        description: 'Output image format. Transparent background requires png.',
      },
    } : {}),
    ...(backgroundOptions ? {
      background: {
        type: 'string',
        enum: backgroundOptions,
        default: backgroundDefault,
        description: 'Transparency mode (RGBA vs opaque RGB). Not supported when layer_decomposition is true.',
      },
    } : {}),
    watermark: {
      type: 'boolean',
      default: true,
      description: 'Whether to add an "AI-generated" watermark in the lower-right corner.',
    },
    response_format: {
      type: 'string',
      enum: ['url', 'b64_json'],
      default: 'url',
      description: 'url returns a 24-hour signed download URL; b64_json returns base64 image data directly.',
    },
    optimize_prompt_options: {
      type: 'object',
      description: 'Prompt optimization settings.',
      properties: {
        mode: {
          type: 'string',
          enum: optimizeModes,
          default: 'standard',
          description: optimizeModes.length > 1 ? 'standard for higher quality, fast for lower latency.' : 'Prompt optimization mode.',
        },
      },
    },
    ...(hasLayerDecomposition ? {
      layer_decomposition: {
        type: 'boolean',
        default: false,
        description: 'Decompose a single input image into a base image and multiple transparent PNG layers.',
      },
    } : {}),
    ...(hasLayerOptions ? {
      layer_decomposition_options: {
        type: 'object',
        description: 'Options when layer_decomposition is true.',
        properties: {
          max_images: {
            type: 'integer',
            minimum: 2,
            maximum: 100,
            default: 30,
            description: 'Maximum total output images including the base image and layers (2–100).',
          },
          text_recognition: {
            type: 'boolean',
            default: false,
            description: 'Return rich-text OCR metadata for regular text layers.',
          },
        },
      },
    } : {}),
    ...(hasSequential ? {
      sequential_image_generation: {
        type: 'string',
        enum: ['disabled', 'auto'],
        default: 'disabled',
        description: 'disabled generates 1 image; auto generates a related batch of images based on the prompt.',
      },
      sequential_image_generation_options: {
        type: 'object',
        description: 'Applies when sequential_image_generation is auto. Input references + output images must be ≤ 15.',
        properties: {
          max_images: {
            type: 'integer',
            minimum: 1,
            maximum: 15,
            default: 15,
            description: 'Maximum number of images to generate (1–15).',
          },
        },
      },
    } : {}),
    ...(hasSafetyIdentifier ? {
      safety_identifier: {
        type: 'string',
        maxLength: 64,
        description: 'Optional stable end-user attribution ID (≤ 64 chars, English) for ModelArk policy tracking. Not a filter toggle.',
      },
    } : {}),
  };

  const inputSchema = {
    type: 'object',
    properties,
    required: hasLayerDecomposition ? [] : ['prompt'],
  };

  return {
    id: `byteplus/${apiModel}`,
    apiModel,
    provider: 'byteplus',
    name,
    family: 'Seedream',
    description,
    docsUrl: DOCS_URL,
    endpoint: '/api/v3/images/generations',
    method: 'POST',
    transport: 'byteplus',
    supported: true,
    inputSchema,
    requestSchema: {
      type: 'object',
      properties: {
        model: { type: 'string', default: apiModel },
        input: inputSchema,
        ...endpointOptionsSchema.properties,
      },
    },
  };
}

export const BYTEPLUS_MODELS = [
  makeSeedreamModel({
    apiModel: 'dola-seedream-5-5-261028',
    name: 'Seedream 5.5',
    description: 'Latest ByteDance Seedream 5.5 on BytePlus ModelArk. Supports text-to-image, multi-reference editing (up to 10 images), native RGBA transparency, and layer decomposition (up to 99 layers with rich-text OCR).',
    maxReferences: 10,
    sizeDefault: '2K',
    sizeExamples: SIZE_EXAMPLES_5_5,
    sizeDescription: 'Resolution tier (1K, 1.5K, 2K, or auto for layer decomposition) or explicit WxH pixels (total pixels 921,600–4,624,220, aspect ratio 1/16–16).',
    outputFormatDefault: 'png',
    backgroundOptions: ['auto', 'transparent', 'opaque'],
    backgroundDefault: 'auto',
    optimizeModes: ['standard'],
    hasLayerDecomposition: true,
    hasLayerOptions: true,
    hasSafetyIdentifier: true,
  }),
  makeSeedreamModel({
    apiModel: 'dola-seedream-5-0-pro-260628',
    name: 'Seedream 5.0 Pro',
    description: 'ByteDance Seedream 5.0 Pro on BytePlus ModelArk. High-fidelity generation, interactive editing, multi-reference editing (up to 10 images), and layer decomposition (up to 16 layers).',
    maxReferences: 10,
    sizeDefault: '2K',
    sizeExamples: SIZE_EXAMPLES_5_5,
    sizeDescription: 'Resolution tier (1K, 1.5K, 2K, or auto for layer decomposition) or explicit WxH pixels (total pixels 921,600–4,624,220).',
    outputFormatDefault: 'jpeg',
    backgroundOptions: ['opaque', 'transparent'],
    backgroundDefault: 'opaque',
    optimizeModes: ['standard', 'fast'],
    hasLayerDecomposition: true,
    hasSafetyIdentifier: true,
  }),
  makeSeedreamModel({
    apiModel: 'dola-seedream-5-0-flash-260915',
    name: 'Seedream 5.0 Flash',
    description: 'Fast ByteDance Seedream 5.0 Flash on BytePlus ModelArk. Supports multi-reference editing (up to 10 images) and layer decomposition (up to 16 layers).',
    maxReferences: 10,
    sizeDefault: '2K',
    sizeExamples: SIZE_EXAMPLES_5_5,
    sizeDescription: 'Resolution tier (1K, 1.5K, 2K, or auto for layer decomposition) or explicit WxH pixels (total pixels 921,600–4,624,220).',
    outputFormatDefault: 'jpeg',
    backgroundOptions: ['opaque', 'transparent'],
    backgroundDefault: 'opaque',
    optimizeModes: ['standard'],
    hasLayerDecomposition: true,
    hasSafetyIdentifier: true,
  }),
  makeSeedreamModel({
    apiModel: 'seedream-5-0-260128',
    name: 'Seedream 5.0 Lite',
    description: 'ByteDance Seedream 5.0 Lite on BytePlus ModelArk (available in ap-southeast-1 and eu-west-1). Supports single & sequential batch generation (up to 15 images) and up to 14 reference images.',
    maxReferences: 14,
    sizeDefault: '2K',
    sizeExamples: SIZE_EXAMPLES_5_0_LITE,
    sizeDescription: 'Resolution tier (2K, 3K, 4K) or explicit WxH pixels (total pixels 3,686,400–16,777,216).',
    outputFormatDefault: 'jpeg',
    optimizeModes: ['standard'],
    hasSequential: true,
  }),
  makeSeedreamModel({
    apiModel: 'seedream-4-5-251128',
    name: 'Seedream 4.5',
    description: 'ByteDance Seedream 4.5 on BytePlus ModelArk. Supports single & sequential batch generation (up to 15 images) and up to 14 reference images.',
    maxReferences: 14,
    sizeDefault: '2K',
    sizeExamples: SIZE_EXAMPLES_5_0_LITE,
    sizeDescription: 'Resolution tier (2K, 4K) or explicit WxH pixels (total pixels 3,686,400–16,777,216).',
    hasOutputFormat: false,
    optimizeModes: ['standard'],
    hasSequential: true,
  }),
  makeSeedreamModel({
    apiModel: 'seedream-4-0-250828',
    name: 'Seedream 4.0',
    description: 'ByteDance Seedream 4.0 on BytePlus ModelArk. Supports 1K–4K single & sequential batch generation and up to 14 reference images.',
    maxReferences: 14,
    sizeDefault: '2K',
    sizeExamples: SIZE_EXAMPLES_4_0,
    sizeDescription: 'Resolution tier (1K, 2K, 4K) or explicit WxH pixels (total pixels 921,600–16,777,216).',
    hasOutputFormat: false,
    optimizeModes: ['standard', 'fast'],
    hasSequential: true,
  }),
];

export function resolveBaseUrl(config = {}) {
  const override = (config.baseUrl || process.env.ARK_BASE_URL || '').trim().replace(/\/+$/, '');
  if (override) {
    let parsed;
    try { parsed = new URL(override); } catch { throw new ApiError('Invalid ARK_BASE_URL', 400); }
    if (parsed.protocol !== 'https:') throw new ApiError('ARK_BASE_URL must use HTTPS', 400);
    return override;
  }
  const regionId = config.region || process.env.ARK_REGION || DEFAULT_BYTEPLUS_REGION;
  const region = BYTEPLUS_REGIONS.find(r => r.id === regionId) || BYTEPLUS_REGIONS[0];
  return region.baseUrl;
}

export function buildPayload(model, input = {}, options = {}) {
  if (!model.supported || model.transport !== 'byteplus') {
    throw new ApiError(model.reason || 'Unsupported BytePlus model', 422);
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ApiError('Input must be an object', 422);
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new ApiError('Request options must be an object', 422);

  const allowedInputNames = schemaPropertyNames(model.inputSchema);
  for (const k of Object.keys(input)) {
    if (!allowedInputNames.has(k)) throw new ApiError(`Unknown input parameter: ${k}`, 422);
  }
  for (const k of Object.keys(options)) {
    if (['model', 'input', '__proto__', 'prototype', 'constructor'].includes(k) || k !== 'endpoint_id') {
      throw new ApiError(`Unknown request option: ${k}`, 422);
    }
  }
  if (options.endpoint_id !== undefined && typeof options.endpoint_id !== 'string') {
    throw new ApiError('Endpoint ID must be a string', 422);
  }

  validatePayload(model.inputSchema, input);

  const cleaned = structuredClone(input);
  const images = Array.isArray(cleaned.image)
    ? cleaned.image.filter(item => typeof item === 'string' && item.trim() !== '')
    : typeof cleaned.image === 'string' && cleaned.image.trim()
      ? [cleaned.image.trim()]
      : [];

  if (cleaned.layer_decomposition === true) {
    if (images.length !== 1) {
      throw new ApiError('Layer decomposition requires exactly 1 reference image', 422);
    }
    if (cleaned.background !== undefined) {
      throw new ApiError('background cannot be combined with layer_decomposition', 422);
    }
  } else {
    if (typeof cleaned.prompt !== 'string' || !cleaned.prompt.trim()) {
      throw new ApiError('Prompt is required for image generation', 422);
    }
  }

  if (cleaned.output_format === 'jpeg' && cleaned.background === 'transparent') {
    throw new ApiError('Transparent background requires output_format to be png', 422);
  }

  if (images.length === 0) delete cleaned.image;
  else if (images.length === 1) cleaned.image = images[0];
  else cleaned.image = images;

  if (cleaned.prompt === '' && cleaned.layer_decomposition === true) delete cleaned.prompt;
  if (cleaned.safety_identifier === '') delete cleaned.safety_identifier;
  if (cleaned.sequential_image_generation !== 'auto') delete cleaned.sequential_image_generation_options;
  if (cleaned.layer_decomposition !== true) delete cleaned.layer_decomposition_options;

  const targetModel = options.endpoint_id?.trim() || model.apiModel;
  return { model: targetModel, ...cleaned };
}

async function resolveLocalImages(imageField, readLocalReference) {
  if (!imageField || !readLocalReference) return imageField;
  const resolveOne = async value => {
    if (typeof value === 'string' && value.startsWith('/api/reference/')) {
      const ref = await readLocalReference(value);
      return `data:${ref.mime};base64,${ref.buffer.toString('base64')}`;
    }
    return value;
  };
  if (Array.isArray(imageField)) return Promise.all(imageField.map(resolveOne));
  return resolveOne(imageField);
}

export async function byteplusRequest(urlPath, key, { method = 'GET', body, fetchImpl = fetch, timeout = 180000, config = {} } = {}) {
  if (!key) throw new ApiError('Connect your BytePlus ModelArk API key first', 401);
  const baseUrl = resolveBaseUrl(config);
  let response;
  try {
    response = await fetchImpl(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeout),
      redirect: 'error',
    });
  } catch (e) {
    throw new ApiError(
      e.name === 'TimeoutError'
        ? 'BytePlus ModelArk request timed out.'
        : 'Unable to reach BytePlus ModelArk. Check your connection and region.',
      502,
    );
  }
  const text = await response.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch {
      throw new ApiError(`BytePlus ModelArk returned a non-JSON response (HTTP ${response.status})`, 502);
    }
  }
  if (!response.ok || data?.error) {
    const errObj = data?.error;
    const message = (typeof errObj === 'string' ? errObj : errObj?.message || data?.message || `BytePlus ModelArk returned HTTP ${response.status}`).slice(0, 2000);
    const status = [400, 401, 402, 403, 404, 422, 429].includes(response.status) ? response.status : 502;
    throw new ApiError(message, status);
  }
  return data;
}

function sniffImageMime(buffer, declaredFormat) {
  if (declaredFormat === 'png') return 'image/png';
  if (declaredFormat === 'jpeg' || declaredFormat === 'jpg') return 'image/jpeg';
  if (declaredFormat === 'webp') return 'image/webp';
  if (buffer.length >= 4 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 4 && buffer.toString('ascii', 0, 4) === 'RIFF') return 'image/webp';
  return 'image/png';
}

export const byteplusProvider = {
  id: 'byteplus',
  name: 'BytePlus ModelArk',
  shortName: 'BytePlus',
  envVars: ['ARK_API_KEY', 'BYTEPLUS_API_KEY'],
  keyUrl: 'https://console.byteplus.com/ark/region:ap-southeast-1/apiKey',
  keyLabel: 'BytePlus ModelArk API key',
  keyHint: 'Verified against ModelArk without generating images. You can also set ARK_API_KEY in .env.',
  supportsCredits: false,
  supportsRefresh: false,
  mode: 'sync',
  regions: BYTEPLUS_REGIONS,
  defaultRegion: DEFAULT_BYTEPLUS_REGION,
  models: BYTEPLUS_MODELS,

  async validateKey(key, { fetchImpl = fetch, config = {} } = {}) {
    if (!key) throw new ApiError('Enter a valid BytePlus ModelArk API key', 400);
    const baseUrl = resolveBaseUrl(config);
    let response;
    try {
      // Probe the real images/generations endpoint with an empty body:
      // invalid keys fail AuthN with 401 before routing; valid keys pass AuthN and get 400 MissingParameter (free, no generation).
      response = await fetchImpl(`${baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
        signal: AbortSignal.timeout(20000),
        redirect: 'error',
      });
    } catch (e) {
      throw new ApiError(
        e.name === 'TimeoutError'
          ? 'BytePlus ModelArk verification timed out.'
          : 'Unable to reach BytePlus ModelArk. Check your connection and region.',
        502,
      );
    }
    if (response.status === 401 || response.status === 403) {
      let msg = 'Invalid BytePlus ModelArk API key';
      try {
        const data = await response.json();
        if (data?.error?.message) msg = String(data.error.message).slice(0, 500);
      } catch { /* ignore */ }
      throw new ApiError(msg, response.status);
    }
    if (response.status === 400 || response.status === 422 || response.ok) {
      return { credits: null };
    }
    let detail = '';
    try {
      const data = await response.json();
      if (data?.error?.message) detail = `: ${String(data.error.message).slice(0, 300)}`;
    } catch { /* ignore */ }
    throw new ApiError(`BytePlus ModelArk returned HTTP ${response.status} during verification${detail}`, 502);
  },

  buildPayload,

  async submit(model, payload, key, { fetchImpl = fetch, config = {}, readLocalReference } = {}) {
    const wirePayload = { ...payload };
    if (wirePayload.image !== undefined) {
      wirePayload.image = await resolveLocalImages(wirePayload.image, readLocalReference);
    }
    const data = await byteplusRequest('/images/generations', key, {
      method: 'POST',
      body: wirePayload,
      fetchImpl,
      timeout: 180000,
      config,
    });
    const items = Array.isArray(data?.data) ? data.data : [];
    const urls = [];
    const cachedImages = [];
    const itemErrors = [];
    const sanitizedItems = [];

    for (const item of items) {
      if (item?.error) {
        itemErrors.push(item.error.message || item.error.code || 'Image failed');
        sanitizedItems.push(item);
        continue;
      }
      if (typeof item?.url === 'string') {
        try {
          if (new URL(item.url).protocol === 'https:') {
            urls.push(item.url);
            cachedImages.push(null);
          }
        } catch { /* ignore invalid url */ }
        sanitizedItems.push(item);
      } else if (typeof item?.b64_json === 'string' && item.b64_json.length > 0) {
        const buffer = Buffer.from(item.b64_json, 'base64');
        const mime = sniffImageMime(buffer, item.output_format || payload.output_format);
        urls.push(`local://cached/${urls.length}`);
        cachedImages.push({ buffer, mime });
        const { b64_json: _, ...rest } = item;
        sanitizedItems.push({ ...rest, b64_json: `<${buffer.length} bytes cached locally>` });
      } else {
        sanitizedItems.push(item);
      }
    }

    const raw = { ...data, data: sanitizedItems };
    const result = {
      state: urls.length > 0 ? 'success' : 'fail',
      urls,
      cachedImages,
      raw,
      ...(data?.usage ? { usage: data.usage } : {}),
    };
    if (!urls.length) {
      result.error = itemErrors.length
        ? itemErrors.join('\n')
        : 'BytePlus ModelArk completed without returning an image. Inspect task details.';
    } else if (itemErrors.length) {
      result.error = `Some images failed: ${itemErrors.join('; ')}`;
    }
    return result;
  },
};

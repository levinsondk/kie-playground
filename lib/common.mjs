import Ajv from 'ajv';
import addFormats from 'ajv-formats';

export class ApiError extends Error {
  constructor(message, status = 400, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const ALLOWED_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'];
export const MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
};

const ajv = new Ajv({ strict: false, allErrors: true, validateFormats: false, allowUnionTypes: true });
addFormats(ajv);

export function validatePayload(schema, value) {
  const check = ajv.compile(schema || { type: 'object' });
  if (!check(value)) {
    throw new ApiError(
      'Check the highlighted request parameters',
      422,
      check.errors.map(e => ({ path: e.instancePath || '/', message: e.message, ...e.params })),
    );
  }
}

export function schemaPropertyNames(schema, names = new Set()) {
  for (const name of Object.keys(schema?.properties || {})) names.add(name);
  for (const key of ['oneOf', 'anyOf', 'allOf']) {
    for (const child of schema?.[key] || []) schemaPropertyNames(child, names);
  }
  return names;
}

export function isPublicAddress(address) {
  if (address.includes(':')) return /^[23][0-9a-f]{3}:/i.test(address) && !/^2001:db8:/i.test(address);
  const octets = address.split('.').map(Number);
  if (octets.length !== 4 || octets.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = octets;
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

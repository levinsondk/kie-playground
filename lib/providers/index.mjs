import { ApiError } from '../common.mjs';
import { kieProvider } from './kie.mjs';
import { byteplusProvider } from './byteplus.mjs';

export const PROVIDER_LIST = [kieProvider, byteplusProvider];
export const PROVIDERS = Object.fromEntries(PROVIDER_LIST.map(provider => [provider.id, provider]));

export function getProvider(id) {
  const provider = PROVIDERS[id || 'kie'];
  if (!provider) throw new ApiError(`Unknown provider: ${id}`, 404);
  return provider;
}

export function providerOfModel(model) {
  return getProvider(model?.provider || 'kie');
}

export function publicProviderMeta(provider) {
  return {
    id: provider.id,
    name: provider.name,
    shortName: provider.shortName,
    envVars: provider.envVars,
    keyUrl: provider.keyUrl,
    keyLabel: provider.keyLabel,
    keyHint: provider.keyHint,
    supportsCredits: provider.supportsCredits,
    supportsRefresh: provider.supportsRefresh,
    mode: provider.mode,
    ...(provider.regions ? { regions: provider.regions, defaultRegion: provider.defaultRegion } : {}),
  };
}

export function mergeCatalog(baseCatalog) {
  const kieModels = (baseCatalog?.models || []).map(model => ({
    ...model,
    provider: model.provider || 'kie',
  }));
  const extraModels = PROVIDER_LIST
    .filter(provider => provider.id !== 'kie' && Array.isArray(provider.models))
    .flatMap(provider => provider.models);
  // If baseCatalog already includes non-kie models (e.g. a test fixture), avoid duplicating them.
  const existingIds = new Set(kieModels.map(m => m.id));
  const models = [
    ...kieModels,
    ...extraModels.filter(m => !existingIds.has(m.id)),
  ];
  return {
    ...baseCatalog,
    models,
    providers: PROVIDER_LIST.map(publicProviderMeta),
  };
}

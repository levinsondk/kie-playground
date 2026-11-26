import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowUpRight, Bookmark, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Copy, Download, Eye, EyeOff, Globe, History, Image as ImageIcon, KeyRound, LoaderCircle, LogOut, Maximize, PanelRightClose, PanelRightOpen, Pin, Plus, RefreshCw, RotateCcw, Save, Search, SlidersHorizontal, Sparkles, Trash2, X } from 'lucide-react';
import { Field, ImagesHidden, isAcceptedImage, isReference, optionsSchema, ordered, validate, type Schema, type Values } from './schema';
import { remember, resolve, sharedKeys, type Settings } from './shared';

type RegionOption = { id: string; label: string; baseUrl: string };
type ProviderMeta = {
  id: string; name: string; shortName: string; envVars: string[];
  keyUrl: string; keyLabel: string; keyHint: string;
  supportsCredits: boolean; supportsRefresh: boolean; mode: 'async' | 'sync';
  regions?: RegionOption[]; defaultRegion?: string;
};
type ProviderConnection = ProviderMeta & {
  connected: boolean; credits: unknown; override?: boolean; envKey?: boolean; region?: string;
};
type ConnectionsMap = Record<string, ProviderConnection>;
type Model = {
  id: string; apiModel?: string; provider?: string; name: string; family: string;
  description?: string; docsUrl?: string; endpoint: string; method: string;
  inputSchema: Schema; requestSchema?: Schema; transport: string; supported: boolean; reason?: string;
};
type Catalog = {
  updatedAt: string; source: string; models: Model[]; providers?: ProviderMeta[];
  coverage: { discovered: number; imported: number; unsupported: number; failures: unknown };
};
type Job = {
  id: string; provider?: string; model: string; modelName: string;
  input: Values; options?: Values;
  state: 'waiting' | 'queuing' | 'generating' | 'success' | 'fail';
  createdAt: string; updatedAt: string; urls: string[];
  error?: string; creditsConsumed?: number; usage?: { generated_images?: number; total_tokens?: number };
  raw?: unknown; slot?: { job: string; index: number };
};
type ServerMeta = { hosted: boolean; host: string; authEnabled: boolean };
type Preset = { name: string; settings: Settings };
type Workspace = { selected: string; settings: Settings; presets: Preset[]; variants: Record<string, number>; pinned: string[] };
type Take = { job: Job; index: number };
type View = { scale: number; x: number; y: number };
type Point = { x: number; y: number };

const clampScale = (scale: number, fit: number) => Math.min(Math.max(fit, 1) * 16, Math.max(fit / 8, scale));
const zoomTo = (view: View, scale: number, from: Point, to: Point): View => ({ scale, x: to.x - (from.x - view.x) * scale / view.scale, y: to.y - (from.y - view.y) * scale / view.scale });
const noSettings: Settings = { input: {}, options: {} };
const pending = (job: Job) => !['success', 'fail'].includes(job.state);
const slotOf = (job: Job, index: number) => job.slot ? `${job.slot.job}:${job.slot.index}` : `${job.id}:${index}`;
function slotsOf(jobs: Job[]) {
  const slots = new Map<string, Take[]>();
  for (const job of [...jobs].reverse()) {
    const kept = job.urls.flatMap((url, index) => url ? [index] : []);
    for (const index of kept.length ? kept : [0]) slots.set(slotOf(job, index), [...slots.get(slotOf(job, index)) || [], { job, index }]);
  }
  return [...slots].map(([key, takes]) => ({ key, takes })).sort((a, b) => jobs.indexOf(a.takes[0].job) - jobs.indexOf(b.takes[0].job) || a.takes[0].index - b.takes[0].index);
}
type Slot = ReturnType<typeof slotsOf>[number];
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong';
async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  const data = await response.json().catch(() => ({ error: `Request failed (${response.status})` }));
  if (!response.ok) throw new Error([data.error || `Request failed (${response.status})`, ...(Array.isArray(data.details) ? data.details.map((item: { path?: string; message?: string }) => `${item.path || ''} ${item.message || ''}`.trim()) : [])].join('\n'));
  return data;
}
const jsonPost = (data: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
const creditLabel = (credits: unknown) => typeof credits === 'number' || typeof credits === 'string' ? String(credits) : credits === null || credits === undefined ? '—' : JSON.stringify(credits);
const formatDate = (date: string) => new Date(date).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
function stored<T>(key: string, fallback: T): T { try { const text = localStorage.getItem(key); return text === null ? fallback : JSON.parse(text); } catch { return fallback; } }
const store = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ } };
const putWorkspace = (body: string, keepalive = false) => api('/api/workspace', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, keepalive });

async function loadWorkspace() {
  const space = await api<Workspace | null>('/api/workspace');
  const old: Workspace = { selected: stored('kie-selected', ''), settings: stored('kie-settings', noSettings), presets: stored('kie-presets', []), variants: stored('kie-variants', {}), pinned: stored('kie-pinned', []) };
  const merged = space ? { ...space, presets: [...space.presets, ...old.presets.filter(preset => !space.presets.some(item => item.name === preset.name))], pinned: [...new Set([...space.pinned, ...old.pinned])] } : old;
  if (JSON.stringify(merged) !== JSON.stringify(space)) await putWorkspace(JSON.stringify(merged));
  try { for (const key of ['kie-selected', 'kie-settings', 'kie-presets', 'kie-variants', 'kie-pinned']) localStorage.removeItem(key); } catch { /* ignore */ }
  return merged;
}

function previewRequestJson(model: Model | undefined, input: Values, options: Values) {
  if (!model) return '{}';
  if (model.transport === 'byteplus') {
    const cleaned: Values = { ...input };
    if (Array.isArray(cleaned.image)) {
      const imgs = cleaned.image.filter(x => typeof x === 'string' && x.trim() !== '');
      if (!imgs.length) delete cleaned.image;
      else if (imgs.length === 1) cleaned.image = imgs[0];
      else cleaned.image = imgs;
    }
    if (cleaned.sequential_image_generation !== 'auto') delete cleaned.sequential_image_generation_options;
    if (cleaned.layer_decomposition !== true) delete cleaned.layer_decomposition_options;
    const modelField = typeof options.endpoint_id === 'string' && options.endpoint_id.trim() ? options.endpoint_id.trim() : model.apiModel || model.id;
    return JSON.stringify({ model: modelField, ...cleaned }, null, 2);
  }
  return JSON.stringify({ ...options, model: model.apiModel || model.id, input }, null, 2);
}

function DeleteButton({ label, armed, ...props }: { label: string; armed: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className={`${props.className} ${armed ? 'confirm' : ''}`} title={armed ? 'Click again to delete' : label} aria-label={armed ? undefined : label}><Trash2 size={14} />{armed && <span>Delete?</span>}</button>;
}

function ConnectionsDialog({
  close,
  connections,
  initialProvider,
  onUpdate,
}: {
  close: () => void;
  connections: ConnectionsMap;
  initialProvider: string;
  onUpdate: (providerId: string, next: ProviderConnection) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const providerIds = Object.keys(connections);
  const [activeTab, setActiveTab] = useState(connections[initialProvider] ? initialProvider : providerIds[0] || 'kie');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { ref.current?.showModal(); }, []);
  const finish = () => { setKey(''); close(); };
  const current = connections[activeTab];
  if (!current) return null;

  const envLabel = current.envVars.join(' / ');
  return (
    <dialog ref={ref} className="connection-dialog" onCancel={finish} onClick={event => { if (event.target === ref.current) finish(); }}>
      <div className="dialog-top">
        <KeyRound size={22} />
        <button className="icon" aria-label="Close connection dialog" onClick={finish}><X size={18} /></button>
      </div>
      <h2>Provider connections</h2>
      {providerIds.length > 1 && (
        <div className="provider-tabs" role="tablist" aria-label="Providers">
          {providerIds.map(id => {
            const p = connections[id];
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                className={`provider-tab ${activeTab === id ? 'active' : ''}`}
                onClick={() => { setActiveTab(id); setKey(''); setError(''); }}
              >
                <span className={`connection-dot ${p.connected ? 'on' : ''}`} />
                {p.shortName}
              </button>
            );
          })}
        </div>
      )}
      <p>
        {current.override
          ? `Using the ${current.name} key entered here. It stays in server memory until restart and is never saved in your browser.`
          : current.envKey
            ? `Using ${envLabel} from the .env file on the server. A key entered here overrides it until restart.`
            : `Add ${envLabel} to the .env file on the server, or enter a key here. Keys entered here live only in server memory until restart.`}
      </p>
      {current.regions && current.regions.length > 0 && (
        <div className="dialog-field">
          <label htmlFor="provider-region">Region</label>
          <select
            id="provider-region"
            value={current.region || current.defaultRegion}
            disabled={busy}
            onChange={async event => {
              const region = event.target.value;
              setBusy(true); setError('');
              try {
                onUpdate(current.id, await api<ProviderConnection>(`/api/connections/${encodeURIComponent(current.id)}`, jsonPost({ region })));
              } catch (err) { setError(errorText(err)); }
              finally { setBusy(false); }
            }}
          >
            {current.regions.map(r => <option key={r.id} value={r.id}>{r.label} ({r.id})</option>)}
          </select>
        </div>
      )}
      <form onSubmit={async event => {
        event.preventDefault(); setBusy(true); setError('');
        try {
          const next = await api<ProviderConnection>(`/api/connections/${encodeURIComponent(current.id)}`, jsonPost({ key, ...(current.region ? { region: current.region } : {}) }));
          onUpdate(current.id, next);
          setKey('');
          finish();
        } catch (err) { setError(errorText(err)); }
        finally { setBusy(false); }
      }}>
        <label htmlFor="api-key">{current.keyLabel}</label>
        <input id="api-key" name="api-key" type="password" autoComplete="off" autoFocus value={key} onChange={e => setKey(e.target.value)} required placeholder="Enter your API key" />
        <span className="hint">{current.keyHint}</span>
        {error && <div className="error" role="alert">{error}</div>}
        <button className="primary" disabled={busy || !key.trim()}>
          {busy ? <LoaderCircle size={15} className="spin" /> : <KeyRound size={15} />}
          {busy ? 'Verifying…' : current.connected ? 'Replace key' : `Connect ${current.shortName}`}
        </button>
      </form>
      {current.override && (
        <button className="text-button disconnect" disabled={busy} onClick={async () => {
          setBusy(true); setError('');
          try {
            onUpdate(current.id, await api<ProviderConnection>(`/api/connections/${encodeURIComponent(current.id)}`, { method: 'DELETE' }));
            finish();
          } catch (err) { setError(errorText(err)); }
          finally { setBusy(false); }
        }}>
          {current.envKey ? 'Switch back to the key in .env' : 'Disconnect and clear server key'}
        </button>
      )}
      <a href={current.keyUrl} target="_blank" rel="noreferrer" className="external">
        Get a key at {current.name} <ArrowUpRight size={13} />
      </a>
    </dialog>
  );
}

export default function App() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [selected, setSelected] = useState(''); const [search, setSearch] = useState(''); const [providerFilter, setProviderFilter] = useState('all'); const [picking, setPicking] = useState(false);
  const [settings, setSettings] = useState<Settings>(noSettings); const [revision, setRevision] = useState(0);
  const [presets, setPresets] = useState<Preset[]>([]); const [presetName, setPresetName] = useState(''); const [savedPreset, setSavedPreset] = useState('');
  const [variants, setVariants] = useState<Record<string, number>>({});
  const [pinned, setPinned] = useState<string[]>([]);
  const [connections, setConnections] = useState<ConnectionsMap>({});
  const [serverMeta, setServerMeta] = useState<ServerMeta>({ hosted: false, host: 'local', authEnabled: false });
  const [jobs, setJobs] = useState<Job[]>([]); const [jobId, setJobId] = useState(''); const [picks, setPicks] = useState<Record<string, string>>({});
  const [error, setError] = useState(''); const [pollError, setPollError] = useState('');
  const [refreshing, setRefreshing] = useState(false); const [submitting, setSubmitting] = useState(false);
  const [dialogProvider, setDialogProvider] = useState<string | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(() => stored('kie-gallery-open', false));
  const [mobileTab, setMobileTab] = useState<'parameters' | 'canvas' | 'history'>('canvas');
  const [view, setView] = useState<View | null>(null); const [imageIndex, setImageIndex] = useState(0);
  const [imageError, setImageError] = useState(''); const [loaded, setLoaded] = useState({ url: '', width: 0, height: 0 }); const [stage, setStage] = useState({ width: 0, height: 0 });
  const [copied, setCopied] = useState(false); const [confirmDelete, setConfirmDelete] = useState('');
  const formRef = useRef<HTMLFormElement>(null); const presetsRef = useRef<HTMLDetailsElement>(null); const galleryRef = useRef<HTMLDivElement>(null); const stripRef = useRef<HTMLDivElement>(null); const stageRef = useRef<HTMLDivElement>(null);
  const [hideImages, setHideImages] = useState(() => Boolean(stored('kie-hide-images', false)));

  const model = catalog?.models.find(item => item.id === selected);
  const activeProviderId = model?.provider || 'kie';
  const activeConn = connections[activeProviderId];
  const providerMetaById = Object.fromEntries((catalog?.providers || []).map(p => [p.id, p]));
  const providerShort = (id?: string) => connections[id || 'kie']?.shortName || providerMetaById[id || 'kie']?.shortName || (id === 'byteplus' ? 'BytePlus' : 'Kie');

  const originalInputSchema: Schema = model?.inputSchema || { type: 'object', properties: {} };
  const inputVariants = !originalInputSchema.properties ? originalInputSchema.oneOf || originalInputSchema.anyOf : undefined;
  const variantIndex = variants[selected] || 0;
  const inputSchema: Schema = inputVariants?.[variantIndex] || originalInputSchema;
  const requestOptions = optionsSchema(model?.requestSchema);
  const keys = { input: sharedKeys(inputSchema, selected), options: sharedKeys(requestOptions, selected) };
  const input = resolve(inputSchema, settings.input, selected);
  const options = resolve(requestOptions, settings.options, selected);
  const job = jobs.find(item => item.id === jobId);
  const payload = { model: selected, input, ...(Object.keys(options).length ? { options } : {}) };
  const preview = previewRequestJson(model, input, options);
  const setValue = (section: 'input' | 'options', name: string, value: unknown) => setSettings(old => ({ ...old, [section]: remember(old[section], keys[section][name], value) }));
  const applySettings = (next: Settings) => { setSettings(next); setRevision(value => value + 1); setError(''); };

  const slots = slotsOf(jobs), isShown = (item: Take) => item.job.id === jobId && item.index === imageIndex;
  const position = slots.findIndex(slot => slot.takes.some(isShown)), takes = slots[position]?.takes || [], take = takes.findIndex(isShown);
  const cover = (slot: Slot) => slot.takes.find(isShown) || slot.takes.find(item => `${item.job.id}:${item.index}` === picks[slot.key]) || [...slot.takes].reverse().find(item => item.job.urls[item.index]) || slot.takes[slot.takes.length - 1];
  const show = (item?: Take) => { setJobId(item?.job.id || ''); setImageIndex(item?.index || 0); if (item) setPicks(old => ({ ...old, [slotOf(item.job, item.index)]: `${item.job.id}:${item.index}` })); };

  const armed = (place: string, id: string, index: number) => confirmDelete === `${place}:${id}:${index}`;
  const deleteEntry = async (place: string, id: string, index: number) => {
    if (!armed(place, id, index)) { setConfirmDelete(`${place}:${id}:${index}`); return; }
    setConfirmDelete('');
    try {
      const data = await api<Job[]>(`/api/jobs/${encodeURIComponent(id)}?index=${index}`, { method: 'DELETE' }), after = slotsOf(data);
      const next = after.find(slot => slot.key === slots[position]?.key) || after[Math.min(position, after.length - 1)];
      setJobs(data); if (id === jobId && index === imageIndex) show(next && cover(next));
    } catch (err) { setError(errorText(err)); }
  };
  const takeCount = (slot: Slot) => slot.takes.length > 1 && <span className="take-count" title={`${slot.takes.length} takes`}>{slot.takes.length}</span>;
  const thumb = (item: Job, index: number) => item.urls[index] ? hideImages ? <EyeOff size={18} /> : <img src={`/api/image?job=${encodeURIComponent(item.id)}&index=${index}`} alt="" loading="lazy" /> : pending(item) ? <LoaderCircle size={18} className="spin" /> : <ImageIcon size={18} />;

  useEffect(() => {
    let live = true;
    Promise.all([api<Catalog>('/api/catalog'), loadWorkspace()]).then(([data, space]) => {
      if (!live) return;
      setCatalog(data);
      adopt(space);
      if (!data.models.some(item => item.id === space.selected)) {
        setSelected(data.models.find(item => item.id === 'qwen3/text-to-image')?.id || data.models.find(item => item.supported)?.id || data.models[0]?.id || '');
      }
    }).catch(err => { if (live) setError(errorText(err)); }).finally(() => { if (live) setCatalogLoading(false); });
    api<ConnectionsMap>('/api/connections').then(data => { if (live) setConnections(data); }).catch(err => { if (live) setError(errorText(err)); });
    api<ServerMeta>('/api/meta').then(data => { if (live) setServerMeta(data); }).catch(() => {});
    api<Job[]>('/api/jobs').then(data => { if (live) { const first = slotsOf(data)[0]; setJobs(data); show(first && cover(first)); } }).catch(err => { if (live) setError(errorText(err)); });
    return () => { live = false; };
  }, []);

  useEffect(() => { setImageError(''); setConfirmDelete(''); for (const list of [galleryRef.current, stripRef.current]) list?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' }); }, [jobId, imageIndex]);
  useEffect(() => { const node = stageRef.current!, observer = new ResizeObserver(() => setStage({ width: node.clientWidth, height: node.clientHeight })); observer.observe(node); return () => observer.disconnect(); }, []);
  useEffect(() => { if (picking) document.querySelector('.model-item.selected')?.scrollIntoView({ block: 'center' }); }, [picking]);
  useEffect(() => { store('kie-hide-images', hideImages); store('kie-gallery-open', galleryOpen); }, [hideImages, galleryOpen]);

  const synced = useRef<string | null>(null), local = useRef(''), saves = useRef(0), saving = useRef(0);
  const workspace = JSON.stringify({ selected, settings, presets, variants, pinned });
  const adopt = (space: Workspace) => { setSelected(space.selected); setSettings(space.settings); setPresets(space.presets); setVariants(space.variants); setPinned(space.pinned); setRevision(value => value + 1); synced.current = JSON.stringify(space); };
  useEffect(() => {
    local.current = workspace;
    if (synced.current === null || workspace === synced.current) return;
    const save = () => {
      clearTimeout(timer); if (synced.current === workspace) return;
      synced.current = workspace; saves.current++; saving.current++;
      putWorkspace(workspace, workspace.length < 20000).catch(err => setError(`Settings were not saved: ${errorText(err)}`)).finally(() => { saving.current--; });
    };
    const timer = setTimeout(save, 400); document.addEventListener('visibilitychange', save);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', save); };
  }, [workspace]);

  useEffect(() => {
    const pull = () => {
      if (document.hidden || synced.current === null || saving.current) return;
      const mark = saves.current;
      api<Workspace | null>('/api/workspace').then(space => { if (space && mark === saves.current && local.current === synced.current && JSON.stringify(space) !== synced.current) adopt(space); }).catch(() => {});
    };
    const timer = setInterval(pull, 3000); document.addEventListener('visibilitychange', pull);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', pull); };
  }, []);

  useEffect(() => {
    const active = jobs.filter(item => {
      if (!pending(item)) return false;
      const p = connections[item.provider || 'kie'];
      return !p || p.mode === 'sync' || p.connected;
    });
    if (!active.length) return;
    let live = true;
    const hasSync = active.some(item => connections[item.provider || 'kie']?.mode === 'sync');
    const timer = window.setTimeout(async () => {
      const results = await Promise.allSettled(active.map(item => api<Job>(`/api/jobs/${encodeURIComponent(item.id)}`)));
      if (!live) return;
      const updates = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      const errors = results.flatMap(result => result.status === 'rejected' ? [errorText(result.reason)] : []);
      setPollError(errors.join('\n'));
      setJobs(previous => previous.map(item => updates.find(update => update.id === item.id) || item));
      const finishedProviders = new Set(updates.filter(item => !pending(item)).map(item => item.provider || 'kie'));
      for (const pid of finishedProviders) {
        if (connections[pid]?.supportsCredits && connections[pid]?.connected) {
          api<{ credits: unknown }>(`/api/credits/${encodeURIComponent(pid)}`)
            .then(data => setConnections(old => old[pid]?.connected ? { ...old, [pid]: { ...old[pid], credits: data.credits } } : old))
            .catch(() => {});
        }
      }
    }, hasSync ? 2000 : 4000);
    return () => { live = false; clearTimeout(timer); };
  }, [jobs, connections]);

  // Fetch credit balance for any connected credit-bearing provider whose credits are still null.
  const creditFetchTriggered = useRef(new Set<string>());
  useEffect(() => {
    for (const p of Object.values(connections)) {
      if (p.supportsCredits && p.connected && p.credits === null && !creditFetchTriggered.current.has(p.id)) {
        creditFetchTriggered.current.add(p.id);
        api<{ credits: unknown }>(`/api/credits/${encodeURIComponent(p.id)}`)
          .then(data => setConnections(old => old[p.id] ? { ...old, [p.id]: { ...old[p.id], credits: data.credits } } : old))
          .catch(err => setError(errorText(err)));
      }
      if (!p.connected) creditFetchTriggered.current.delete(p.id);
    }
  }, [connections]);

  useEffect(() => {
    const preventNav = (event: DragEvent) => {
      if (Array.from(event.dataTransfer?.types || []).includes('Files')) event.preventDefault();
    };
    window.addEventListener('dragover', preventNav);
    window.addEventListener('drop', preventNav);
    return () => { window.removeEventListener('dragover', preventNav); window.removeEventListener('drop', preventNav); };
  }, []);

  useEffect(() => {
    const onPaste = async (event: ClipboardEvent) => {
      if (dialogProvider || picking || !model) return;
      const target = event.target as Element | null;
      if (target?.closest('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select, [contenteditable]')) return;
      const dt = event.clipboardData;
      if (!dt) return;
      const rawFiles = dt.files?.length
        ? Array.from(dt.files)
        : Array.from(dt.items || []).filter(item => item.kind === 'file').map(item => item.getAsFile()).filter((f): f is File => Boolean(f));
      const images = rawFiles.filter(isAcceptedImage);
      if (!images.length) return;
      const refEntry = ordered(inputSchema).find(([name, s]) => {
        if (!isReference(name, s)) return false;
        const t = s.type || (s.properties ? 'object' : 'string');
        return t === 'string' || (t === 'array' && (!s.items?.type || s.items.type === 'string'));
      });
      if (!refEntry) return;
      event.preventDefault();
      const [fieldName, fieldSchema] = refEntry;
      const fieldType = fieldSchema.type || (fieldSchema.properties ? 'object' : 'string');
      const normalized = images.map((file, i) => file.name ? file : new File([file], `pasted-${i + 1}.${file.type.split('/')[1] || 'png'}`, { type: file.type || 'image/png' }));
      setError('');
      try {
        if (fieldType === 'array') {
          const existing = Array.isArray(input[fieldName]) ? (input[fieldName] as unknown[]).filter(item => typeof item !== 'string' || item.trim() !== '') : [];
          const remaining = fieldSchema.maxItems !== undefined ? Math.max(0, fieldSchema.maxItems - existing.length) : normalized.length;
          if (remaining === 0) { setError(`Maximum ${fieldSchema.maxItems} references reached`); return; }
          const batch = normalized.slice(0, remaining);
          const results = await Promise.allSettled(batch.map(file => upload(file)));
          const added = results.flatMap(r => r.status === 'fulfilled' ? [r.value] : []);
          const failures = results.flatMap(r => r.status === 'rejected' ? [errorText(r.reason)] : []);
          if (added.length) setValue('input', fieldName, [...existing, ...added]);
          if (failures.length) setError([...new Set(failures)].join('\n'));
        } else {
          const url = await upload(normalized[0]);
          setValue('input', fieldName, url);
        }
      } catch (err) {
        setError(errorText(err));
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const command = event.metaKey || event.ctrlKey;
      if (command && event.shiftKey && !event.altKey && event.code === 'KeyH') { event.preventDefault(); if (!event.repeat) setHideImages(value => !value); return; }
      if (dialogProvider) return;
      if (command && event.key === 'Enter') { event.preventDefault(); formRef.current?.requestSubmit(); return; }
      const step = ({ ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 } as Record<string, number>)[event.key];
      if (!step || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || (event.target as Element).closest('input, textarea, select, [contenteditable]')) return;
      const next = slots[Math.min(slots.length - 1, Math.max(0, position + step))];
      if (next) { event.preventDefault(); show(cover(next)); }
    };
    window.addEventListener('keydown', shortcut); return () => window.removeEventListener('keydown', shortcut);
  });

  const upload = useCallback(async (file: File) => {
    const result = await api<{ url: string }>('/api/upload', {
      method: 'POST',
      headers: { 'Content-Type': file.type, 'X-Filename': encodeURIComponent(file.name), 'X-Provider': activeProviderId },
      body: file,
    });
    return result.url;
  }, [activeProviderId]);

  const refreshCatalog = async () => {
    setRefreshing(true); setError('');
    try {
      const result = await api<Catalog>('/api/catalog/refresh', { method: 'POST' });
      setCatalog(result);
      if (!result.models.some(item => item.id === selected)) setSelected(result.models.find(item => item.supported)?.id || result.models[0]?.id || '');
    } catch (err) { setError(errorText(err)); }
    finally { setRefreshing(false); }
  };

  const launch = async (path: string, body: unknown) => {
    setSubmitting(true); setError('');
    try {
      const created = await api<Job>(path, jsonPost(body));
      setJobs(await api<Job[]>('/api/jobs'));
      show({ job: created, index: 0 });
      setMobileTab('canvas');
    } catch (err) {
      setError(`${errorText(err)}\nIf submission timed out, check task history before retrying; a task may already have been created.`);
    } finally { setSubmitting(false); }
  };

  const generate = (event: FormEvent) => {
    event.preventDefault();
    if (submitting || !model?.supported) return;
    if (!activeConn?.connected) { setDialogProvider(activeProviderId); return; }
    const issues = [...validate(inputSchema, input), ...validate(requestOptions, options, 'options')];
    if (issues.length) { setError(issues.join('\n')); return; }
    launch('/api/jobs', payload);
  };

  const retry = () => {
    if (!job || submitting) return;
    const jobProvider = job.provider || 'kie';
    if (!connections[jobProvider]?.connected) { setDialogProvider(jobProvider); return; }
    launch(`/api/jobs/${encodeURIComponent(job.id)}/retry`, { index: imageIndex });
  };

  const providerCounts = new Map<string, number>();
  for (const item of catalog?.models || []) {
    const pid = item.provider || 'kie';
    providerCounts.set(pid, (providerCounts.get(pid) || 0) + 1);
  }

  const groups = new Map<string, Model[]>();
  const q = search.trim().toLowerCase();
  catalog?.models
    .filter(item => {
      const pid = item.provider || 'kie';
      if (providerFilter !== 'all' && pid !== providerFilter) return false;
      if (!q) return true;
      const pName = `${pid} ${providerShort(pid)} ${pid === 'byteplus' ? 'bytedance modelark ark' : ''}`;
      return `${item.name} ${item.id} ${item.apiModel || ''} ${item.family} ${pName}`.toLowerCase().includes(q);
    })
    .sort((a, b) => Number(pinned.includes(b.id)) - Number(pinned.includes(a.id)))
    .forEach(item => {
      const pid = item.provider || 'kie';
      const family = pinned.includes(item.id)
        ? 'Pinned'
        : providerFilter === 'all' && providerCounts.size > 1 && pid !== 'kie'
          ? `${providerShort(pid)} · ${item.family || 'Other'}`
          : item.family || 'Other';
      groups.set(family, [...(groups.get(family) || []), item]);
    });

  const resultUrl = job?.urls[imageIndex] ? `/api/image?job=${encodeURIComponent(job.id)}&index=${imageIndex}` : '';
  const shown = Boolean(resultUrl && !hideImages && !imageError && loaded.url === resultUrl);
  const fit = shown ? Math.max(0.01, Math.min((stage.width - 48) / loaded.width, (stage.height - 48) / loaded.height)) : 1;
  const { scale, x, y } = view || { scale: fit, x: 0, y: 0 };

  useEffect(() => {
    const node = stageRef.current; if (!node || !shown) return;
    const zoom = (event: WheelEvent) => {
      event.preventDefault();
      const rect = node.getBoundingClientRect(), px = event.clientX - rect.left - rect.width / 2, py = event.clientY - rect.top - rect.height / 2;
      const delta = event.deltaY * (event.deltaMode === 1 ? 33 : 1) * (event.ctrlKey ? 5 : 1);
      setView(old => { const from = old || { scale: fit, x: 0, y: 0 }; return zoomTo(from, clampScale(from.scale * Math.exp(-delta * 0.002), fit), { x: px, y: py }, { x: px, y: py }); });
    };
    node.addEventListener('wheel', zoom, { passive: false }); return () => node.removeEventListener('wheel', zoom);
  }, [shown, fit]);

  const pointers = useRef(new Map<number, Point>()); const gesture = useRef<{ view: View; start: Map<number, Point> } | null>(null); const latest = useRef<View | null>(null);
  const [panning, setPanning] = useState(false);
  const regrip = () => { gesture.current = pointers.current.size ? { view: latest.current || { scale, x, y }, start: new Map(pointers.current) } : null; setPanning(pointers.current.size > 0); };
  const grab = (event: ReactPointerEvent<HTMLDivElement>) => { if (!shown || event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); regrip(); };
  const release = (event: ReactPointerEvent<HTMLDivElement>) => { if (!pointers.current.delete(event.pointerId)) return; regrip(); if (!pointers.current.size) latest.current = null; };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = gesture.current; if (!current || !pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const ids = [...current.start.keys()].slice(0, 2), before = ids.map(id => current.start.get(id)!), after = ids.map(id => pointers.current.get(id)!);
    const rect = event.currentTarget.getBoundingClientRect(), mid = (points: Point[]) => ({ x: points.reduce((sum, p) => sum + p.x, 0) / points.length - rect.left - rect.width / 2, y: points.reduce((sum, p) => sum + p.y, 0) / points.length - rect.top - rect.height / 2 });
    const spread = (points: Point[]) => Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
    latest.current = zoomTo(current.view, ids.length > 1 ? clampScale(current.view.scale * spread(after) / Math.max(1, spread(before)), fit) : current.view.scale, mid(before), mid(after)); setView(latest.current);
  };

  const connectedCount = Object.values(connections).filter(c => c.connected).length;
  const activeJobProvider = job ? connections[job.provider || 'kie'] : undefined;

  return <ImagesHidden.Provider value={hideImages}><div className="app-shell">
    <header className="app-header">
      <a className="brand" href="/" aria-label="Image playground">
        <span className="brand-mark">P</span>
        <span>Image<span className="brand-divider">/</span><span className="brand-subtitle">Playground</span></span>
      </a>
      <div className="header-right">
        <span className="local-badge">
          {serverMeta.hosted ? <><Globe size={12} /> {serverMeta.host}</> : <><span /> Local workspace</>}
        </span>
        <button className="toolbar-button image-toggle" role="switch" aria-checked={hideImages} title="Hide images (⇧⌘H)" onClick={() => setHideImages(value => !value)}>
          <span>Hide images</span>
          <span className="switch"><span>{hideImages ? <EyeOff size={10} /> : <Eye size={10} />}</span></span>
        </button>
        {activeConn?.supportsCredits && activeConn.connected && (
          <button className="credits" title={`Refresh ${activeConn.shortName} credit balance`} onClick={async () => {
            try {
              const data = await api<{ credits: unknown }>(`/api/credits/${encodeURIComponent(activeConn.id)}`);
              setConnections(old => old[activeConn.id] ? { ...old, [activeConn.id]: { ...old[activeConn.id], credits: data.credits } } : old);
            } catch (err) { setError(errorText(err)); }
          }}>
            {creditLabel(activeConn.credits)} <span>credits</span>
          </button>
        )}
        <button className={`connection-button ${activeConn?.connected ? 'connected' : ''}`} onClick={() => setDialogProvider(activeProviderId)}>
          <span className="connection-dot" />
          {activeConn?.connected
            ? `${activeConn.shortName} · Connected`
            : connectedCount > 0 && activeConn
              ? `Connect ${activeConn.shortName}`
              : 'Connect API key'}
          {activeConn?.connected ? <ChevronDown size={13} /> : <KeyRound size={13} />}
        </button>
        {serverMeta.hosted && serverMeta.authEnabled && (
          <button className="icon" title="Sign out" aria-label="Sign out" onClick={async () => { await api('/api/auth/logout', { method: 'POST' }).catch(() => {}); window.location.reload(); }}>
            <LogOut size={15} />
          </button>
        )}
      </div>
    </header>
    <nav className="mobile-tabs" aria-label="Workspace panels">{([['parameters', SlidersHorizontal, 'Parameters'], ['canvas', ImageIcon, 'Canvas'], ['history', History, 'History']] as const).map(([tab, Icon, label]) => <button key={tab} className={mobileTab === tab ? 'active' : ''} onClick={() => setMobileTab(tab)}><Icon size={15} />{label}</button>)}</nav>
    <main className={`workspace ${galleryOpen ? 'gallery-open' : ''}`}>
      <aside className={`side-panel panel ${mobileTab === 'parameters' ? 'mobile-active' : ''}`} aria-label={picking || !model ? 'Model picker' : 'Generation parameters'}>{picking || !model ? <>
        <div className="panel-title">
          <span>Models <span className="count">{catalog?.models.length ?? '—'}</span></span>
          <span className="panel-actions">
            <button className="icon" title="Refresh Kie catalog from official documentation" aria-label="Refresh catalog" disabled={refreshing} onClick={refreshCatalog}><RefreshCw size={14} className={refreshing ? 'spin' : ''} /></button>
            {model && <button className="icon" title="Back to parameters" aria-label="Back to parameters" onClick={() => setPicking(false)}><X size={15} /></button>}
          </span>
        </div>
        <div className="search-wrap">
          <Search size={14} />
          <input aria-label="Search models" placeholder="Search models or providers…" autoFocus={!!model} value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === 'Escape' && model) setPicking(false); }} />
          <kbd>⌕</kbd>
        </div>
        {providerCounts.size > 1 && (
          <div className="provider-filter" role="group" aria-label="Filter by provider">
            <button type="button" className={providerFilter === 'all' ? 'active' : ''} onClick={() => setProviderFilter('all')}>
              All <span>{catalog?.models.length ?? 0}</span>
            </button>
            {(catalog?.providers || []).map(p => (
              <button key={p.id} type="button" className={providerFilter === p.id ? 'active' : ''} onClick={() => setProviderFilter(p.id)}>
                <span className={`connection-dot ${connections[p.id]?.connected ? 'on' : ''}`} />
                {p.shortName} <span>{providerCounts.get(p.id) || 0}</span>
              </button>
            ))}
          </div>
        )}
        <div className="model-list">
          {catalogLoading
            ? <div className="list-message"><LoaderCircle size={15} className="spin" /> Loading catalog…</div>
            : !groups.size
              ? <div className="list-message">{search ? 'No matching models.' : 'No catalog available.'}</div>
              : Array.from(groups.entries()).map(([family, models]) => (
                <section className="model-group" key={family}>
                  <h2>{family}<span>{models.length}</span></h2>
                  {models.map(item => (
                    <div className="model-row" key={item.id}>
                      <button className={`model-item ${item.id === selected ? 'selected' : ''}`} aria-pressed={item.id === selected} title={item.id} onClick={() => { setSelected(item.id); setPicking(false); }}>
                        <span className="model-item-main">
                          <span>{item.name}</span>
                          <span className="model-item-badges">
                            <span className={`provider-pill ${item.provider || 'kie'}`}>{providerShort(item.provider)}</span>
                            {item.id === selected && <span className="selected-dot" />}
                          </span>
                        </span>
                        <code>{item.id}</code>
                        {!item.supported && <span className="unsupported-label">Parameters only</span>}
                      </button>
                      <button className={`icon pin-button ${pinned.includes(item.id) ? 'active' : ''}`} aria-pressed={pinned.includes(item.id)} aria-label={`Pin ${item.name}`} title={pinned.includes(item.id) ? 'Unpin model' : 'Pin model'} onClick={() => setPinned(old => old.includes(item.id) ? old.filter(id => id !== item.id) : [...old, item.id])}><Pin size={12} /></button>
                    </div>
                  ))}
                </section>
              ))}
        </div>
        <div className="catalog-footer">
          <div className="catalog-source"><span className="source-dot" />Official API schemas · {(catalog?.providers || []).map(p => p.shortName).join(' + ') || 'Kie'}</div>
          <p>{refreshing ? 'Refreshing documentation…' : catalog?.updatedAt ? `Kie synced ${formatDate(catalog.updatedAt)}` : 'Refresh to load models'}</p>
          {catalog?.coverage && <details><summary>Catalog coverage</summary><p>{catalog.coverage.imported} imported / {catalog.coverage.discovered} discovered<br />{catalog.coverage.unsupported} unsupported</p><pre>{JSON.stringify(catalog.coverage.failures, null, 2)}</pre></details>}
        </div>
      </> : <>
        <button className="model-switch" title="Change model" onClick={() => { setSearch(''); setPicking(true); }}>
          <span>
            <strong className="model-switch-title"><span>{model.name}</span><span className={`provider-pill ${activeProviderId}`}>{providerShort(activeProviderId)}</span></strong>
            <code>{model.id}</code>
          </span>
          <ChevronsUpDown size={15} />
        </button>
        <div className="preset-bar">
          <details className="presets" ref={presetsRef}>
            <summary><Bookmark size={12} />Presets{presets.length > 0 && <span className="count">{presets.length}</span>}<ChevronDown size={12} /></summary>
            <div className="preset-menu">
              {presets.map(preset => (
                <div className="preset-item" key={preset.name}>
                  <button className="preset-load" onClick={() => { applySettings(preset.settings); presetsRef.current?.removeAttribute('open'); }}>{preset.name}</button>
                  <button className="icon" title="Save current settings to this preset" aria-label={`Save current settings to ${preset.name}`} onClick={() => { setPresets(old => old.map(item => item.name === preset.name ? { ...item, settings } : item)); setSavedPreset(preset.name); window.setTimeout(() => setSavedPreset(''), 1600); }}>{savedPreset === preset.name ? <Check size={13} /> : <Save size={13} />}</button>
                  <button className="icon" title="Delete preset" aria-label={`Delete preset ${preset.name}`} onClick={() => setPresets(old => old.filter(item => item.name !== preset.name))}><Trash2 size={13} /></button>
                </div>
              ))}
              {!presets.length && <p className="hint">Save the current settings to reuse them with any model.</p>}
              <form className="preset-save" onSubmit={event => { event.preventDefault(); const name = presetName.trim(); if (!name) return; setPresets(old => [...old.filter(item => item.name !== name), { name, settings }]); setPresetName(''); }}>
                <input aria-label="Preset name" placeholder="Preset name" value={presetName} onChange={event => setPresetName(event.target.value)} />
                <button className="text-button" disabled={!presetName.trim()}><Plus size={12} />Save current</button>
              </form>
            </div>
          </details>
          <button className="text-button reset-button" title="Clear the current settings so each model uses its documented defaults" onClick={() => applySettings(noSettings)}><RotateCcw size={12} />Reset to defaults</button>
        </div>
        {error && <div className="error params-mobile-error" role="alert">{error}<button type="button" className="icon" aria-label="Dismiss parameter error" onClick={() => setError('')}><X size={14} /></button></div>}
        <form ref={formRef} onSubmit={generate} className="parameters-form">
          <div className="params-scroll">
            {(model.description || model.docsUrl) && (
              <div className="model-info">
                {model.description && <details className="model-description"><summary>About this model <ChevronDown size={12} /></summary><p>{model.description}</p></details>}
                {model.docsUrl && <a href={model.docsUrl} target="_blank" rel="noreferrer">API documentation <ArrowUpRight size={12} /></a>}
              </div>
            )}
            {!model.supported && <div className="unsupported-notice"><strong>Parameters available · generation unavailable</strong><p>{model.reason || 'This model’s API transport is not supported by this workspace.'}</p></div>}
            <div className="input-fields" key={`${selected}-${revision}-${variantIndex}`}>
              {inputVariants && (
                <div className="field">
                  <div className="field-heading"><label htmlFor="input-variant">Input source</label></div>
                  <select id="input-variant" aria-label="Input source" value={variantIndex} onChange={event => { setVariants(old => ({ ...old, [selected]: Number(event.target.value) })); setError(''); }}>
                    {inputVariants.map((variant, index) => <option key={index} value={index}>{(variant.title || Object.keys(variant.properties || {}).join(' / ') || `Option ${index + 1}`).replace(/_/g, ' ')}</option>)}
                  </select>
                  <p className="hint">Choose one documented input source. Only its fields are sent.</p>
                </div>
              )}
              {ordered(inputSchema).map(([name, schema]) => <Field key={name} name={name} schema={schema} required={inputSchema.required?.includes(name)} value={input[name]} upload={upload} onChange={value => setValue('input', name, value)} />)}
              {!Object.keys(inputSchema.properties || {}).length && <p className="muted">No documented input fields.</p>}
              {Object.keys(requestOptions.properties || {}).length > 0 && (
                <section className="request-options">
                  <h2>Request options</h2>
                  <p className="hint">Provider-level request fields, separate from model input.</p>
                  {ordered(requestOptions).map(([name, schema]) => <Field key={name} name={name} schema={schema} required={requestOptions.required?.includes(name)} value={options[name]} upload={upload} onChange={value => setValue('options', name, value)} />)}
                </section>
              )}
            </div>
            <div className="request-preview">
              <details>
                <summary>Request JSON <ChevronDown size={12} /></summary>
                <div className="preview-endpoint">
                  <code>{model.method} {model.endpoint}</code>
                  <button type="button" className="icon" title="Copy request JSON" aria-label="Copy request JSON" onClick={async () => { try { await navigator.clipboard.writeText(preview); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { setError('Clipboard unavailable. Select and copy the request JSON manually.'); } }}>{copied ? <Check size={13} /> : <Copy size={13} />}</button>
                </div>
                <pre tabIndex={0}>{preview}</pre>
                <span className="hint">{providerShort(activeProviderId)} API payload · no API key included</span>
              </details>
            </div>
          </div>
          <div className="generate-footer">
            <button type={activeConn?.connected ? 'submit' : 'button'} className="primary generate-button" disabled={!model.supported || submitting} onClick={!activeConn?.connected ? () => setDialogProvider(activeProviderId) : undefined}>
              {submitting ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />}
              {submitting ? 'Submitting…' : !model.supported ? 'Generation unavailable' : activeConn?.connected ? 'Generate image' : `Connect ${providerShort(activeProviderId)} to generate`}
              <kbd>⌘ ↵</kbd>
            </button>
            <span>{submitting ? 'Submitting once. Please don’t retry.' : 'Only documented defaults. No hidden overrides.'}</span>
          </div>
        </form>
      </>}</aside>
      <section className={`canvas-panel panel ${mobileTab === 'canvas' ? 'mobile-active' : ''}`} aria-label="Output canvas">
        <div className="canvas-toolbar">
          <div className="canvas-heading">
            <span>Canvas</span>
            {job && <span className={`provider-pill ${job.provider || 'kie'}`}>{providerShort(job.provider)}</span>}
            {job && <span className={`state-label ${job.state}`}>{pending(job) && <LoaderCircle size={11} className="spin" />}{job.state}</span>}
          </div>
          {job && (
            <div className="canvas-actions">
              {takes.length > 1 && (
                <span className="takes">
                  <button className="icon" aria-label="Previous take" disabled={take < 1} onClick={() => show(takes[take - 1])}><ChevronLeft size={15} /></button>
                  <span className="take-number" title={`Take ${take + 1} of ${takes.length}`}>{take + 1}/{takes.length}</span>
                  <button className="icon" aria-label="Next take" disabled={take >= takes.length - 1} onClick={() => show(takes[take + 1])}><ChevronRight size={15} /></button>
                </span>
              )}
              <button className="toolbar-button" disabled={submitting || pending(job)} title="Run this task again with the same parameters. The result becomes another take of this image." onClick={retry}><RefreshCw size={14} /><span>Retry</span></button>
            </div>
          )}
        </div>
        {error && <div className="error global-error" role="alert"><span>{error}</span><button className="icon" aria-label="Dismiss error" onClick={() => setError('')}><X size={14} /></button></div>}
        <div ref={stageRef} className={`canvas-stage ${shown ? 'has-image' : ''} ${panning ? 'panning' : ''}`} onPointerDown={grab} onPointerMove={move} onPointerUp={release} onPointerCancel={release}>
          {resultUrl && hideImages
            ? <div className="canvas-empty"><div className="empty-symbol"><EyeOff size={32} strokeWidth={1} /></div><h1>Image hidden</h1></div>
            : resultUrl && !imageError
              ? <img key={resultUrl} className="output-image" src={resultUrl} alt={`Generated output ${imageIndex + 1} from ${job?.modelName}`} draggable={false} style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${scale})`, visibility: shown ? undefined : 'hidden' }} onLoad={e => setLoaded({ url: resultUrl, width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })} onError={() => setImageError('The output image could not be loaded. The provider URL may have expired or the result may not be an image.')} />
              : <div className="canvas-empty">
                  <div className={`empty-symbol ${job && pending(job) ? 'working' : ''}`}>{job && pending(job) ? <LoaderCircle size={32} className="spin" strokeWidth={1} /> : <ImageIcon size={32} strokeWidth={1} />}</div>
                  <h1>{imageError ? 'Unable to load image' : job?.state === 'fail' ? 'Generation failed' : job && pending(job) ? job.state === 'generating' ? 'Creating your image' : job.state === 'queuing' ? 'In the queue' : `Waiting for ${providerShort(job.provider)}` : job?.state === 'success' ? 'No preview available' : 'Space for your next idea'}</h1>
                  <p>{imageError || job?.error || (job && pending(job) ? 'This is the live provider status. Your result will appear here when it’s ready.' : job ? 'The provider returned no image to display. Inspect the task details below.' : 'Choose a model from any connected provider, shape your prompt, and generate.')}</p>
                  {!job && <div className="empty-steps"><span>01 <b>Choose a model</b></span><span>02 <b>Make it yours</b></span><span>03 <b>Generate</b></span></div>}
                  {job && pending(job) && activeJobProvider && !activeJobProvider.connected && activeJobProvider.mode === 'async' && (
                    <button className="secondary" onClick={() => setDialogProvider(activeJobProvider.id)}><KeyRound size={14} />Reconnect {activeJobProvider.shortName} to resume polling</button>
                  )}
                  {imageError && <button className="secondary" onClick={() => setImageError('')}><RefreshCw size={14} />Retry image</button>}
                </div>}
        </div>
        {pollError && <div className="error polling-error" role="alert">Status check failed: {pollError}<span>Retrying automatically while connected.</span></div>}
        {job?.error && resultUrl && <div className="error">{job.error}</div>}
        {job && (
          <details className="task-details">
            <summary><span className="task-model">{job.modelName}</span><span className="task-toggle">Task details <ChevronDown size={12} /></span></summary>
            <p className="task-meta">
              {providerShort(job.provider)} · {formatDate(job.createdAt)}
              {job.creditsConsumed !== undefined && ` · ${job.creditsConsumed} credits used`}
              {job.usage?.total_tokens !== undefined && ` · ${job.usage.total_tokens.toLocaleString()} tokens`}
            </p>
            <pre>{JSON.stringify({ id: job.id, provider: job.provider || 'kie', model: job.model, input: job.input, options: job.options, state: job.state, error: job.error, usage: job.usage, raw: job.raw }, null, 2)}</pre>
          </details>
        )}
        {slots.length > 0 && <div className="filmstrip" ref={stripRef}>{slots.map(slot => { const shownTake = cover(slot), { job: item, index } = shownTake; return <button key={slot.key} className={`thumb ${item.state}`} aria-current={isShown(shownTake)} title={`${item.modelName} · ${formatDate(item.createdAt)}`} onClick={() => show(shownTake)}>{thumb(item, index)}{takeCount(slot)}</button>; })}</div>}
        <div className="canvas-bottom">
          <div className="zoom-controls" aria-label="Canvas zoom">
            <button className={!view ? 'active' : ''} onClick={() => setView(null)} title="Fit image"><Maximize size={12} />Fit</button>
            <button className={view?.scale === 1 ? 'active' : ''} onClick={() => setView({ scale: 1, x: 0, y: 0 })}>100%</button>
            <button className={view?.scale === 2 ? 'active' : ''} onClick={() => setView({ scale: 2, x: 0, y: 0 })}>200%</button>
            {shown && <span className="zoom-level">{Math.round(scale * 100)}%</span>}
          </div>
          <div className="canvas-actions">
            {resultUrl ? <a className="toolbar-button download" href={`/api/download?job=${encodeURIComponent(job!.id)}&index=${imageIndex}`} download><Download size={14} /><span>Download</span></a> : <span className="canvas-bottom-note">Image workspace</span>}
            {job && !pending(job) && <DeleteButton className="toolbar-button delete" label={resultUrl ? 'Delete image' : 'Delete task'} armed={armed('canvas', job.id, imageIndex)} onClick={() => deleteEntry('canvas', job.id, imageIndex)} onBlur={() => setConfirmDelete('')} />}
          </div>
        </div>
      </section>
      <aside className={`gallery panel ${mobileTab === 'history' ? 'mobile-active' : ''}`} aria-label="History">
        <div className="panel-title">
          <span className="gallery-title"><History size={14} />History{jobs.length > 0 && <span className="count">{jobs.length}</span>}</span>
          <button className="icon gallery-toggle" title={galleryOpen ? 'Collapse history' : 'Expand history'} aria-label={galleryOpen ? 'Collapse history' : 'Expand history'} aria-expanded={galleryOpen} onClick={() => setGalleryOpen(value => !value)}>{galleryOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}</button>
        </div>
        <div className="gallery-list" ref={galleryRef}>
          {!jobs.length && <p className="muted">Your generations will appear here.</p>}
          {slots.map(slot => {
            const shownTake = cover(slot), { job: item, index } = shownTake;
            return (
              <div key={slot.key} className="gallery-entry" onMouseLeave={() => setConfirmDelete('')}>
                <button className={`gallery-item ${item.state}`} aria-current={isShown(shownTake)} title={`${item.modelName} · ${formatDate(item.createdAt)}`} onClick={() => { show(shownTake); setMobileTab('canvas'); }}>
                  <span className="thumb">{thumb(item, index)}{takeCount(slot)}</span>
                  <span className="gallery-details">
                    <strong>{item.modelName}</strong>
                    <span>{typeof item.input.prompt === 'string' ? item.input.prompt : item.model}</span>
                    <small>
                      <span className={`provider-pill ${item.provider || 'kie'}`}>{providerShort(item.provider)}</span>
                      {formatDate(item.createdAt)}
                      {item.urls.length > 1 && ` · ${index + 1}/${item.urls.length}`}
                      {item.state !== 'success' && <span className={`state-label ${item.state}`}>{item.state}</span>}
                    </small>
                  </span>
                </button>
                {!pending(item) && <DeleteButton className="gallery-delete" tabIndex={-1} label={item.urls[index] ? 'Delete image' : 'Delete task'} armed={armed('gallery', item.id, index)} onClick={() => deleteEntry('gallery', item.id, index)} onBlur={() => setConfirmDelete('')} />}
              </div>
            );
          })}
        </div>
      </aside>
    </main>
    {dialogProvider && (
      <ConnectionsDialog
        connections={connections}
        initialProvider={dialogProvider}
        close={() => setDialogProvider(null)}
        onUpdate={(pid, next) => setConnections(old => ({ ...old, [pid]: next }))}
      />
    )}
  </div></ImagesHidden.Provider>;
}

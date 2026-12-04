import {
  documentFileName, parsePublicWikiIndex, parseWikiDocumentFile, parseWikiSearch, safeWikiUrl,
  type PublicWikiDocumentFile, type PublicWikiIndex, type WikiSearchEntries
} from '../utils/publicWiki';

export interface WikiSnapshot {
  status: 'idle' | 'loading' | 'ready' | 'error';
  index: PublicWikiIndex | null;
}

interface FileSnapshot<T> {
  status: WikiSnapshot['status'];
  data: T | null;
}

function createFile<T>(read: () => Promise<T>) {
  let snapshot: FileSnapshot<T> = { status: 'idle', data: null };
  const listeners = new Set<() => void>();
  const publish = (next: FileSnapshot<T>) => {
    snapshot = next;
    listeners.forEach((listener) => listener());
  };
  const load = async () => {
    if (snapshot.status === 'loading' || snapshot.status === 'ready') return;
    publish({ status: 'loading', data: null });
    try { publish({ status: 'ready', data: await read() }); }
    catch { publish({ status: 'error', data: null }); }
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    load
  };
}

export type WikiFile<T> = ReturnType<typeof createFile<T>>;

// All three files live in the same publication directory. No persistent client cache.
export function createPublicWikiClient(indexUrl: string, request: typeof fetch = fetch) {
  const read = async <T>(relative: string, timeoutMs: number, parse: (value: unknown) => T | null): Promise<T> => {
    const base = safeWikiUrl(indexUrl);
    if (!base) throw new Error('Invalid public index URL');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await request(relative ? new URL(relative, base).href : base, {
        credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-cache', signal: controller.signal
      });
      if (!response.ok || Number(response.headers.get('content-length')) > 8_000_000) throw new Error('Unavailable wiki file');
      const text = await response.text();
      if (text.length > 8_000_000) throw new Error('Wiki file too large');
      const parsed = parse(JSON.parse(text));
      if (parsed === null) throw new Error('Invalid wiki file');
      return parsed;
    } finally { clearTimeout(timeout); }
  };

  let snapshot: WikiSnapshot = { status: 'idle', index: null };
  let pending: Promise<void> | null = null;
  let checkedAt = 0;
  let generation: string | null = null;
  const documents = new Map<string, WikiFile<PublicWikiDocumentFile>>();
  let search: WikiFile<WikiSearchEntries> | null = null;
  const listeners = new Set<() => void>();
  const publish = (next: WikiSnapshot) => {
    snapshot = next;
    listeners.forEach((listener) => listener());
  };

  const load = (force = false): Promise<void> => {
    if (pending) return pending;
    if (!force && checkedAt && Date.now() - checkedAt < 60_000) return Promise.resolve();
    publish({ status: 'loading', index: null });
    pending = read('', 8_000, parsePublicWikiIndex).then((index) => {
      if (generation !== index.generatedAt) {
        documents.clear();
        search = null;
      }
      generation = index.generatedAt;
      publish({ status: 'ready', index });
    }).catch(() => {
      documents.clear();
      search = null;
      publish({ status: 'error', index: null });
    }).finally(() => {
      checkedAt = Date.now();
      pending = null;
    });
    return pending;
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    load,
    document(id: string) {
      if (!snapshot.index?.documents.some((doc) => doc.id === id)) return null;
      let file = documents.get(id);
      if (!file) {
        file = createFile(() => read('docs/' + documentFileName(id), 8_000, (value) => parseWikiDocumentFile(value, id)));
        documents.set(id, file);
      }
      return file;
    },
    search() {
      const index = snapshot.index;
      if (!index) return null;
      return search ??= createFile(() => read('wiki-search.json', 20_000, (value) => parseWikiSearch(value, index)));
    }
  };
}

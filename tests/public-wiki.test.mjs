import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixture = JSON.parse(readFileSync(join(root, 'tests/fixtures/wiki-index.json'), 'utf8'));
const output = mkdtempSync(join(tmpdir(), 'cha-amu-wiki-'));
const compiled = spawnSync(join(root, 'node_modules/.bin/tsc'), [
  '--ignoreConfig', 'src/utils/publicWiki.ts', 'src/api/publicWikiClient.ts', 'src/utils/router.ts', 'src/utils/search.ts',
  '--target', 'ES2022', '--module', 'ESNext', '--moduleResolution', 'Bundler', '--outDir', output
], { cwd: root, encoding: 'utf8' });
assert.equal(compiled.status, 0, compiled.stderr || compiled.stdout);
const moduleUrl = (name) => {
  const source = readFileSync(join(output, name), 'utf8').replace(/from ['"]([^'"]+)['"]/g, (_match, specifier) => {
    if (specifier === 'react') return `from '${import.meta.resolve('react')}'`;
    if (!specifier.startsWith('.')) throw new Error(`Unexpected import: ${specifier}`);
    const dependency = resolve(output, dirname(name), `${specifier}.js`).slice(output.length + 1);
    return `from '${moduleUrl(dependency)}'`;
  });
  return `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
};
let wiki, router, client, search, i18n;
try {
  [wiki, router, client, search, i18n] = await Promise.all([
    import(moduleUrl('utils/publicWiki.js')), import(moduleUrl('utils/router.js')),
    import(moduleUrl('api/publicWikiClient.js')), import(moduleUrl('utils/search.js')), import(moduleUrl('i18n.js'))
  ]);
} finally {
  rmSync(output, { recursive: true, force: true });
}

test('only exact kind/id resources with existing public document IDs enable a graph', () => {
  const index = wiki.parsePublicWikiIndex(fixture);
  assert.ok(index);
  assert.equal(wiki.connectedWikiResource(index, 'post', 'connected')?.id, 'connected');
  assert.equal(wiki.connectedWikiResource(index, 'asset', 'connected-asset')?.id, 'connected-asset');
  for (const id of ['unconnected', 'missing-document', 'missing-resource']) {
    assert.equal(wiki.connectedWikiResource(index, 'post', id), null);
  }
  assert.equal(wiki.connectedWikiResource(index, 'asset', 'connected'), null);
  assert.equal(wiki.connectedWikiResource(null, 'post', 'connected'), null);
  assert.equal(wiki.parsePublicWikiIndex({ ...fixture, version: 1 }), null);
  assert.deepEqual(wiki.parsePublicWikiIndex({ ...fixture, documents: [], resources: [] }).documents, []);
  // A shared tag must not add a relationship.
  assert.deepEqual(index.documents[1].links, []);
});

test('public resource paths over 240 characters survive parsing, exact connection lookup and both embed scopes up to 512', () => {
  const pathPrefix = 'assets/images/2026/';
  const pathSuffix = '/자료 그림 &참고#1.png';
  for (const length of [241, 512]) {
    const id = pathPrefix + 'long-path/'.repeat(52).slice(0, length - pathPrefix.length - pathSuffix.length) + pathSuffix;
    assert.equal(id.length, length);
    for (const kind of ['post', 'asset']) {
      const resource = {
        kind, id, title: 'Long public resource path',
        url: `https://cha-amu.github.io/${kind === 'post' ? 'posts' : 'archive'}/#${encodeURIComponent(id)}`,
        documentIds: ['wiki-one']
      };
      const index = wiki.parsePublicWikiIndex({ ...fixture, resources: [resource] });
      assert.deepEqual(index.resources, [resource]);
      assert.equal(wiki.connectedWikiResource(index, kind, id)?.id, id);
      assert.equal(wiki.connectedWikiResource(index, kind, id.slice(0, 240)), null);
      assert.equal(wiki.connectedWikiResource(index, kind === 'post' ? 'asset' : 'post', id), null);
      for (const scope of ['local', 'all']) {
        const url = new URL(wiki.wikiGraphUrl('http://localhost:5186/amuwiki/', kind, id, scope));
        assert.equal(url.searchParams.get('focus'), `${kind}:${id}`);
        assert.equal(url.searchParams.get('scope'), scope);
        assert.equal(url.hash, '');
      }
    }
  }
});

test('resource IDs over 512 are rejected without widening the separate 80-character document contract', () => {
  const documentId = 'd'.repeat(80);
  const tooLongDocumentId = `${documentId}x`;
  const tooLongResourceId = 'a'.repeat(513);
  const index = wiki.parsePublicWikiIndex({
    ...fixture,
    documents: [
      { ...fixture.documents[0], links: [{ target: `doc:${documentId}`, type: 'related' }, { target: tooLongDocumentId, type: 'related' }] },
      { ...fixture.documents[1], id: documentId },
      { ...fixture.documents[1], id: tooLongDocumentId }
    ],
    resources: [
      { ...fixture.resources[0], documentIds: [documentId, tooLongDocumentId] },
      { ...fixture.resources[0], kind: 'asset', id: tooLongResourceId }
    ]
  });
  assert.deepEqual(index.documents.map((document) => document.id), ['wiki-one', documentId]);
  assert.deepEqual(index.documents[0].links, [{ target: `doc:${documentId}`, type: 'related' }]);
  assert.deepEqual(index.resources[0].documentIds, [documentId]);
  assert.equal(index.resources.length, 1);
  assert.equal(wiki.connectedWikiResource(index, 'post', 'connected')?.id, 'connected');
  assert.equal(wiki.connectedWikiResource({ ...index, resources: [{ ...fixture.resources[0], id: tooLongResourceId }] }, 'post', tooLongResourceId), null);
  assert.equal(wiki.wikiGraphUrl(wiki.DEFAULT_WIKI_BASE_URL, 'asset', tooLongResourceId, 'local'), '');
  assert.equal(new URL(wiki.wikiDocumentUrl(wiki.DEFAULT_WIKI_BASE_URL, documentId)).hash, `#${documentId}`);
  assert.equal(wiki.wikiDocumentUrl(wiki.DEFAULT_WIKI_BASE_URL, tooLongDocumentId), wiki.DEFAULT_WIKI_BASE_URL);
});

test('invalid metadata, URLs and private extensions never become public graph/search records', () => {
  const input = structuredClone(fixture);
  input.documents.push({ ...input.documents[0], id: 'private-doc', private: true, title: 'Do not expose' });
  input.documents.push({ ...input.documents[0], id: '\ud800' });
  input.documents.push({ ...input.documents[0], id: 'bad-title', title: 'x'.repeat(301) });
  input.documents[0].links.push({ target: 'wiki-two', type: 'related', private: true });
  input.documents[0].links.push({ target: 'private-doc', type: 'related' });
  input.resources.push({ ...input.resources[0], id: 'unsafe', url: 'javascript:alert(1)' });
  input.resources.push({ ...input.resources[0], id: 'private-resource', private: true });
  input.resources[0].documentIds.push('private-doc');
  const index = wiki.parsePublicWikiIndex(input);
  assert.equal(index.documents.length, 2);
  assert.deepEqual(index.documents[0].links, fixture.documents[0].links);
  assert.deepEqual(index.resources[0].documentIds, ['wiki-one']);
  assert.equal(index.resources.length, 4);
  assert.doesNotMatch(JSON.stringify(index), /private|Do not expose|javascript/);
  assert.equal(wiki.parsePublicWikiIndex({ ...fixture, hiddenCount: 4 }), null);
  for (const url of ['javascript:alert(1)', 'data:text/html,test', '//example.com', 'https://a:b@example.com/', 'https://exam\nple.com']) {
    assert.equal(wiki.safeWikiUrl(url), null);
  }
});

test('iframe and document URLs encode punctuation, Unicode and existing kind prefixes exactly once', () => {
  const id = 'post:그림 /a?b&c=#😀';
  const url = new URL(wiki.wikiGraphUrl('http://localhost:5186/amuwiki/?old=1#old', 'post', id, 'local'));
  assert.equal(url.origin, 'http://localhost:5186');
  assert.equal(url.pathname, '/amuwiki/');
  assert.deepEqual([...url.searchParams], [['embed', 'graph'], ['focus', `post:${id}`], ['scope', 'local']]);
  assert.equal(url.hash, '');
  const full = new URL(wiki.wikiGraphUrl('http://localhost:5186/amuwiki/', 'asset', id, 'all'));
  assert.equal(full.searchParams.get('focus'), `asset:${id}`);
  assert.equal(full.searchParams.get('scope'), 'all');
  assert.equal(decodeURIComponent(new URL(wiki.wikiDocumentUrl(url.href, id)).hash.slice(1)), id);
  assert.equal(wiki.wikiGraphUrl(url.href, 'post', '\ud800', 'local'), '');
  assert.equal(wiki.wikiBaseUrl('javascript:alert(1)'), wiki.DEFAULT_WIKI_BASE_URL);
});

test('SPA navigation keeps wiki documents inside the blog and leaves only legacy/embed endpoints external', () => {
  const previous = globalThis.window;
  globalThis.window = { location: { href: 'https://cha-amu.github.io/posts/', origin: 'https://cha-amu.github.io' } };
  const event = { button: 0, defaultPrevented: false };
  const anchor = (href, attributes = []) => ({ href, target: '', hasAttribute: (key) => attributes.includes(key) });
  try {
    assert.equal(router.isPlainInternalNavigation(event, anchor('https://cha-amu.github.io/posts/#connected')), true);
    assert.equal(router.isPlainInternalNavigation(event, anchor('https://cha-amu.github.io/wiki/#wiki-one')), true);
    assert.equal(router.isPlainInternalNavigation(event, anchor('https://cha-amu.github.io/wiki?view=graph')), true);
    assert.equal(router.canonicalizeUrl('/wiki', '?q=fixture', '#wiki-one'), '/wiki/?q=fixture#wiki-one');
    assert.equal(router.isPlainInternalNavigation(event, anchor('https://cha-amu.github.io/amuwiki/#wiki-one')), false);
    assert.equal(router.isPlainInternalNavigation(event, anchor('https://cha-amu.github.io/amuwiki?view=graph')), false);
    assert.equal(router.isPlainInternalNavigation(event, anchor('http://localhost:5186/amuwiki/')), false);
    assert.equal(router.isPlainInternalNavigation(event, anchor('https://cha-amu.github.io/', ['data-native-navigation'])), false);
    assert.equal(router.isPlainInternalNavigation(event, anchor('https://cha-amu.github.io/posts/', ['download'])), false);
    router.navigateTo('/amuwiki/#wiki-one');
    assert.equal(globalThis.window.location.href, 'https://cha-amu.github.io/amuwiki/#wiki-one');
  } finally { globalThis.window = previous; }
});

test('document and overview maps use the separate embed endpoint while reading links use the blog', () => {
  const document = new URL(wiki.wikiGraphUrl(wiki.DEFAULT_WIKI_EMBED_URL, 'doc', 'wiki-one', 'local'));
  assert.equal(document.pathname, '/amuwiki/');
  assert.equal(document.searchParams.get('focus'), 'doc:wiki-one');
  const overview = new URL(wiki.wikiGraphUrl(wiki.DEFAULT_WIKI_EMBED_URL, 'all', '', 'local'));
  assert.equal(overview.searchParams.has('focus'), false);
  assert.equal(overview.searchParams.get('scope'), 'all');
  assert.equal(wiki.wikiDocumentUrl(wiki.DEFAULT_WIKI_BASE_URL, 'wiki-one'), 'https://blog.chaamu.net/wiki/#wiki-one');
  assert.equal(wiki.wikiGraphUrl(wiki.DEFAULT_WIKI_EMBED_URL, 'doc', 'x'.repeat(81), 'local'), '');
});

test('blog iframes ask for parent-filtered resources, compact layout and the reader language', () => {
  const inline = new URL(wiki.wikiGraphUrl(wiki.DEFAULT_WIKI_EMBED_URL, 'post', 'p1', 'local', { compact: true, lang: 'en', parentResources: true }));
  assert.deepEqual([...inline.searchParams], [['embed', 'graph'], ['focus', 'post:p1'], ['scope', 'local'], ['resources', 'parent'], ['compact', '1'], ['lang', 'en']]);
  const dialog = new URL(wiki.wikiGraphUrl(wiki.DEFAULT_WIKI_EMBED_URL, 'doc', 'wiki-one', 'all', { lang: 'ko', parentResources: true }));
  assert.deepEqual([...dialog.searchParams], [['embed', 'graph'], ['focus', 'doc:wiki-one'], ['scope', 'all'], ['resources', 'parent']]);
  assert.equal(wiki.wikiResourceKey('asset', 'asset:a.png'), 'asset:asset:a.png');
});

test('only the active iframe at the configured wiki origin can ask for the visible resource list', () => {
  const source = {};
  const event = { origin: 'http://localhost:5187', source, data: { type: 'amuwiki:ready' } };
  assert.equal(wiki.isWikiReadyMessage(event, source, 'http://localhost:5187/amuwiki/'), true);
  assert.equal(wiki.isWikiReadyMessage({ ...event, origin: 'https://example.com' }, source, 'http://localhost:5187/amuwiki/'), false);
  assert.equal(wiki.isWikiReadyMessage(event, {}, 'http://localhost:5187/amuwiki/'), false);
  assert.equal(wiki.isWikiReadyMessage({ ...event, data: { type: 'amuwiki:escape' } }, source, 'http://localhost:5187/amuwiki/'), false);
  assert.equal(wiki.isWikiEscapeMessage(event, source, 'http://localhost:5187/amuwiki/'), false);
});

test('concurrent consumers share one public fetch and a failed refresh clears previous data', async () => {
  let calls = 0;
  let resolveResponse;
  const pendingResponse = new Promise((resolve) => { resolveResponse = resolve; });
  const resource = client.createPublicWikiClient('https://example.com/wiki-index.json', async (_url, options) => {
    calls += 1;
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    if (calls === 1) return pendingResponse;
    throw new Error('Offline');
  });
  const first = resource.load();
  assert.equal(resource.load(true), first);
  assert.equal(resource.getSnapshot().status, 'loading');
  assert.equal(resource.getSnapshot().index, null);
  resolveResponse(new Response(JSON.stringify(fixture)));
  await first;
  assert.equal(calls, 1);
  assert.equal(resource.getSnapshot().status, 'ready');
  await resource.load();
  assert.equal(calls, 1);
  const refresh = resource.load(true);
  assert.equal(resource.getSnapshot().index, null);
  await refresh;
  assert.deepEqual(resource.getSnapshot(), { status: 'error', index: null });
});

test('HTTP failures and malformed index are errors; a valid empty index succeeds', async () => {
  for (const response of [new Response('', { status: 404 }), new Response('not JSON'), new Response('{"version":2}')]) {
    const resource = client.createPublicWikiClient('https://example.com/wiki-index.json', async () => response);
    await resource.load();
    assert.deepEqual(resource.getSnapshot(), { status: 'error', index: null });
  }
  const resource = client.createPublicWikiClient('https://example.com/wiki-index.json', async () => new Response(JSON.stringify({ ...fixture, documents: [], resources: [] })));
  await resource.load();
  assert.equal(resource.getSnapshot().status, 'ready');
  assert.deepEqual(resource.getSnapshot().index.documents, []);
});

test('only the active iframe at the configured wiki origin can request Escape dismissal', () => {
  const source = {};
  const event = { origin: 'http://localhost:5187', source, data: { type: 'amuwiki:escape' } };
  assert.equal(wiki.isWikiEscapeMessage(event, source, 'http://localhost:5187/amuwiki/'), true);
  assert.equal(wiki.isWikiEscapeMessage({ ...event, origin: 'https://example.com' }, source, 'http://localhost:5187/amuwiki/'), false);
  assert.equal(wiki.isWikiEscapeMessage(event, {}, 'http://localhost:5187/amuwiki/'), false);
  assert.equal(wiki.isWikiEscapeMessage({ ...event, data: null }, source, 'http://localhost:5187/amuwiki/'), false);
  assert.equal(wiki.isWikiEscapeMessage({ ...event, data: { type: 'other' } }, source, 'http://localhost:5187/amuwiki/'), false);
});

test('integrated search retains posts/assets and links wiki matches to the blog reading route', () => {
  const index = wiki.parsePublicWikiIndex(fixture);
  const posts = [{ id: 'post', title: 'Fixture post', body: 'body', tags: [], createdAt: '2026-10-07' }];
  const assets = [{ id: 'asset', title: 'Fixture asset', path: 'asset.png', fileName: 'asset.png', tags: [] }];
  const results = search.buildSearchResults(posts, assets, 'fixture', index.documents, 'http://localhost:5186/wiki/');
  assert.deepEqual(results.map((result) => result.type), ['post', 'asset', 'wiki', 'wiki']);
  assert.equal(results.find((result) => result.id === 'wiki-one').href, 'http://localhost:5186/wiki/#wiki-one');
  const searchFile = JSON.parse(readFileSync(join(root, 'tests/fixtures/wiki-search.json'), 'utf8'));
  const bodies = wiki.parseWikiSearch(searchFile, index);
  assert.deepEqual(search.buildSearchResults([], [], 'needle', index.documents), []);
  const [match] = search.buildSearchResults([], [], 'needle', index.documents, undefined, bodies);
  assert.equal(match.href, 'https://blog.chaamu.net/wiki/#wiki-one');
  assert.match(match.excerpt, /공개 문서 검색 본문 needle/);
  const [sourceMatch] = search.buildSearchResults([], [], 'Fixture source', index.documents, undefined, bodies);
  assert.equal(sourceMatch.id, match.id);
  assert.match(sourceMatch.excerpt, /공개 문서 첫머리/);
  assert.doesNotMatch(sourceMatch.excerpt, /Fixture source/);
  assert.deepEqual(search.buildSearchResults([], [], 'example.com/source', index.documents, undefined, bodies), []);
  assert.equal(search.buildSearchResults(posts, assets, '', index.documents).length, 0);
  const ranked = search.buildSearchResults([
    { id: 'mention', title: 'Notes', body: 'about tunneling', tags: [], createdAt: '2026-12-05' },
    { id: 'older-mention', title: 'Other notes', body: 'tunneling again', tags: [], createdAt: '2026-11-01' },
    { id: 'named', title: 'Tunneling', body: '', tags: [], createdAt: '2026-12-01' }
  ], [], 'Tunneling');
  assert.deepEqual(ranked.map((result) => result.id), ['named', 'mention', 'older-mention']);
});

test('wiki controls and search states have Korean and English translations', () => {
  assert.equal(i18n.translateFor('ko', 'nav.wiki'), '아무위키');
  assert.equal(i18n.translateFor('en', 'nav.wiki'), 'Wiki');
  for (const language of ['ko', 'en']) {
    for (const key of ['wiki.related', 'wiki.closeGraph', 'wiki.graphFor', 'wiki.localGraphTitle', 'wiki.fullGraphTitle', 'search.partialTotal', 'search.sourceFailed', 'search.wikiGroup', 'search.loadMoreWiki']) {
      const translation = i18n.translateFor(language, key, { title: 'Title', count: 2, source: 'Wiki' });
      assert.ok(translation && !translation.includes('{'), `${language}: ${key}`);
    }
  }
});

test('document names are unambiguous across path separators, case and UTF-8', () => {
  for (const [id, name] of Object.entries({
    'physics-tunneling': 'physics-tunneling', 'a/b': 'a~2fb', '..': '~2e~2e', 'A~b': '~41~7eb', '한': '~ed~95~9c'
  })) assert.equal(wiki.documentFileName(id), name + '.json');
});

test('detail must belong to the open card and contain only valid public fields and sources', () => {
  const doc = JSON.parse(readFileSync(join(root, 'tests/fixtures/docs/wiki-one.json'), 'utf8'));
  assert.deepEqual(wiki.parseWikiDocumentFile(doc, doc.id), doc);
  for (const patch of [{ id: 'other' }, { version: 1 }, { extra: true }, { body: 'x'.repeat(1_000_001) }, { sources: null }]) {
    assert.equal(wiki.parseWikiDocumentFile({ ...doc, ...patch }, doc.id), null);
  }
  const sources = [null, { ...doc.sources[0], private: true }, { label: 'unsafe', url: 'data:text/html,test' }, ...doc.sources];
  assert.deepEqual(wiki.parseWikiDocumentFile({ ...doc, sources }, doc.id), doc);
});

test('search enriches only available public IDs across releases and keeps list leads for missing bodies', () => {
  const file = JSON.parse(readFileSync(join(root, 'tests/fixtures/wiki-search.json'), 'utf8'));
  const first = file.documents[0];
  const second = file.documents[1];
  const entries = wiki.parseWikiSearch({ ...file, generatedAt: '2027-01-01', documents: [
    { ...second, private: true }, { ...second, id: 'not-in-list' }, { ...first, body: null },
    { ...first, sources: [...first.sources, { label: 'unsafe', url: 'javascript:void(0)' }] },
    { ...first, body: 'duplicate' }
  ] }, fixture);
  assert.deepEqual([...entries], [[first.id, { body: first.body, sources: first.sources }]]);
  assert.deepEqual(search.buildSearchResults([], [], fixture.documents[1].lead, fixture.documents, undefined, entries)
    .map((result) => result.id), [second.id]);
  for (const patch of [{ version: 1 }, { private: true }, { documents: null }, { generatedAt: null }]) {
    assert.equal(wiki.parseWikiSearch({ ...file, ...patch }, fixture), null);
  }
});

test('only requested wiki files load; readers share them until a new publication', async () => {
  const base = 'https://example.com/preview/';
  let index = fixture;
  const calls = [];
  const resource = client.createPublicWikiClient(base + 'wiki-index.json', async (url) => {
    const path = url.slice(base.length);
    calls.push(path);
    return Response.json(path === 'wiki-index.json' ? index : JSON.parse(readFileSync(join(root, 'tests/fixtures', path))));
  });
  await resource.load();
  const doc = resource.document('wiki-one');
  const search = resource.search();
  assert.deepEqual(calls, ['wiki-index.json']);
  await Promise.all([doc.load(), doc.load()]);
  await resource.document('wiki-one').load();
  assert.ok(doc.getSnapshot().data.sources.length);
  await search.load();
  await resource.search().load();
  assert.deepEqual(calls, ['wiki-index.json', 'docs/wiki-one.json', 'wiki-search.json']);
  index = { ...fixture, generatedAt: '2027-01-01' };
  await resource.load(true);
  assert.equal(resource.search().getSnapshot().status, 'idle');
  assert.equal(resource.document('wiki-one').getSnapshot().status, 'idle');
});

test('index rechecks at 60 seconds; a slow search gets 20 seconds without holding the list', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000 });
  const paths = [];
  const resource = client.createPublicWikiClient('https://example.com/wiki-index.json', (url, { signal }) => {
    const path = new URL(url).pathname;
    paths.push(path);
    if (paths.length === 1) return Promise.resolve(Response.json(fixture));
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  });
  await resource.load();
  const search = resource.search();
  const fullText = search.load();
  t.mock.timers.tick(19_999);
  assert.equal(search.getSnapshot().status, 'loading');
  assert.equal(resource.getSnapshot().status, 'ready');
  t.mock.timers.tick(1);
  await fullText;
  assert.equal(search.getSnapshot().status, 'error');
  t.mock.timers.tick(39_999);
  await resource.load();
  assert.deepEqual(paths, ['/wiki-index.json', '/wiki-search.json']);
  t.mock.timers.tick(1);
  const refresh = resource.load();
  t.mock.timers.tick(7_999);
  assert.equal(resource.getSnapshot().status, 'loading');
  t.mock.timers.tick(1);
  await refresh;
  assert.deepEqual(resource.getSnapshot(), { status: 'error', index: null });
});

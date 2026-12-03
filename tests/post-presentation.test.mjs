import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tscPath = resolve(repoRoot, 'node_modules/.bin/tsc');

function compileSource(sourcePath, outputPath) {
  const outputDirectory = mkdtempSync(join(tmpdir(), 'cha-amu-post-presentation-'));
  const compile = spawnSync(tscPath, [
    '--ignoreConfig',
    sourcePath,
    '--target', 'ES2022',
    '--module', 'ESNext',
    '--moduleResolution', 'Bundler',
    '--outDir', outputDirectory
  ], { cwd: repoRoot, encoding: 'utf8' });

  try {
    assert.equal(compile.status, 0, compile.stderr || compile.stdout || `Failed to compile ${sourcePath}.`);
    return readFileSync(join(outputDirectory, outputPath), 'utf8');
  } finally {
    rmSync(outputDirectory, { recursive: true, force: true });
  }
}

async function importSource(source) {
  return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
}

async function importCompiledSource(sourcePath, outputPath) {
  const outputDirectory = mkdtempSync(join(repoRoot, '.test-post-presentation-'));
  const compile = spawnSync(tscPath, [
    '--ignoreConfig',
    sourcePath,
    '--target', 'ES2022',
    '--module', 'ESNext',
    '--moduleResolution', 'Bundler',
    '--esModuleInterop',
    '--outDir', outputDirectory
  ], { cwd: repoRoot, encoding: 'utf8' });

  try {
    assert.equal(compile.status, 0, compile.stderr || compile.stdout || `Failed to compile ${sourcePath}.`);
    return await import(`${pathToFileURL(join(outputDirectory, outputPath)).href}?test=${Date.now()}`);
  } finally {
    rmSync(outputDirectory, { recursive: true, force: true });
  }
}

test('fenced code, tables, and ordered lists render as block Markdown', async () => {
  const { renderMarkdown } = await importCompiledSource('src/utils/markdown.ts', 'markdown.js');
  const html = renderMarkdown([
    '## 구조',
    '',
    '```text',
    '정적 <사이트>',
    '    ↓',
    'API',
    '```',
    '',
    '| 이름 | 상태 |',
    '| --- | :---: |',
    '| 글 | 공개 |',
    '',
    '1. 첫째',
    '2. 둘째'
  ].join('\n'));

  assert.match(html, /<pre><code class="language-text">정적 &lt;사이트&gt;\n    ↓\nAPI<\/code><\/pre>/);
  assert.match(html, /<table>/);
  assert.match(html, /<thead><tr><th>이름<\/th><th class="markdown-align-center">상태<\/th><\/tr><\/thead>/);
  assert.match(html, /<tbody><tr><td>글<\/td><td class="markdown-align-center">공개<\/td><\/tr><\/tbody>/);
  assert.match(html, /<ol>\n<li>첫째<\/li>\n<li>둘째<\/li>\n<\/ol>/);
  assert.doesNotMatch(html, /```/);
});

test('inline and display math render with KaTeX without changing code spans', async () => {
  const { renderMarkdown } = await importCompiledSource('src/utils/markdown.ts', 'markdown.js');
  const html = renderMarkdown([
    '섭식량은 $C = 0.375 \\times \\frac{F}{F + 0.02}$로 계산한다.',
    '',
    '$$',
    'r_{\\mathrm{net}} = P_{\\mathrm{gross}} - R - S',
    '$$',
    '',
    '`$not_math$`, \\$10, 가격 $10와 $20은 수식이 아니다.',
    '',
    '```text',
    '$still_not_math$',
    '```'
  ].join('\n'));

  assert.match(html, /class="markdown-math markdown-math--inline"/);
  assert.match(html, /class="markdown-math markdown-math--block"/);
  assert.match(html, /class="katex"/);
  assert.match(html, /<mfrac>/);
  assert.ok(html.includes('<code>$not_math$</code>, $10, 가격 $10와 $20은 수식이 아니다.'));
  assert.ok(html.includes('<pre><code class="language-text">$still_not_math$</code></pre>'));
  assert.doesNotMatch(html, /katex-error/);
});

test('Markdown images can request a smaller presentation without changing their file URL', async () => {
  const { renderMarkdown } = await importCompiledSource('src/utils/markdown.ts', 'markdown.js');
  const html = renderMarkdown(
    '![계산 도식](../../assets/images/calculation.png#medium)',
    { baseUrl: 'https://cha-amu.github.io/storage/posts/2026/' }
  );

  assert.match(html, /class="markdown-image markdown-image--medium"/);
  assert.match(html, /src="https:\/\/cha-amu\.github\.io\/storage\/assets\/images\/calculation\.png#medium"/);
});

test('standalone YouTube links render a poster before loading the privacy-enhanced player', async () => {
  const { renderMarkdown } = await importCompiledSource('src/utils/markdown.ts', 'markdown.js');
  const linked = renderMarkdown('[222123 영상](https://youtu.be/kcu0r7O-TzY)');
  const plain = renderMarkdown('https://www.youtube.com/watch?v=kcu0r7O-TzY');
  const unsafe = renderMarkdown('[영상](https://example.com/watch?v=kcu0r7O-TzY)');

  assert.match(linked, /class="markdown-video"/);
  assert.match(linked, /class="markdown-video__trigger"/);
  assert.match(linked, /data-youtube-id="kcu0r7O-TzY"/);
  assert.match(linked, /data-youtube-title="222123 영상"/);
  assert.match(linked, /aria-label="YouTube 영상 재생: 222123 영상"/);
  assert.match(linked, /src="https:\/\/i\.ytimg\.com\/vi\/kcu0r7O-TzY\/hqdefault\.jpg"/);
  assert.doesNotMatch(linked, /<iframe/);
  assert.match(plain, /data-youtube-id="kcu0r7O-TzY"/);
  assert.doesNotMatch(plain, /<iframe/);
  assert.doesNotMatch(unsafe, /<iframe/);
  assert.doesNotMatch(unsafe, /markdown-video__trigger/);
  assert.match(unsafe, /<a href="https:\/\/example\.com\/watch\?v=kcu0r7O-TzY"/);
});

test('a dictionary term address on its own line renders the example frame of that term', async () => {
  const { renderMarkdown } = await importCompiledSource('src/utils/markdown.ts', 'markdown.js');
  const linked = renderMarkdown('[터널링 "예시"](https://whatsitcalled.chaamu.net/ko/tunneling/)');
  const plain = renderMarkdown('https://whatsitcalled.chaamu.net/en/continuous-collision-detection');
  const inline = renderMarkdown('사전의 [터널링](https://whatsitcalled.chaamu.net/ko/tunneling/) 항목');
  const listed = renderMarkdown('- [터널링](https://whatsitcalled.chaamu.net/ko/tunneling/)');

  assert.match(linked, /^<div class="markdown-example"><iframe class="markdown-example__frame" /);
  assert.match(linked, /src="https:\/\/whatsitcalled\.chaamu\.net\/embed\/\?id=tunneling&amp;lang=ko&amp;theme=light"/);
  assert.match(linked, /title="터널링 &quot;예시&quot;"/);
  assert.match(linked, /loading="lazy"/);
  assert.match(plain, /src="https:\/\/whatsitcalled\.chaamu\.net\/embed\/\?id=continuous-collision-detection&amp;lang=en&amp;theme=light"/);
  assert.match(plain, /title="용어 예시"/);
  // Inside a sentence or a list the address stays an ordinary link.
  for (const html of [inline, listed]) {
    assert.doesNotMatch(html, /<iframe/);
    assert.match(html, /<a href="https:\/\/whatsitcalled\.chaamu\.net\/ko\/tunneling\/"/);
  }
  // Only a term address becomes a frame: not the list, the policy, another site, or an address with more in it.
  for (const address of [
    'https://whatsitcalled.chaamu.net/ko/',
    'https://whatsitcalled.chaamu.net/ko/privacy/',
    'https://whatsitcalled.chaamu.net/embed/?id=tunneling',
    'https://whatsitcalled.chaamu.net/ko/tunneling/?q=1',
    'https://whatsitcalled.chaamu.net/ko/Tunneling/',
    'https://whatsitcalled.chaamu.net.example.com/ko/tunneling/',
    'http://whatsitcalled.chaamu.net/ko/tunneling/',
    'https://example.com/ko/tunneling/'
  ]) {
    assert.doesNotMatch(renderMarkdown(address), /<iframe/, address);
    assert.doesNotMatch(renderMarkdown(`[예시](${address})`), /<iframe/, address);
  }
});

test('active editing refreshes an administrator session before the final two-minute window', async () => {
  const source = compileSource('src/utils/adminSessionRefresh.ts', 'adminSessionRefresh.js');
  const { shouldRefreshAdminSession } = await importSource(source);
  const base = {
    hasActivity: true,
    refreshInFlight: false,
    remainingMs: 9 * 60_000,
    now: 60_000,
    lastServerRefreshAt: 0,
    refreshLeadMs: 2 * 60_000,
    refreshThrottleMs: 30_000
  };

  assert.equal(shouldRefreshAdminSession({ ...base, refreshForActiveUse: true }), true);
  assert.equal(shouldRefreshAdminSession({ ...base, refreshForActiveUse: false }), false);
  assert.equal(shouldRefreshAdminSession({
    ...base,
    refreshForActiveUse: true,
    lastServerRefreshAt: 45_000
  }), false);
});

test('date-only metadata renders without inventing a clock time', async () => {
  const compiled = compileSource('src/utils/date.ts', 'utils/date.js');
  const source = compiled.replace(
    "import { getLanguageLocale } from '../i18n';",
    "const getLanguageLocale = () => 'ko-KR';"
  );
  const { formatDate } = await importSource(source);

  assert.equal(formatDate('2026-07-12'), '2026. 7. 12.');
  assert.match(formatDate('2026-07-12T11:34:38.256Z'), /(오전|오후) \d{1,2}:\d{2}/);
});

test('wiki link resolution applies to rendered links, preserves code examples and unlinks unavailable targets', async () => {
  const { renderMarkdown } = await importCompiledSource('src/utils/markdown.ts', 'markdown.js');
  const seen = [];
  const url = 'https://cha-amu.github.io/amuwiki/#topic';
  const html = renderMarkdown([
    `[Topic](${url})`, '',
    '[UNAVAILABLE_LABEL](https://cha-amu.github.io/wiki/#unavailable)', '',
    `\`[Literal](${url})\``, '', '```md', `[Example](${url})`, '```'
  ].join('\n'), { resolveLink(value) {
    seen.push(value);
    return value.endsWith('#topic') ? { href: '/wiki/#topic', target: '_self' } : null;
  } });
  assert.deepEqual(seen, [url, 'https://cha-amu.github.io/wiki/#unavailable']);
  assert.match(html, /<a href="\/wiki\/#topic">Topic<\/a>/);
  assert.doesNotMatch(html, /target="_blank"|#unavailable/);
  assert.match(html, /<p>UNAVAILABLE_LABEL<\/p>/);
  assert.match(html, /<code>\[Literal\]\(https:\/\/cha-amu.github.io\/amuwiki\/#topic\)<\/code>/);
  assert.match(html, /<pre><code class="language-md">\[Example\]\(https:\/\/cha-amu.github.io\/amuwiki\/#topic\)<\/code><\/pre>/);
});

test('post activity timestamp prefers the latest edit over publication time', async () => {
  const source = compileSource('src/utils/postTimestamp.ts', 'postTimestamp.js');
  const { postTimestamp } = await importSource(source);

  assert.equal(postTimestamp({
    createdAt: '2026-07-12T10:00:00.000Z',
    publishedAt: '2026-07-12T10:30:00.000Z',
    updatedAt: '2026-07-12T11:34:38.256Z'
  }), '2026-07-12T11:34:38.256Z');
});

test('backslash escapes show the punctuation itself, while code keeps the backslash', async () => {
  const { renderMarkdown } = await importCompiledSource('src/utils/markdown.ts', 'markdown.js');
  const inline = renderMarkdown('2\\~4px, \\*별표\\*, \\[대괄호\\](주소), `a\\*b`');
  const heading = renderMarkdown('\\# 제목이 아닌 문장');

  assert.ok(inline.includes('2~4px, *별표*, [대괄호](주소), <code>a\\*b</code>'), inline);
  assert.doesNotMatch(inline, /<em>|<a /);
  assert.ok(heading.includes('# 제목이 아닌 문장'), heading);
  assert.doesNotMatch(heading, /<h1/);
});

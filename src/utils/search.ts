import type { ArchiveAsset, Post, SearchResult } from '../types';
import { postTimestamp } from './postTimestamp';
import { normalizeText } from './strings';
import { rankBySearch } from './searchRank';
import { DEFAULT_WIKI_BASE_URL, wikiDocumentUrl, type PublicWikiDocument, type WikiSearchEntries } from './publicWiki';

const SEARCH_SNIPPET_LENGTH = 180;

function compactSearchText(value: unknown): string {
  return String(value || '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`#>*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fallbackSnippet(values: unknown[]): string {
  const value = values.map(compactSearchText).find(Boolean) || '';
  if (value.length <= SEARCH_SNIPPET_LENGTH) return value;
  return `${value.slice(0, SEARCH_SNIPPET_LENGTH).trim()}…`;
}

function matchedSnippet(values: unknown[], query: string, fallbackValues: unknown[]): string {
  for (const value of values) {
    const text = compactSearchText(value);
    const matchIndex = normalizeText(text).indexOf(query);
    if (matchIndex < 0) continue;

    const start = Math.max(0, matchIndex - 64);
    const end = Math.min(text.length, matchIndex + query.length + 104);
    const prefix = start > 0 ? '…' : '';
    const suffix = end < text.length ? '…' : '';
    return `${prefix}${text.slice(start, end).trim()}${suffix}`;
  }
  return fallbackSnippet(fallbackValues);
}

function resultTime(result: SearchResult): number | null {
  const time = Date.parse(result.date || '');
  return Number.isFinite(time) ? time : null;
}

/** As the lists are sorted by default: latest first, the same day by title, undated last; closer matches before all of these. */
function rankResults(results: SearchResult[], query: string): SearchResult[] {
  const latestFirst = [...results].sort((a, b) => {
    const aTime = resultTime(a);
    const bTime = resultTime(b);
    if (aTime !== bTime) {
      if (aTime === null) return 1;
      if (bTime === null) return -1;
      return bTime - aTime;
    }
    return a.title.localeCompare(b.title);
  });
  return rankBySearch(latestFirst, query, (result) => result.title, (result) => result.tags);
}

export function buildSearchResults(posts: Post[], assets: ArchiveAsset[], query: string, documents: PublicWikiDocument[] = [], wikiBaseUrl = DEFAULT_WIKI_BASE_URL, entries?: WikiSearchEntries | null): SearchResult[] {
  const q = normalizeText(query);
  if (!q) return [];

  const postResults: SearchResult[] = [];
  const assetResults: SearchResult[] = [];
  const wikiResults: SearchResult[] = [];
  const matches = (parts: string[]) => parts.some((part) => normalizeText(part).includes(q));

  for (const post of posts) {
    const parts = [post.title, post.excerpt || '', post.body, ...post.tags];
    if (matches(parts)) {
      postResults.push({
        id: post.id,
        type: 'post',
        title: post.title,
        excerpt: matchedSnippet([post.excerpt, post.body], q, [post.excerpt, post.body]),
        tags: post.tags,
        href: `/posts/#${encodeURIComponent(post.id)}`,
        date: postTimestamp(post)
      });
    }
  }

  for (const asset of assets) {
    const parts = [asset.title, asset.description || '', asset.fileName, asset.path, ...asset.tags];
    if (matches(parts)) {
      assetResults.push({
        id: asset.id,
        type: 'asset',
        title: asset.title,
        excerpt: matchedSnippet([asset.description, asset.fileName, asset.path], q, [asset.description, asset.fileName, asset.path]),
        tags: asset.tags,
        href: `/archive/#${encodeURIComponent(asset.id)}`,
        date: asset.updatedAt || asset.createdAt,
        fileName: asset.fileName,
        imageUrl: asset.imageUrl,
        kind: asset.kind
      });
    }
  }

  for (const document of documents) {
    const entry = entries?.get(document.id);
    const body = entry?.body ?? document.lead;
    if (!matches([document.title, body, ...document.tags]) && !entry?.sources.some((source) => matches([source.label]))) continue;
    wikiResults.push({
      id: document.id,
      type: 'wiki',
      title: document.title,
      excerpt: matchedSnippet([body], q, [body]),
      tags: document.tags,
      href: wikiDocumentUrl(wikiBaseUrl, document.id),
      date: document.updated || undefined
    });
  }
  // The page lists posts, assets and documents apart, each closest match first.
  return [...rankResults(postResults, q), ...rankResults(assetResults, q), ...rankResults(wikiResults, q)];
}

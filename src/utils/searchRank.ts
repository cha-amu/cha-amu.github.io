import { normalizeText } from './strings';

/** The qualifier that tells same-named documents apart, as in 「터널링 (물리 엔진)」. */
const TITLE_QUALIFIER = /\s*[(（][^()（）]*[)）]\s*$/u;

/**
 * How closely an item matches a search, as a wiki's search ranks by relevance: 0 when its title
 * is the query (a qualifier in parentheses aside), 1 when its title begins with the query, 2 when
 * its title contains it, 3 when a tag does, 4 when only other text does.
 */
function searchRank(normalizedQuery: string, title: string, tags: readonly string[]): number {
  const name = normalizeText(title);
  if (name === normalizedQuery || normalizeText(title.replace(TITLE_QUALIFIER, '')) === normalizedQuery) return 0;
  if (name.startsWith(normalizedQuery)) return 1;
  if (name.includes(normalizedQuery)) return 2;
  if (tags.some((tag) => normalizeText(tag).includes(normalizedQuery))) return 3;
  return 4;
}

/** Lists closer matches of a search first; items that match alike keep the order they came in. */
export function rankBySearch<T>(
  items: readonly T[],
  query: string,
  title: (item: T) => string,
  tags: (item: T) => readonly string[]
): T[] {
  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) return [...items];
  const ranks = new Map(items.map((item) => [item, searchRank(normalizedQuery, title(item), tags(item))]));
  return [...items].sort((a, b) => (ranks.get(a) ?? 4) - (ranks.get(b) ?? 4));
}

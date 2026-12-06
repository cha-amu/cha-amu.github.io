import { Component, ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { writeCachedPosts } from '../api/storageClient';
import { AppLayout } from '../components/AppLayout';
import { BackToTopButton } from '../components/BackToTopButton';
import { ContentFilterBar, SiteSearchLink } from '../components/ContentFilterBar';
import { ErrorState, LoadingState, EmptyState } from '../components/PageState';
import { IncrementalLoadMore } from '../components/IncrementalLoadMore';
import { MarkdownView } from '../components/MarkdownView';
import { TagList } from '../components/TagList';
import { WikiGraph, WikiResourceDocuments } from '../components/WikiGraph';
import { TagFilterPanel, countTagOptions } from '../components/TagFilterPanel';
import { useIncrementalItems } from '../hooks/useIncrementalItems';
import { translate, useI18n } from '../i18n';
import { refreshPosts, usePublicResource } from '../stores/publicDataStore';
import { formatDate } from '../utils/date';
import { postTimestamp } from '../utils/postTimestamp';
import { scrollToEntry } from '../utils/scrollToEntry';
import { navigateTo, readHashId } from '../utils/router';
import { excerpt, normalizeText } from '../utils/strings';
import { rankBySearch } from '../utils/searchRank';

const POSTS_BATCH_SIZE = 10;

interface PendingPostScroll {
  id: string;
}

export class PostsErrorBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : '' };
  }

  render() {
    if (this.state.message !== null) {
      return (
        <AppLayout>
          <ErrorState
            message={translate('posts.recovered', { message: this.state.message || translate('posts.failed') })}
            onRetry={() => { writeCachedPosts([]); window.location.reload(); }}
          />
        </AppLayout>
      );
    }
    return this.props.children;
  }
}

export function PostsPage() {
  const { locale, t } = useI18n();
  const postsResource = usePublicResource('posts');
  const posts = postsResource.items;
  const postsCount = useRef(posts.length);
  const [selectedId, setSelectedId] = useState(() => readHashId());
  const initialSelectionApplied = useRef(Boolean(selectedId));
  const pendingPostScroll = useRef<PendingPostScroll | null>(selectedId ? { id: selectedId } : null);
  const stopEntryScroll = useRef<(() => void) | null>(null);
  const [postScrollRequest, setPostScrollRequest] = useState(0);
  const [query, setQuery] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);

  const requestPostScroll = useCallback((id: string) => {
    pendingPostScroll.current = { id };
    setPostScrollRequest((current) => current + 1);
  }, []);

  useEffect(() => {
    postsCount.current = posts.length;
  }, [posts.length]);

  const load = useCallback((options: { force?: boolean; silent?: boolean } = {}) => {
    void refreshPosts({ force: options.force, silent: options.silent ?? postsCount.current > 0 }).catch(() => undefined);
  }, []);

  useEffect(() => {
    load({ silent: postsCount.current > 0 });
  }, [load]);

  useEffect(() => {
    const syncHash = () => {
      const hashId = readHashId();
      setSelectedId(hashId);

      if (!hashId) {
        pendingPostScroll.current = null;
        return;
      }
      if (pendingPostScroll.current?.id !== hashId) requestPostScroll(hashId);
    };
    window.addEventListener('hashchange', syncHash);
    window.addEventListener('popstate', syncHash);
    return () => {
      window.removeEventListener('hashchange', syncHash);
      window.removeEventListener('popstate', syncHash);
    };
  }, [requestPostScroll]);

  useEffect(() => {
    if (initialSelectionApplied.current || !posts[0]) return;
    initialSelectionApplied.current = true;
    setSelectedId(posts[0].id);
  }, [posts]);

  const tagOptions = useMemo(() => countTagOptions(posts, locale), [locale, posts]);
  const filteredPosts = useMemo(() => {
    const q = normalizeText(query);
    const matchingPosts = posts.filter((post) => {
      const tagOk = selectedTags.length === 0 || selectedTags.every((tag) => post.tags.includes(tag));
      const queryOk = !q || [post.title, post.excerpt || '', post.body, ...post.tags]
        .some((part) => normalizeText(part).includes(q));
      return tagOk && queryOk;
    });
    return rankBySearch(matchingPosts, query, (post) => post.title, (post) => post.tags);
  }, [posts, query, selectedTags]);
  const selectedPost = useMemo(() => filteredPosts.find((post) => post.id === selectedId) || null, [filteredPosts, selectedId]);
  const {
    visibleItems: visiblePosts,
    shownCount,
    totalCount,
    hasMore,
    loadMore,
    ensureVisible
  } = useIncrementalItems(filteredPosts, POSTS_BATCH_SIZE);
  const selectedIndex = useMemo(() => filteredPosts.findIndex((post) => post.id === selectedId), [filteredPosts, selectedId]);

  useEffect(() => {
    if (!selectedId || !filteredPosts.length || filteredPosts.some((post) => post.id === selectedId)) return;

    const pendingId = pendingPostScroll.current?.id;
    const awaitingPendingPost = pendingId === selectedId && !postsResource.loadedAt && !postsResource.error;
    if (awaitingPendingPost) return;

    if (pendingId === selectedId) pendingPostScroll.current = null;
    setSelectedId(filteredPosts[0].id);
  }, [filteredPosts, postsResource.error, postsResource.loadedAt, selectedId]);

  useEffect(() => {
    ensureVisible(selectedIndex);
  }, [ensureVisible, selectedIndex]);

  useLayoutEffect(() => {
    const request = pendingPostScroll.current;
    if (!request || request.id !== selectedId) return;
    if (!visiblePosts.some((post) => post.id === request.id)) return;

    const target = document.getElementById(request.id);
    if (!target) return;

    pendingPostScroll.current = null;
    target.focus({ preventScroll: true });
    stopEntryScroll.current?.();
    stopEntryScroll.current = scrollToEntry(target);
  }, [postScrollRequest, selectedId, visiblePosts]);

  useEffect(() => () => stopEntryScroll.current?.(), []);

  const openPost = (id: string) => {
    setSelectedId(id);
    requestPostScroll(id);
  };

  const closePost = () => {
    pendingPostScroll.current = null;
    stopEntryScroll.current?.();
    setSelectedId('');
    navigateTo(`${window.location.pathname}${window.location.search}`);
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((current) => current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]);
  };

  const resetFilters = () => {
    setQuery('');
    setSelectedTags([]);
  };

  return (
    <AppLayout>
      <h1 className="sr-only">{t('posts.title')}</h1>
      {postsResource.status === 'loading' ? <LoadingState /> : null}
      {postsResource.status === 'error' ? <ErrorState message={postsResource.error} onRetry={() => load({ force: true })} /> : null}
      {postsResource.status === 'ready' && !posts.length ? <EmptyState label={t('posts.empty')} /> : null}
      {postsResource.status === 'ready' && posts.length ? (
        <>
          <ContentFilterBar
            label={t('posts.search')}
            query={query}
            placeholder={t('posts.searchPlaceholder')}
            queryLabel={t('posts.searchQuery')}
            shownCount={shownCount}
            totalCount={totalCount}
            filtered={Boolean(query.trim() || selectedTags.length)}
            onQueryChange={setQuery}
            onReset={resetFilters}
          />
          <div className="tagged-layout">
            <section className="post-flow tagged-main" aria-label={t('posts.list')}>
              {visiblePosts.map((post) => {
                const expanded = selectedPost?.id === post.id;
                const titleId = `post-title-${encodeURIComponent(post.id)}`;
                const bodyId = `post-body-${encodeURIComponent(post.id)}`;
                return (
                  <article
                    aria-labelledby={titleId}
                    className={`post-entry ${expanded ? 'post-entry--active' : ''}`}
                    id={post.id}
                    key={post.id}
                    tabIndex={expanded ? -1 : undefined}
                  >
                    <a
                      aria-controls={bodyId}
                      aria-expanded={expanded}
                      className="post-entry__summary"
                      href={`#${encodeURIComponent(post.id)}`}
                      onClick={(event) => {
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                        if (expanded) {
                          event.preventDefault();
                          closePost();
                          return;
                        }
                        openPost(post.id);
                      }}
                    >
                      <h2 id={titleId}>{post.title}</h2>
                      <p>{post.excerpt || excerpt(post.body)}</p>
                      <TagList tags={post.tags} />
                      <p className="meta">{formatDate(postTimestamp(post))}</p>
                    </a>
                    {expanded ? (
                      <div className="post-entry__body" id={bodyId}>
                        <MarkdownView markdown={post.body} baseUrl={post.markdownBaseUrl} rootUrl={post.markdownRootUrl} />
                        <WikiResourceDocuments kind="post" id={post.id} />
                      </div>
                    ) : null}
                  </article>
                );
              })}
              {filteredPosts.length === 0 ? <EmptyState label={t('posts.noTagMatch')} action={query.trim() ? <SiteSearchLink query={query} /> : undefined} /> : null}
              <IncrementalLoadMore
                hasMore={hasMore}
                label={t('posts.loadMore', { count: Math.min(POSTS_BATCH_SIZE, totalCount - shownCount) })}
                onLoadMore={loadMore}
              />
            </section>
            <TagFilterPanel
              before={<WikiGraph resource={selectedPost ? { kind: 'post', id: selectedPost.id, title: selectedPost.title } : null} />}
              label={t('posts.title')}
              tags={tagOptions}
              selectedTags={selectedTags}
              onToggleTag={toggleTag}
              onClearTags={() => setSelectedTags([])}
            />
          </div>
        </>
      ) : null}
      <BackToTopButton />
    </AppLayout>
  );
}

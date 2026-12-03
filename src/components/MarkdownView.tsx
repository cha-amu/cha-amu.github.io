import 'katex/dist/katex.min.css';
import { useLayoutEffect, useMemo, useRef, type MouseEvent } from 'react';
import { renderMarkdown, TERM_EXAMPLE_ORIGIN, type MarkdownOptions } from '../utils/markdown';

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

function activateYoutubeVideo(event: MouseEvent<HTMLDivElement>) {
  const target = event.target instanceof Element
    ? event.target.closest<HTMLButtonElement>('.markdown-video__trigger[data-youtube-id]')
    : null;
  if (!target || !event.currentTarget.contains(target)) return;

  const videoId = target.dataset.youtubeId || '';
  if (!YOUTUBE_ID.test(videoId)) return;

  const iframe = document.createElement('iframe');
  iframe.src = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1`;
  iframe.title = target.dataset.youtubeTitle || 'YouTube video';
  iframe.loading = 'eager';
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
  iframe.allowFullscreen = true;
  target.replaceWith(iframe);
}

/** Far above any example; a wrong report cannot stretch the page without end. */
const TERM_EXAMPLE_MAX_HEIGHT = 4000;
const TERM_EXAMPLE_MIN_WIDTH = 240;

const isSize = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** The example page reports { type: 'wic:embed-size', height, width }: its height as laid out now and
 * the widest frame it uses. Its frame takes that height, and the box around it gets no wider than
 * that width, so an example on a phone stage sits in a narrow box instead of a wide empty one. */
function resizeTermExample(body: HTMLElement, event: MessageEvent) {
  if (event.origin !== TERM_EXAMPLE_ORIGIN) return;
  const data: unknown = event.data;
  if (!data || typeof data !== 'object') return;
  const { type, height, width } = data as { type?: unknown; height?: unknown; width?: unknown };
  if (type !== 'wic:embed-size' || !isSize(height)) return;
  for (const frame of body.querySelectorAll<HTMLIFrameElement>('iframe.markdown-example__frame')) {
    if (frame.contentWindow !== event.source) continue;
    frame.style.height = `${Math.min(Math.ceil(height), TERM_EXAMPLE_MAX_HEIGHT)}px`;
    const box = frame.parentElement;
    if (box && isSize(width)) {
      const border = box.offsetWidth - box.clientWidth;
      box.style.maxWidth = `${Math.max(Math.ceil(width), TERM_EXAMPLE_MIN_WIDTH) + border}px`;
    }
    return;
  }
}

export function MarkdownView({
  markdown,
  baseUrl,
  rootUrl,
  resolveLink
}: {
  markdown?: string | null;
  baseUrl?: string;
  rootUrl?: string;
  resolveLink?: MarkdownOptions['resolveLink'];
}) {
  const html = useMemo(
    () => renderMarkdown(markdown || '', { baseUrl, rootUrl, resolveLink }),
    [markdown, baseUrl, rootUrl, resolveLink]
  );
  // React writes innerHTML again whenever this object is a new one, even with the same HTML.
  // That would reload every frame in the body (a playing video, an example in use) on each
  // render of the page around it, so the object changes only when the HTML does.
  const content = useMemo(() => ({ __html: html }), [html]);
  const hasYoutubeVideo = html.includes('class="markdown-video__trigger"');
  const hasTermExample = html.includes('class="markdown-example__frame"');
  const bodyRef = useRef<HTMLDivElement>(null);

  // A layout effect, so the listener is in place before a frame from this render can load and report.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!hasTermExample || !body) return;
    const onMessage = (event: MessageEvent) => resizeTermExample(body, event);
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [hasTermExample]);

  return (
    <div
      ref={bodyRef}
      className="markdown-body"
      onClick={hasYoutubeVideo ? activateYoutubeVideo : undefined}
      dangerouslySetInnerHTML={content}
    />
  );
}

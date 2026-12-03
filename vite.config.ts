import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { Plugin, PreviewServer, ViteDevServer } from 'vite';

const canonicalRoutes = new Set(['/posts', '/things', '/guestbook', '/archive', '/wiki', '/search', '/privacy', '/admin']);
const spaRoutes = new Set(['/', '/posts/', '/things/', '/guestbook/', '/archive/', '/wiki/', '/search/', '/privacy/', '/admin/']);
const staticRouteDirs = ['posts', 'things', 'guestbook', 'archive', 'wiki', 'search', 'privacy', 'admin'];

// Cloudflare Web Analytics site "blog.chaamu.net". The token is public: it ships in the page HTML.
// The tag is the snippet from the dashboard (Web Analytics > blog.chaamu.net > Manage site).
const webAnalyticsToken = '2fe946e5cdb344628b264697c2046e8d';
const webAnalyticsTag = `<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "${webAnalyticsToken}"}'></script>`;
// Placed right before </body>, keeping the indentation of index.html.
const webAnalyticsBlock = `  ${webAnalyticsTag}\n  `;
// The admin screen is the operator's own page, so it sends no visit statistics.
const routeDirsWithoutAnalytics = new Set(['admin']);

function splitUrl(originalUrl = '') {
  const match = originalUrl.match(/^([^?#]*)(.*)$/);
  return { pathname: match?.[1] || '/', suffix: match?.[2] || '' };
}

function redirectCanonicalRoute(
  req: { url?: string },
  res: { statusCode: number; setHeader: (name: string, value: string) => void; end: () => void },
  next: () => void
) {
  const { pathname, suffix } = splitUrl(req.url || '');
  if (canonicalRoutes.has(pathname)) {
    res.statusCode = 302;
    res.setHeader('Location', `${pathname}/${suffix}`);
    res.end();
    return;
  }
  next();
}

function rewriteSpaRoute(req: { url?: string }, _res: unknown, next: () => void) {
  const { pathname, suffix } = splitUrl(req.url || '');
  if (pathname !== '/' && spaRoutes.has(pathname)) {
    req.url = `/${suffix}`;
  }
  next();
}

function spaRouting(): Plugin {
  return {
    name: 'cha-amu-spa-routing',
    // Built pages only: the dev server and test fixtures send no visit statistics.
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        if (context.server) return html;
        return html.replace('</body>', `${webAnalyticsBlock}</body>`);
      }
    },
    configureServer(server: ViteDevServer) {
      server.middlewares.use(redirectCanonicalRoute);
      server.middlewares.use(rewriteSpaRoute);
    },
    configurePreviewServer(server: PreviewServer) {
      server.middlewares.use(redirectCanonicalRoute);
      server.middlewares.use(rewriteSpaRoute);
    },
    writeBundle() {
      const indexPath = resolve(__dirname, 'dist/index.html');
      const fallbackPath = resolve(__dirname, 'dist/404.html');
      if (!existsSync(indexPath)) return;

      const indexHtml = readFileSync(indexPath, 'utf8');
      if (indexHtml.split(webAnalyticsBlock).length !== 2) {
        throw new Error('dist/index.html must contain the Web Analytics tag exactly once.');
      }
      const htmlWithoutAnalytics = indexHtml.replace(webAnalyticsBlock, '');

      copyFileSync(indexPath, fallbackPath);
      for (const routeDir of staticRouteDirs) {
        const outputDir = resolve(__dirname, 'dist', routeDir);
        mkdirSync(outputDir, { recursive: true });
        writeFileSync(resolve(outputDir, 'index.html'), routeDirsWithoutAnalytics.has(routeDir) ? htmlWithoutAnalytics : indexHtml);
      }
    }
  };
}

export default defineConfig({
  plugins: [spaRouting(), react()],
  build: {
    rollupOptions: {
      input: resolve(__dirname, 'index.html')
    }
  }
});

import { execSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Where the `kwami` SDK really lives. With a local checkout linked in
 * (`bun link`), node_modules/kwami is a junction to a sibling folder that Vite
 * would otherwise refuse to serve; without one this is just node_modules/kwami.
 */
function kwamiRoot(): string[] {
  try {
    return [realpathSync(fileURLToPath(new URL('./node_modules/kwami', import.meta.url)))];
  } catch {
    return [];
  }
}

/**
 * A linked SDK lives outside the project root, so Vite neither watches its build output nor
 * drops its cached transforms when it changes. Rebuilding the SDK then left the browser on
 * the old renderer until a server restart. Watch its dist and reload when it changes.
 */
function watchLinkedKwami(): Plugin {
  return {
    name: 'kwami:watch-linked-sdk',
    apply: 'serve',
    configureServer(server) {
      const dists = kwamiRoot()
        .filter((root) => !root.split(sep).includes('node_modules'))
        .map((root) => normalize(join(root, 'dist')).toLowerCase());
      if (!dists.length) return;
      server.watcher.add(dists);
      let timer: ReturnType<typeof setTimeout> | undefined;
      server.watcher.on('change', (file) => {
        const changed = normalize(file).toLowerCase();
        if (!dists.some((dist) => changed.startsWith(dist))) return;
        // A library build rewrites dozens of files; reload once when it settles.
        clearTimeout(timer);
        timer = setTimeout(() => {
          server.moduleGraph.invalidateAll();
          server.ws.send({ type: 'full-reload' });
        }, 300);
      });
    },
  };
}

/**
 * Which build a tab is running, shown next to the update button so a phone stuck on
 * an old deploy can be told apart from one on the current build at a glance.
 */
function buildInfo(): { sha: string; builtAt: string } {
  let sha = process.env.GITHUB_SHA ?? '';
  if (!sha) {
    try {
      sha = execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
    } catch {
      sha = '';
    }
  }
  return { sha: sha.slice(0, 7) || 'dev', builtAt: new Date().toISOString() };
}

// https://vite.dev/config/
export default defineConfig({
  define: {
    __APP_BUILD__: JSON.stringify(buildInfo()),
  },
  plugins: [
    watchLinkedKwami(),
    vue({
      template: {
        compilerOptions: {
          // Treat iconify-icon as a custom element (Web Component)
          isCustomElement: (tag) => tag === 'iconify-icon',
        },
      },
    }),
    {
      // Strip console/debugger from production bundles only.
      //
      // `apply: 'build'` rather than a top-level minify option: vitest merges
      // this config, and a global drop would strip console from the test run
      // and break any test asserting on a warning. It must also not fire in
      // `vite dev`, where console is the debugging channel.
      // Vite 8 minifies with oxc. `esbuild.drop` is ignored.
      name: 'kwami:drop-console-in-build',
      apply: 'build',
      config() {
        return {
          build: {
            rolldownOptions: {
              output: {
                minify: {
                  compress: { dropConsole: true, dropDebugger: true },
                  mangle: true,
                },
              },
            },
          },
        };
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      // Registered from src/lib/registerServiceWorker.ts, which also reloads open tabs
      // onto a new deploy. The injected registerSW.js only registered the worker.
      injectRegister: false,
      includeAssets: [
        'sphere.svg',
        'welcome.mp3',
        'pwa-192.png',
        'pwa-512.png',
        'pwa-512-maskable.png',
        'apple-touch-icon.png',
      ],
      manifest: {
        id: '/',
        name: 'Kwami App',
        short_name: 'Kwami',
        description: 'Kwami AI voice agent app',
        theme_color: '#050608',
        background_color: '#050608',
        display: 'standalone',
        orientation: 'any',
        lang: 'en',
        scope: '/',
        start_url: '/',
        categories: ['utilities', 'productivity'],
        icons: [
          { src: '/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/pwa-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          { src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png', purpose: 'any' },
          { src: '/sphere.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        // The plugin only sets these two itself when it injects the registration.
        // Without them a new worker waits for every tab to close, so a reload
        // keeps showing the old build.
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,mp3}'],
        // The 55 tour tracks under `public/audio/tour` are ~380 MB together,
        // and precaching is install-time and all-or-nothing: including them
        // would make every visitor pull the whole crate down before the app
        // worked offline, and since vite-plugin-pwa 0.20.2 it simply fails the
        // build on the 2 MiB per-file ceiling. The crate is loaded lazily, one
        // record at a time, so it belongs in the runtime cache below instead.
        // Overriding this drops workbox's default, hence node_modules here.
        // `welcome.mp3` sits at the public root and stays precached.
        globIgnores: ['**/node_modules/**/*', '**/audio/tour/**'],
        // Otherwise the worker answers a download with the app's index.html.
        navigateFallbackDenylist: [/^\/downloads\//],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.(?:gstatic|googleapis)\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts',
              expiration: { maxEntries: 16, maxAgeSeconds: 60 * 60 * 24 * 365 },
              // Cross-origin font responses are opaque (status 0); without
              // this they cache unpredictably.
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Tolerates a `?v=` cache-buster: anchored on .mp3 alone, a
            // query string would quietly fall through to the network.
            urlPattern: /\/audio\/tour\/[^?]+\.mp3(?:\?.*)?$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'kwami-soundtrack',
              // Around 10 MB a record: hold a few recent ones, not the crate.
              expiration: { maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
              // An audio element asks for byte ranges, and a 206 is not
              // cacheable on its own; this serves the slice from the full
              // response workbox stored.
              rangeRequests: true,
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
    // A linked SDK brings its own three.js dev copy; two copies break instanceof checks.
    dedupe: ['three'],
  },
  server: {
    port: 5173,
    strictPort: true,
    fs: {
      allow: [searchForWorkspaceRoot(process.cwd()), ...kwamiRoot()],
    },
    // `tauri dev` compiles into src-tauri/target while Vite runs; watching it made Windows
    // throw EBUSY on the DLL being written and took the dev server down with it.
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  build: {
    // The entry chunk was 2.63 MB, over workbox's 2 MiB precache ceiling, so
    // vite-plugin-pwa (>=0.20.2) failed the build outright. Splitting the
    // heavy vendors keeps every chunk precacheable and lets the app shell
    // load without waiting on Three.js or LiveKit.
    rollupOptions: {
      output: {
        // Vite 8 (Rolldown) only accepts a function here. The object form
        // mapped package names to chunk names; this matches the same packages
        // by their resolved path.
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'three';
          if (id.includes('/node_modules/kwami/')) return 'kwami';
          if (id.includes('/node_modules/@supabase/supabase-js/')) return 'supabase';
          if (
            id.includes('/node_modules/vue/') ||
            id.includes('/node_modules/pinia/') ||
            id.includes('/node_modules/vue-i18n/') ||
            id.includes('/node_modules/vue-toastification/')
          ) {
            return 'vendor';
          }
        },
      },
    },
  },
});

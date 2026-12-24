import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'node:path';

// `--mode single` builds one self-contained index.html with the full shell (for previews).
// `--mode admin` / `--mode employee` build the two separate single-file apps into dist-admin / dist-employee.
const OUT: Record<string, string> = { single: 'dist', admin: 'dist-admin', employee: 'dist-employee', perspective: 'dist-perspective', 'perspective-demo': 'dist-perspective-demo', sim: 'dist-sim' };
// `--mode sim` builds a single file with the anonymised demo data plus the end state of the scheduler-day simulation (src/data/sim-state.json).
// `--mode server` builds the hosted app (dist-server): signs in against the API in server/, no data in the bundle.
const PWA_HEAD = `<link rel="manifest" href="/manifest.webmanifest" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content="Urnik UC" />
  </head>`;
// The hosted app can be added to the home screen (needed for push notifications on iPhone).
const pwaHead = () => ({ name: 'uc-pwa-head', transformIndexHtml: (html: string) => html.replace('</head>', PWA_HEAD) });
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode in OUT ? [viteSingleFile()] : []), ...(mode === 'server' ? [pwaHead()] : [])],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  base: './',
  build: OUT[mode] ? { outDir: OUT[mode] } : mode === 'server' ? { outDir: 'dist-server' } : {},
  server: { proxy: { '/api': 'http://localhost:8787' } },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'supabase/**/*.test.ts', 'server/**/*.test.ts'] },
}));

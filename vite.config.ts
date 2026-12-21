import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'node:path';

// `--mode single` builds one self-contained index.html with the full shell (for previews).
// `--mode admin` / `--mode employee` build the two separate single-file apps into dist-admin / dist-employee.
const OUT: Record<string, string> = { single: 'dist', admin: 'dist-admin', employee: 'dist-employee', perspective: 'dist-perspective', 'perspective-demo': 'dist-perspective-demo' };
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode in OUT ? [viteSingleFile()] : [])],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  base: './',
  build: OUT[mode] ? { outDir: OUT[mode] } : {},
  test: { environment: 'node', include: ['src/**/*.test.ts', 'supabase/**/*.test.ts'] },
}));

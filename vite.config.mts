import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** The VS Code extension → dist. `--mode host` builds the extension itself, otherwise its webview. */
export default defineConfig(({ mode }) => {
  const outDir = resolve('dist');
  const alias = { '@shared': resolve('src/shared') };
  if (mode === 'host') {
    return {
      resolve: { alias },
      ssr: { noExternal: true, external: ['vscode'] },
      build: {
        license: { fileName: 'extension-licenses.md' },
        ssr: true,
        target: 'node22',
        outDir,
        emptyOutDir: false,
        minify: true,
        rollupOptions: {
          input: resolve('src/extension/extension.ts'),
          external: ['vscode'],
          output: { format: 'cjs' as const, entryFileNames: 'extension.js' },
        },
      },
    };
  }
  return {
    root: 'src/webview',
    resolve: { alias },
    plugins: [react(), tailwindcss()],
    build: {
      outDir,
      emptyOutDir: true,
      license: { fileName: 'webview-licenses.md' },
      rollupOptions: {
        input: resolve('src/webview/main.tsx'),
        output: { format: 'es' as const, entryFileNames: 'webview.js', assetFileNames: 'webview[extname]' },
      },
    },
  };
});

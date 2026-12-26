import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from 'tailwindcss';

export default defineConfig({
  publicDir: false,
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  css: { postcss: { plugins: [tailwindcss('./tailwind.config.cjs')] } },
  plugins: [{
    name: 'demo-font-licenses',
    generateBundle() {
      for (const family of ['noto-sans-sc', 'fredoka', 'chill-round']) {
        this.emitFile({
          type: 'asset',
          fileName: `assets/fonts/${family}-OFL.txt`,
          source: readFileSync(new URL(`./src/assets/fonts/${family}-OFL.txt`, import.meta.url)),
        });
      }
    },
  }],
  build: {
    outDir: 'dist-demo',
    rollupOptions: { input: 'demo.html' },
  },
});

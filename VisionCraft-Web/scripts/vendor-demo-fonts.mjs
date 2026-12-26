import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import postcss from 'postcss';

const destination = fileURLToPath(new URL('../src/assets/fonts/', import.meta.url));
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const families = [
  { family: 'Noto Sans SC', slug: 'noto-sans-sc', upstream: 'notosanssc' },
  { family: 'Noto Serif SC', slug: 'noto-serif-sc', upstream: 'notoserifsc' },
  { family: 'Fredoka', slug: 'fredoka', upstream: 'fredoka', axes: 'wght@400..700' },
];

async function download(url) {
  const response = await fetch(url, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${response.status} downloading ${url}`);
  return response;
}

await mkdir(destination, { recursive: true });
for (const { family, slug, upstream, axes = 'wght@400..600' } of families) {
  if (process.argv[2] && process.argv[2] !== slug) continue;
  const endpoint = new URL('https://fonts.googleapis.com/css2');
  endpoint.search = new URLSearchParams({ family: `${family}:${axes}`, display: 'swap' });
  const stylesheet = postcss.parse(await (await download(endpoint)).text());
  const files = new Map();
  stylesheet.walkDecls('src', declaration => {
    const match = declaration.value.match(/^url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\) format\('woff2'\)$/);
    if (!match) throw new Error(`Unexpected font source: ${declaration.value}`);
    if (!files.has(match[1])) files.set(match[1], `${slug}-${String(files.size).padStart(3, '0')}.woff2`);
    declaration.value = `url('./${files.get(match[1])}') format('woff2')`;
  });
  const pending = [...files];
  let bytes = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (pending.length) {
      const [url, filename] = pending.shift();
      const buffer = Buffer.from(await (await download(url)).arrayBuffer());
      if (buffer.toString('ascii', 0, 4) !== 'wOF2') throw new Error(`Invalid WOFF2: ${filename}`);
      await writeFile(join(destination, filename), buffer);
      bytes += buffer.length;
    }
  }));
  const license = await (await download(`https://raw.githubusercontent.com/google/fonts/main/ofl/${upstream}/OFL.txt`)).text();
  await writeFile(join(destination, `${slug}-OFL.txt`), license);
  await writeFile(join(destination, `${slug}.css`), `/* Vendored from ${endpoint}; see ${slug}-OFL.txt. */\n${stylesheet.toString()}`);
  console.log(`${family}: ${files.size} local WOFF2 subsets, ${(bytes / 1024 / 1024).toFixed(2)} MiB`);
}

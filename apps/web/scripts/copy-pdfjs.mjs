// The viewer loads its worker, fonts and decoders from our own origin, never a CDN.
import { cpSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const pdfjs = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'));
const out = join(import.meta.dirname, '../public/pdfjs');

mkdirSync(out, { recursive: true });
cpSync(join(pdfjs, 'legacy/build/pdf.worker.min.mjs'), join(out, 'pdf.worker.min.mjs'));
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  cpSync(join(pdfjs, dir), join(out, dir), { recursive: true });
}

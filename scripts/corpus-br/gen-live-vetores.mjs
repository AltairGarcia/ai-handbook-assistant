// Writes live-v2/src/vetores.js: the bge-m3 vectors of the corpus as a module the Worker bundles (a Worker has no disk).
// Source: data/v2-vetores-<provedor>.json (scripts/v2-vetores.js), checked against the current docs/corpus-br by carregarVetores
// (same corpus version, every section present, one dimension). Per-section token counts stay in the data file.
// The object goes through JSON.parse of a string literal: for ~1 MB of numbers it parses faster than an object literal.
// It also stamps SHA_VETORES = sha256(JSON.stringify(trechos)), first 16 hex, which GET /v2/saude reports as `vetores`.
//   node scripts/corpus-br/gen-live-vetores.mjs [arquivo=data/v3-vetores-busca.json] [outFile=live-v2/src/vetores.js]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { conferirVetores } from '../../busca-v2.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arquivo = process.argv[2] || 'data/v3-vetores-busca.json';
const out = process.argv[3] ? path.resolve(process.argv[3]) : path.join(root, 'live-v2', 'src', 'vetores.js');
const v = conferirVetores(JSON.parse(fs.readFileSync(path.resolve(root, arquivo), 'utf8')));
const { provedor: p, modelo, dim, corpus_version, n, texto, prefixo, arredondamento, gerado_em, trechos } = v;
const modulo = { provedor: p, modelo, dim, corpus_version, n, texto, prefixo, arredondamento, gerado_em, trechos };
fs.writeFileSync(out, `// Gerado de ${arquivo} por scripts/corpus-br/gen-live-vetores.mjs (${n} trechos, dim ${dim}, corpus ${corpus_version}). Não editar à mão.\n`
  + `export const VETORES = JSON.parse(${JSON.stringify(JSON.stringify(modulo))});\n`
  + `export const SHA_VETORES = ${JSON.stringify(crypto.createHash('sha256').update(JSON.stringify(trechos)).digest('hex').slice(0, 16))};\n`);
console.log(`wrote ${path.relative(root, out)}: ${n} sections, dim ${dim}, ${modelo}, corpus ${corpus_version}, ${fs.statSync(out).size} bytes`);

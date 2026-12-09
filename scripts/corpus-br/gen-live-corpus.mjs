// Regenerates live/src/corpus.js (the copy of the corpus the Worker bundles) from docs/corpus-br/*.md with the same
// loader the repository uses (loadCorpusBr), so ids, headings and text cannot drift. Run after scripts/corpus-br/build.sh:
//   node scripts/corpus-br/gen-live-corpus.mjs [corpusDir] [outFile]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCorpusBr, CORPUS_BR_DIR } from '../../br.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = process.argv[2] ? path.resolve(process.argv[2]) : CORPUS_BR_DIR;
const out = process.argv[3] ? path.resolve(process.argv[3]) : path.join(root, 'live', 'src', 'corpus.js');
const secs = loadCorpusBr(dir).chunks.map((c) => ({ id: c.id, h: c.heading, t: c.text }));
fs.writeFileSync(out, `// Gerado de docs/corpus-br/ por scripts/corpus-br/gen-live-corpus.mjs (as mesmas ${secs.length} seções do repositório). Não editar à mão.\nexport const SECS = ${JSON.stringify(secs)};\n`);
console.log(`wrote ${path.relative(root, out)}: ${secs.length} sections`);

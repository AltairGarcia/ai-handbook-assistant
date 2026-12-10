// Regenerates the copy of the corpus a Worker bundles (live-v2/src/corpus.js by default; live/ is the frozen v1 and is not regenerated) from
// docs/corpus-br/*.md with the same loader the repository uses (loadCorpusBr), so ids, headings and text cannot drift.
// It also stamps VERSAO_CORPUS (the corpus version hash of loadCorpusBr): the Worker has no .md files to hash, and the v2 checks
// this stamp against the corpus_version of its vectors. Run after scripts/corpus-br/build.sh:
//   node scripts/corpus-br/gen-live-corpus.mjs [corpusDir] [outFile]
//   node scripts/corpus-br/gen-live-corpus.mjs docs/corpus-br live-v2/src/corpus.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCorpusBr, CORPUS_BR_DIR } from '../../br.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = process.argv[2] ? path.resolve(process.argv[2]) : CORPUS_BR_DIR;
const out = process.argv[3] ? path.resolve(process.argv[3]) : path.join(root, 'live-v2', 'src', 'corpus.js');
const corpus = loadCorpusBr(dir);
const secs = corpus.chunks.map((c) => ({ id: c.id, h: c.heading, t: c.text }));
fs.writeFileSync(out, `// Gerado de docs/corpus-br/ por scripts/corpus-br/gen-live-corpus.mjs (as mesmas ${secs.length} seções do repositório). Não editar à mão.\n`
  + `export const SECS = ${JSON.stringify(secs)};\n`
  + `export const VERSAO_CORPUS = ${JSON.stringify(corpus.version)};\n`);
console.log(`wrote ${path.relative(root, out)}: ${secs.length} sections, corpus version ${corpus.version}`);

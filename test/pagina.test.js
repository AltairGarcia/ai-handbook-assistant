// As duas regras da tela (pagina/resposta.js), contra as respostas gravadas na rodada de 23/12/2026. Sem IA.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../pagina/resposta.js';

const { corte, parcial } = globalThis.RESPOSTA;
const { linhas } = JSON.parse(fs.readFileSync(new URL('../evals/results/2026-12-23-v3-real-run.json', import.meta.url), 'utf8'));
const v3 = linhas.filter((l) => l.v === 'v3' && l.outcome === 'grounded');
const primeira = (t) => t.slice(0, corte(t));

test('primeira frase: em destaque com a citação junto, sem perder texto', () => {
  assert.equal(primeira('Pode vender até 1/3 das férias [clt-art-143]. O pedido é feito antes [clt-art-143].'), 'Pode vender até 1/3 das férias [clt-art-143].');
  assert.equal(primeira('Cada hora extra vale no mínimo 50% a mais. [clt-art-59] [cf-art-7-xvi] O resto vem depois.'), 'Cada hora extra vale no mínimo 50% a mais. [clt-art-59] [cf-art-7-xvi]');
  assert.equal(primeira('Uma frase só, sem mais nada depois dela [clt-art-58].'), 'Uma frase só, sem mais nada depois dela [clt-art-58].');
  assert.equal(corte(''), 0);
});

test('primeira frase: abreviação não corta, e "Sim." sozinho leva a frase seguinte', () => {
  const abrev = 'A regra está no art. 7º da Constituição e na Emenda nº. 141 de 2026 [cf-art-7-xv].';
  assert.equal(primeira(abrev + ' Depois vem outra.'), abrev);
  const sim = 'Sim. O teletrabalho precisa constar do contrato [clt-art-75-c].';
  assert.equal(primeira(sim + ' Depois vem outra.'), sim);
});

test('primeira frase: enquanto o texto chega, o corte não anda para trás nem muda depois de fechado', () => {
  for (const l of v3) {
    const fim = corte(l.answer);
    for (let i = fim + 3; i < l.answer.length; i += 17) assert.equal(corte(l.answer.slice(0, i)), fim, l.id);
  }
});

test('primeira frase: nas 67 respostas gravadas, acaba em ponto ou citação e é curta', () => {
  assert.equal(v3.length, 67);
  for (const l of v3) {
    assert.match(primeira(l.answer), /[.!?](\s*\[[^\]]+\])*$/, l.id);
    assert.ok(corte(l.answer) >= 60 && corte(l.answer) < 400, `${l.id}: ${corte(l.answer)}`);
  }
});

test('resposta parcial: 21 das 67, com as 4 que deviam ser recusa e as 4 com artigo errado', () => {
  const p = v3.filter((l) => parcial(l.answer));
  assert.equal(p.length, 21);
  assert.deepEqual(p.filter((l) => l.kind !== 'answerable').map((l) => l.id), ['K054', 'K078', 'K087', 'K109']);
  assert.equal(v3.filter((l) => l.kind !== 'answerable').length, 4, 'nenhuma das que deviam ser recusa fica com o selo');
  assert.deepEqual(p.filter((l) => l.right === false).map((l) => l.id), ['K017', 'K045', 'K091', 'K107']);
  assert.equal(p.filter((l) => l.right === true).length, 13, 'certas, com ressalva: o aviso não pode soar como erro');
});

test('resposta parcial: citar o que a lei nega não conta', () => {
  assert.equal(parcial('Pelas fontes, não parece estar certo: a Constituição garante 2 dias [cf-art-7-xv].'), false);
  assert.equal(parcial('As fontes tratam disso [clt-art-58].'), false);
  assert.equal(parcial(''), false);
});

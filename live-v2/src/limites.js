// Regras dos contadores, iguais às da v1 (live/src/index.js, classe Limites), separadas do Durable Object para dar teste sem Cloudflare.
// Guardam o gasto do dia e as perguntas de cada visitante (por HMAC do IP, nunca o IP).
// Antes de chamar o modelo, reserva o pior caso; depois, troca a reserva pelo gasto medido.
export class RegrasLimites {
  constructor(storage) {
    this.storage = storage;
  }
  // Contagem por visitante só do dia: os dias anteriores são apagados na 1ª pergunta de cada dia (LGPD: guardar o mínimo pelo menor tempo).
  async limpar(d) {
    if ((await this.storage.get('limpo')) === d) return;
    const velhos = [...(await this.storage.list({ prefix: 'v:' })).keys()].filter((k) => !k.startsWith(`v:${d}:`));
    const reservas = [...(await this.storage.list({ prefix: 'reserva:' })).keys()].filter((k) => k !== `reserva:${d}`);
    for (let i = 0; i < velhos.length + reservas.length; i += 128) await this.storage.delete([...velhos, ...reservas].slice(i, i + 128));
    await this.storage.put('limpo', d);
  }
  async reservar(d, visitante, tetoUsd, maxPorVisitante, reservaUsd) {
    await this.limpar(d);
    const gasto = (await this.storage.get(`gasto:${d}`)) || 0;
    const reservado = (await this.storage.get(`reserva:${d}`)) || 0;
    if (gasto + reservado + reservaUsd > tetoUsd) return { ok: false, motivo: 'teto' };
    const k = `v:${d}:${visitante}`;
    const n = (await this.storage.get(k)) || 0;
    if (n >= maxPorVisitante) return { ok: false, motivo: 'visitante' };
    await this.storage.put({ [k]: n + 1, [`reserva:${d}`]: +(reservado + reservaUsd).toFixed(6) });
    return { ok: true, restantes: maxPorVisitante - n - 1 };
  }
  async registrar(d, usd, reservaUsd) {
    const gasto = (await this.storage.get(`gasto:${d}`)) || 0;
    const reservado = (await this.storage.get(`reserva:${d}`)) || 0;
    await this.storage.put({ [`gasto:${d}`]: +(gasto + usd).toFixed(6), [`reserva:${d}`]: Math.max(0, +(reservado - reservaUsd).toFixed(6)) });
  }
  async estado(d) {
    return { gasto: (await this.storage.get(`gasto:${d}`)) || 0 };
  }
}

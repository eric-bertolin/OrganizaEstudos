// Pastas temporárias e atalhos usados pelos testes. Nunca toca nos dados reais.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Armazenamento } from '../../src/nucleo/armazenamento.js';
import { conteudoVazio } from '../../src/nucleo/modelo.js';
import { Repositorio } from '../../src/nucleo/repositorio.js';

export function pastaTemporaria(t) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'organiza-teste-'));
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }));
  return pasta;
}

export function criarRelogio(inicio = '2026-03-02T08:00:00') {
  let atual = new Date(inicio).getTime();
  const agora = () => new Date(atual++);
  agora.avancar = (minutos) => { atual += minutos * 60_000; };
  return agora;
}

export function armazenamentoEm(base, agora) {
  return new Armazenamento({
    pasta: path.join(base, 'dados'), pastaDeBackups: path.join(base, 'backups'), agora,
  });
}

/** "computador" faz parte do selo: com outro valor, a pasta parece ter sido copiada. */
export function repositorioEm(base, { agora, aparelho = 'Teste', computador = 'pc' } = {}) {
  return new Repositorio({
    armazenamento: armazenamentoEm(base, agora),
    aparelho,
    selar: (texto) => `${computador}|${texto}`,
    conferirSelo: (texto, selo) => selo === `${computador}|${texto}`,
  });
}

export const CONTA = { id: 'conta-a', email: 'a@exemplo.com' };

export function criarAparelho(t, nome, { conteudo, conta = CONTA } = {}) {
  const base = pastaTemporaria(t);
  const repositorio = repositorioEm(base, { aparelho: nome });
  repositorio.criar(conteudo, conta);
  repositorio.base = base;
  return repositorio;
}

export const pasta = (id, paiId = null, extra = {}) => ({
  id, tipo: 'pasta', paiId, nome: `Pasta ${id}`, cor: '#2f7fd1', temGravacoes: true, ...extra,
});

export const fileira = (id, aula, extra = {}) => ({
  id, data: '2026-03-09', aula, presenca: true, conteudo: `Aula ${aula}`, gravacao: false, linkGravacao: '', ...extra,
});

export const arquivo = (id, paiId, fileiras = []) => ({
  id, tipo: 'arquivo', paiId, nome: `Arquivo ${id}`, fileiras,
});

export const banco = (...itens) => ({ ...conteudoVazio(), itens });

/** Altera os dados de um repositório como a tela faria. */
export function editar(repositorio, mudanca) {
  const { dados, versao } = repositorio.ler();
  const copia = structuredClone(dados);
  mudanca(copia, (id) => copia.itens.find((item) => item.id === id));
  repositorio.salvar(copia, versao);
}

export const item = (repositorio, id) => repositorio.conteudo.itens.find((atual) => atual.id === id);
export const fileiraDe = (repositorio, arquivoId, id) => item(repositorio, arquivoId)?.fileiras
  .find((atual) => atual.id === id);

/** Entrega a cada aparelho todos os lotes dos outros, sem nuvem. */
export function trocarLotes(...aparelhos) {
  const todos = structuredClone(aparelhos.flatMap((aparelho) => aparelho.sincronizacao.lotes));
  return aparelhos.map((aparelho) => {
    const proprios = Object.keys(aparelho.sincronizacao.enviados);
    return aparelho.integrar(todos.filter(({ dispositivo }) => !proprios.includes(dispositivo)));
  });
}


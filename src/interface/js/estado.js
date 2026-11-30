// Dados em memória e regras do aplicativo. Nenhum código de tela fica aqui.
//
// Os itens ficam em uma lista única; "paiId" diz em qual pasta cada um está:
//   pasta:   { id, tipo: 'pasta', paiId, nome, cor, temGravacoes }
//   arquivo: { id, tipo: 'arquivo', paiId, nome, fileiras: [...] }
//   fileira: { id, data, aula, presenca, conteudo, gravacao, linkGravacao }
//
// temGravacoes: true (sim), false (não) ou null (criada dentro de uma pasta "não").

import { ErroDeConflito, gravarDados, lerDados } from './api.js';

let dados = null;
let versao = null;
let pendentes = 0;
let fila = Promise.resolve();
const ouvintes = [];

export const novoId = () => crypto.randomUUID();
export const obterDados = () => dados;
export const estaSalvando = () => pendentes > 0;
export const aoMudar = (funcao) => ouvintes.push(funcao);

const avisarMudanca = () => ouvintes.forEach((funcao) => funcao());

// As operações acontecem uma de cada vez, na ordem em que foram pedidas.
function enfileirar(tarefa) {
  const resultado = fila.then(tarefa);
  fila = resultado.catch(() => {});
  return resultado;
}

/** Lê o arquivo de dados e só atualiza a tela se algo mudou. */
export function recarregar() {
  return enfileirar(async () => {
    const lido = await lerDados();
    if (lido.versao === versao) return;
    ({ dados, versao } = lido);
    avisarMudanca();
  });
}

/**
 * Única forma de alterar os dados. A mudança é feita em uma cópia, que só
 * substitui a original depois de gravada no disco: a tela nunca mostra algo
 * que não foi salvo. Se outra janela gravou antes, a mudança é refeita por
 * cima dos dados mais novos.
 */
export async function alterar(mudanca) {
  pendentes++;
  try {
    await enfileirar(async () => {
      const anterior = dados;
      try {
        for (let tentativa = 1; ; tentativa++) {
          const copia = structuredClone(dados);
          mudanca(copia);
          try {
            versao = await gravarDados(copia, versao);
            dados = copia;
            return;
          } catch (erro) {
            if (!(erro instanceof ErroDeConflito) || tentativa === 5) throw erro;
            ({ dados, versao } = await lerDados());
          }
        }
      } finally {
        // Mesmo com erro, os dados podem ter sido relidos por causa de um conflito.
        if (dados !== anterior) avisarMudanca();
      }
    });
  } finally {
    pendentes--;
  }
}

export function buscarItem(id, base = dados) {
  return base.itens.find((item) => item.id === id);
}

/** Como buscarItem, mas falha com uma mensagem clara se o item foi excluído. */
export function exigirItem(id, base) {
  const item = buscarItem(id, base);
  if (!item) throw new Error('Este item não existe mais. Ele pode ter sido excluído em outra janela.');
  return item;
}

/** Conteúdo de uma pasta (ou da raiz, com null): primeiro pastas, depois arquivos. */
export function filhosDe(paiId) {
  const filhos = dados.itens.filter((item) => item.paiId === paiId);
  return [
    ...filhos.filter((item) => item.tipo === 'pasta'),
    ...filhos.filter((item) => item.tipo === 'arquivo'),
  ];
}

/** Pastas que contêm o item, da raiz até a mais próxima. */
export function caminhoDe(item) {
  const caminho = [];
  for (let pasta = buscarItem(item.paiId); pasta; pasta = buscarItem(pasta.paiId)) caminho.unshift(pasta);
  return caminho;
}

/** IDs do item e de tudo o que existe dentro dele. */
export function idsComDescendentes(id, base = dados) {
  const ids = new Set([id]);
  // Percorrer um Set com for...of também visita o que é adicionado no caminho.
  for (const atual of ids) {
    for (const item of base.itens) if (item.paiId === atual) ids.add(item.id);
  }
  return ids;
}

/** Pasta mais próxima, a partir da informada e subindo, marcada como sem gravações. */
export function pastaSemGravacoes(pastaId) {
  for (let pasta = buscarItem(pastaId); pasta; pasta = buscarItem(pasta.paiId)) {
    if (pasta.temGravacoes === false) return pasta;
  }
  return null;
}

/** Um "não" vale para a pasta e para tudo o que estiver dentro dela. */
export const permiteGravacoes = (pastaId) => !pastaSemGravacoes(pastaId);

export function proximaAula(arquivo) {
  return arquivo.fileiras.reduce((maior, fileira) => Math.max(maior, fileira.aula), 0) + 1;
}

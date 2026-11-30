// Dados em memória e regras do aplicativo. Nenhum código de tela fica aqui.
//
// Os itens ficam em uma lista única; "paiId" diz em qual pasta cada um está:
//   pasta:   { id, tipo: 'pasta', paiId, nome, cor, temGravacoes }
//   arquivo: { id, tipo: 'arquivo', paiId, nome, fileiras: [...] }
//   fileira: { id, data, aula, presenca, conteudo, gravacao, linkGravacao }
//
// temGravacoes: true (sim), false (não) ou null (criada dentro de uma pasta "não").
//
// Os dados podem mudar a qualquer momento por causa da sincronização. Por
// isso, nada aqui presume que eles ainda sejam iguais aos que estão na tela.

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
 * que não foi salvo. Se os dados mudaram nesse meio-tempo, a mudança é
 * refeita por cima dos mais novos.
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
  if (!item) throw new Error('Este item não existe mais. Ele pode ter sido excluído em outro aparelho.');
  return item;
}

/** O item mudou em outro lugar enquanto era editado aqui. */
export class ErroDeEdicao extends Error {
  constructor(atual) {
    super('Este item mudou em outro aparelho enquanto você editava. Clique em Salvar de novo para usar '
      + 'o que você digitou, ou em Cancelar para ficar com a versão nova.');
    this.atual = JSON.stringify(atual);
  }
}

// Gravação e link dependem um do outro, então contam como um campo só.
const CAMPOS_JUNTOS = ['gravacao', 'linkGravacao'];

/**
 * Grava só os campos que o usuário mudou, para não desfazer o que veio de
 * outro aparelho. Se um mesmo campo mudou nos dois, lança ErroDeEdicao.
 * "aceito" é a versão (erro.atual) que o usuário já decidiu substituir.
 */
export function aplicarEdicao(atual, original, valores, aceito = null) {
  const campos = new Set(Object.keys(valores).filter((campo) => valores[campo] !== original[campo]));
  if (CAMPOS_JUNTOS.some((campo) => campos.has(campo))) CAMPOS_JUNTOS.forEach((campo) => campos.add(campo));

  const conflito = [...campos].some((campo) => (
    atual[campo] !== original[campo] && atual[campo] !== valores[campo]
  ));
  if (conflito && JSON.stringify(atual) !== aceito) throw new ErroDeEdicao(atual);
  for (const campo of campos) atual[campo] = valores[campo];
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

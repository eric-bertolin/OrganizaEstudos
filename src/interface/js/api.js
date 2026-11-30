// Comunicação com o programa (src/principal/preload.cjs e operacoes.js).

const ponte = window.organizaEstudos;

export class ErroDeConflito extends Error {}

/** Pede uma operação ao programa. Erros já vêm com a mensagem para o usuário. */
export async function chamar(operacao, ...argumentos) {
  const resposta = await ponte.chamar(operacao, ...argumentos);
  if (resposta.ok) return resposta.valor;

  const { codigo, mensagem } = resposta.erro;
  if (codigo === 'conflito') throw new ErroDeConflito(mensagem);
  throw Object.assign(new Error(mensagem), { codigo });
}

/** Avisa quando os dados ou a sincronização mudam fora desta tela. */
export const aoMudarNoPrograma = (funcao) => ponte.aoMudar(funcao);

export const lerDados = () => chamar('ler');

/** Grava tudo e devolve a nova versão. */
export const gravarDados = (dados, versao) => chamar('salvar', dados, versao);

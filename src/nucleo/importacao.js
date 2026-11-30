// Leitura e criação de arquivos que o usuário leva de um lugar para outro.

import fs from 'node:fs';
import { gravarComSeguranca, lerSeExistir } from './disco.js';
import { ErroDoApp, validarConteudo } from './modelo.js';

const TAMANHO_MAXIMO = 50 * 1024 * 1024;

/** Aceita um arquivo exportado, um backup ou o dados.json de qualquer versão. Nunca altera o original. */
export function lerBanco(caminho) {
  const informacoes = fs.statSync(caminho, { throwIfNoEntry: false });
  if (!informacoes?.isFile()) throw new ErroDoApp('arquivo-invalido', 'O arquivo não foi encontrado.');
  if (informacoes.size > TAMANHO_MAXIMO) throw new ErroDoApp('arquivo-invalido', 'O arquivo passa do limite de 50 MB.');
  let valor;
  try {
    valor = JSON.parse(lerSeExistir(caminho));
  } catch (erro) {
    if (!(erro instanceof SyntaxError)) throw erro;
    throw new ErroDoApp('arquivo-invalido', 'Este arquivo não é um JSON válido ou está incompleto.');
  }
  return validarConteudo(valor);
}

/** Exporta só o conteúdo: sem conta, histórico ou acesso ao Google. */
export function exportarBanco(conteudo, caminho, agora = new Date()) {
  const { versao, configuracoes, itens } = validarConteudo(conteudo);
  gravarComSeguranca(caminho, JSON.stringify({
    aplicativo: 'Organiza Estudos', exportadoEm: agora.toISOString(), versao, configuracoes, itens,
  }, null, 2));
}

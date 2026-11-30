// Identificação do aplicativo no Google: o arquivo JSON baixado do Google Cloud.

import { ErroDoApp } from '../nucleo/modelo.js';

const erro = (mensagem) => new ErroDoApp('arquivo-do-google', mensagem);

/**
 * Lê o conteúdo do arquivo e devolve { client_id, client_secret? }.
 * As mensagens de erro nunca mostram o conteúdo do arquivo.
 */
export function interpretarCliente(texto) {
  let arquivo;
  try {
    arquivo = JSON.parse(texto);
  } catch {
    throw erro('Este arquivo não é um JSON válido. Escolha o arquivo baixado do Google Cloud.');
  }
  if (arquivo?.web) {
    throw erro('Este arquivo é de um aplicativo da Web. No Google Cloud, crie um do tipo "Desktop app" (app para computador).');
  }

  const { client_id: id, client_secret: segredo } = arquivo?.installed ?? {};
  if (typeof id !== 'string' || !/^[\w-]+\.apps\.googleusercontent\.com$/.test(id) || id.startsWith('COLE_AQUI')) {
    throw erro('Este não é o arquivo de um aplicativo para computador baixado do Google Cloud.');
  }
  if (segredo !== undefined && (typeof segredo !== 'string' || segredo === '')) {
    throw erro('O arquivo do Google está incompleto. Baixe um novo.');
  }
  return segredo ? { client_id: id, client_secret: segredo } : { client_id: id };
}

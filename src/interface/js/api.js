// Comunicação com o servidor local (src/servidor/Servidor.cs).

const ID_DA_JANELA = crypto.randomUUID();

export class ErroDeConflito extends Error {}

async function pedir(metodo, caminho, { corpo, cabecalhos, ...opcoes } = {}) {
  let resposta;
  try {
    resposta = await fetch(`/api/${caminho}`, {
      method: metodo,
      body: corpo,
      headers: { 'X-Organiza-Estudos': '1', ...cabecalhos },
      ...opcoes,
    });
  } catch {
    throw new Error('O aplicativo foi encerrado. Feche esta janela e abra o OrganizaEstudos.exe novamente.');
  }
  if (resposta.status === 409) throw new ErroDeConflito(await resposta.text());
  if (!resposta.ok) throw new Error(await resposta.text());
  return resposta;
}

export async function lerDados() {
  const resposta = await pedir('GET', 'dados');
  return { dados: await resposta.json(), versao: resposta.headers.get('X-Versao') };
}

/** Grava tudo e devolve a nova versão. */
export async function gravarDados(dados, versao) {
  const resposta = await pedir('PUT', 'dados', {
    corpo: JSON.stringify(dados, null, 2),
    cabecalhos: { 'Content-Type': 'application/json', 'X-Versao': versao },
  });
  return resposta.headers.get('X-Versao');
}

function avisarJanela(acao) {
  // keepalive: o aviso é enviado mesmo com a janela já fechando.
  return pedir('POST', `janela/${acao}`, {
    cabecalhos: { 'X-Janela': ID_DA_JANELA },
    keepalive: true,
  }).catch(() => {});
}

/** Faz o programa se encerrar sozinho depois que a última janela for fechada. */
export function acompanharJanela() {
  avisarJanela('abrir');
  addEventListener('pagehide', () => avisarJanela('fechar'));
  addEventListener('pageshow', (evento) => { if (evento.persisted) avisarJanela('abrir'); });
}

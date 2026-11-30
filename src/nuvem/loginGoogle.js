// Login com Google pelo navegador padrão (OAuth 2.0 com PKCE).
// O aplicativo nunca vê a senha: recebe só uma autorização limitada.

import http from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ErroDoApp } from '../nucleo/modelo.js';

/** Acesso só aos arquivos criados pelo próprio aplicativo, nunca ao Drive inteiro. */
export const PERMISSAO = 'https://www.googleapis.com/auth/drive.file';

export const ENDERECOS = {
  login: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  drive: 'https://www.googleapis.com/drive/v3',
  envio: 'https://www.googleapis.com/upload/drive/v3',
};

const TEMPO_MAXIMO = 5 * 60 * 1000;

const pagina = (texto) => `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Organiza Estudos</title>
<body style="font-family:system-ui;text-align:center;padding:15vh 20px"><h1>Organiza Estudos</h1><p>${texto}</p></body></html>`;

function mesmoTexto(a, b) {
  const [um, outro] = [a, b].map((texto) => createHash('sha256').update(texto).digest());
  return timingSafeEqual(um, outro);
}

/** Pede ou renova uma autorização. */
export async function pedirToken(parametros, { cliente, buscar, enderecos, sinal }) {
  let resposta;
  let corpo;
  try {
    resposta = await buscar(enderecos.token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: cliente.client_id,
        ...(cliente.client_secret && { client_secret: cliente.client_secret }),
        ...parametros,
      }).toString(),
      signal: sinal ? AbortSignal.any([sinal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000),
    });
    corpo = await resposta.json();
  } catch {
    if (sinal?.aborted) throw new ErroDoApp('cancelado', 'Operação cancelada.');
    throw new ErroDoApp('sem-internet', 'Não foi possível acessar o Google. Verifique a internet.');
  }
  if (resposta.ok && typeof corpo.access_token === 'string') return corpo;
  if (corpo.error === 'invalid_grant') {
    throw new ErroDoApp('login-necessario', 'O acesso ao Google expirou ou foi cancelado. Conecte a conta de novo.');
  }
  if (resposta.status === 429 || resposta.status >= 500) {
    throw new ErroDoApp('servico-indisponivel', 'O Google está indisponível no momento. Vamos tentar de novo mais tarde.');
  }
  throw new ErroDoApp('login-recusado', 'O Google recusou a identificação do aplicativo. Confira se ela ainda existe no Google Cloud ou escolha um arquivo novo.');
}

/** Espera o navegador voltar para um endereço que só existe neste computador. */
function esperarRetorno(estado, sinal) {
  const servidor = http.createServer();
  const resultado = new Promise((resolver, rejeitar) => {
    const cancelar = () => rejeitar(new ErroDoApp('cancelado', 'O login foi cancelado.'));
    const limite = setTimeout(() => rejeitar(new ErroDoApp('login-expirado', 'O login demorou demais. Tente de novo.')), TEMPO_MAXIMO);
    sinal?.addEventListener('abort', cancelar, { once: true });
    if (sinal?.aborted) cancelar();
    servidor.on('error', rejeitar);
    servidor.on('close', () => {
      clearTimeout(limite);
      sinal?.removeEventListener('abort', cancelar);
    });

    servidor.on('request', (pedido, resposta) => {
      const responder = (status, texto) => {
        resposta.writeHead(status, {
          'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close',
        });
        resposta.end(pagina(texto));
      };
      const url = new URL(pedido.url, 'http://127.0.0.1');
      // Pedidos sem o código secreto deste login são ignorados e não o interrompem.
      if (pedido.method !== 'GET' || url.pathname !== '/' || !mesmoTexto(url.searchParams.get('state') ?? '', estado)) {
        responder(404, 'Página não encontrada.');
        return;
      }
      const codigo = url.searchParams.get('code');
      if (codigo) {
        responder(200, 'Pronto! Você já pode fechar esta aba e voltar ao aplicativo.');
        resolver(codigo);
      } else {
        responder(200, 'O acesso não foi autorizado. Você pode fechar esta aba.');
        rejeitar(new ErroDoApp('cancelado', 'O acesso ao Google não foi autorizado.'));
      }
    });
  });
  resultado.catch(() => {}); // quem chama trata o erro depois de abrir o navegador
  return { servidor, resultado };
}

/** Faz o login e devolve { refresh_token }. */
export async function entrarComGoogle({ cliente, abrirNavegador, buscar = fetch, enderecos = ENDERECOS, sinal }) {
  const verificador = randomBytes(48).toString('base64url');
  const estado = randomBytes(32).toString('base64url');
  const { servidor, resultado } = esperarRetorno(estado, sinal);

  try {
    await new Promise((resolver, rejeitar) => {
      servidor.once('error', rejeitar);
      servidor.listen(0, '127.0.0.1', resolver);
    });
    const retorno = `http://127.0.0.1:${servidor.address().port}/`;
    const url = new URL(enderecos.login);
    url.search = new URLSearchParams({
      client_id: cliente.client_id,
      redirect_uri: retorno,
      response_type: 'code',
      scope: PERMISSAO,
      state: estado,
      code_challenge: createHash('sha256').update(verificador).digest('base64url'),
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'select_account consent',
    }).toString();
    await abrirNavegador(url.href);

    const codigo = await resultado;
    const resposta = await pedirToken({
      grant_type: 'authorization_code', code: codigo, code_verifier: verificador, redirect_uri: retorno,
    }, { cliente, buscar, enderecos, sinal });

    // Na tela do Google, o usuário pode desmarcar a permissão e continuar.
    if (!String(resposta.scope ?? '').split(' ').includes(PERMISSAO)) {
      throw new ErroDoApp('sem-permissao',
        'Para sincronizar, é preciso marcar a permissão do Google Drive na tela do Google. Tente de novo.');
    }
    if (!resposta.refresh_token) throw new ErroDoApp('login-recusado', 'O Google não enviou uma autorização completa. Tente de novo.');
    return { refresh_token: resposta.refresh_token };
  } finally {
    servidor.close();
    servidor.closeIdleConnections();
  }
}

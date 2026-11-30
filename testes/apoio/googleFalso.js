// Imitação do Google (login e Drive) que roda só neste computador.
// Permite causar falhas de propósito, sem usar nenhuma conta real.

import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { PERMISSAO } from '../../src/nuvem/loginGoogle.js';

export const CLIENTE = { client_id: 'teste.apps.googleusercontent.com', client_secret: 'segredo-de-teste' };

async function lerCorpo(pedido) {
  let texto = '';
  for await (const parte of pedido.setEncoding('utf8')) texto += parte;
  return texto;
}

export async function iniciarGoogleFalso({ itensPorPagina = 3 } = {}) {
  const google = {
    cliente: CLIENTE, // sem client_secret, aceita só pedidos que também não o enviam
    contas: { a: { permissionId: 'id-a', emailAddress: 'a@exemplo.com' }, b: { permissionId: 'id-b', emailAddress: 'b@exemplo.com' } },
    contaDoLogin: 'a',
    permissaoConcedida: PERMISSAO,
    arquivos: [], // { id, conta, name, texto, trashed, appProperties }
    pedidos: [],
    codigos: new Map(),
    autorizacoes: new Map(), // refresh_token → conta
    acessos: new Map(), // access_token → conta
    /**
     * Chamada antes e depois de cada pedido, com { momento, metodo, caminho, corpo, n }.
     * Pode devolver 'derrubar' ou { status, motivo } para causar uma falha.
     */
    falha: null,
    visiveis: (conta = 'a') => google.arquivos.filter((arquivo) => (
      arquivo.conta === conta && !arquivo.trashed && arquivo.appProperties.organizaEstudos === 'alteracoes'
    )),
  };
  const envios = new Map();

  const servidor = http.createServer(async (pedido, resposta) => {
    const corpo = await lerCorpo(pedido);
    const url = new URL(pedido.url, google.endereco);
    const metodo = pedido.method;
    const caminho = url.pathname;
    google.pedidos.push({ metodo, caminho });

    const falhar = (momento) => {
      const tipo = google.falha?.({ momento, metodo, caminho, corpo, n: google.pedidos.length });
      if (!tipo) return false;
      if (tipo === 'derrubar') pedido.socket.destroy();
      else json(tipo.status, { error: { errors: [{ reason: tipo.motivo ?? '' }] } });
      return true;
    };
    const json = (status, valor, cabecalhos = {}) => {
      resposta.writeHead(status, { 'Content-Type': 'application/json', ...cabecalhos });
      resposta.end(JSON.stringify(valor));
    };
    if (falhar('antes')) return;

    // A operação já aconteceu, mas a resposta ainda pode se perder.
    const concluir = (status, valor, cabecalhos) => { if (!falhar('depois')) json(status, valor, cabecalhos); };

    if (caminho === '/login') {
      const parametros = Object.fromEntries(url.searchParams);
      const codigo = randomUUID();
      google.codigos.set(codigo, { ...parametros, conta: google.contaDoLogin });
      const retorno = new URL(parametros.redirect_uri);
      retorno.search = new URLSearchParams({ code: codigo, state: parametros.state }).toString();
      resposta.writeHead(302, { Location: retorno.href });
      resposta.end();
      return;
    }

    if (caminho === '/token') {
      const dados = Object.fromEntries(new URLSearchParams(corpo));
      if (dados.client_id !== google.cliente.client_id || dados.client_secret !== google.cliente.client_secret) {
        concluir(401, { error: 'invalid_client' });
        return;
      }
      let conta;
      const extra = {};
      if (dados.grant_type === 'authorization_code') {
        const codigo = google.codigos.get(dados.code);
        google.codigos.delete(dados.code);
        const desafio = createHash('sha256').update(dados.code_verifier).digest('base64url');
        if (codigo?.code_challenge === desafio && codigo.redirect_uri === dados.redirect_uri) {
          conta = codigo.conta;
          extra.refresh_token = randomUUID();
          google.autorizacoes.set(extra.refresh_token, conta);
        }
      } else {
        conta = google.autorizacoes.get(dados.refresh_token);
      }
      if (!conta) {
        concluir(400, { error: 'invalid_grant' });
        return;
      }
      const acesso = randomUUID();
      google.acessos.set(acesso, conta);
      concluir(200, { access_token: acesso, expires_in: 3600, scope: google.permissaoConcedida, ...extra });
      return;
    }

    if (caminho.startsWith('/envio/sessao/')) {
      const envio = envios.get(caminho);
      const arquivo = { ...envio, id: randomUUID(), texto: corpo, trashed: false };
      google.arquivos.push(arquivo);
      envios.delete(caminho);
      concluir(200, { id: arquivo.id });
      return;
    }

    const conta = google.acessos.get((pedido.headers.authorization ?? '').replace('Bearer ', ''));
    if (!conta) {
      concluir(401, { error: { errors: [{ reason: 'authError' }] } });
      return;
    }
    const daConta = google.arquivos.filter((arquivo) => arquivo.conta === conta);

    if (caminho === '/drive/about') {
      concluir(200, { user: google.contas[conta] });
    } else if (caminho === '/drive/files' && metodo === 'GET') {
      const valor = /value='(\w+)'/.exec(url.searchParams.get('q'))[1];
      const achados = daConta.filter((arquivo) => !arquivo.trashed && arquivo.appProperties.organizaEstudos === valor);
      const inicio = Number(url.searchParams.get('pageToken') ?? 0);
      const fim = inicio + itensPorPagina;
      concluir(200, {
        files: achados.slice(inicio, fim)
          .map(({ id, name, texto = '' }) => ({ id, name, size: String(Buffer.byteLength(texto)) })),
        ...(fim < achados.length && { nextPageToken: String(fim) }),
      });
    } else if (caminho === '/drive/files' && metodo === 'POST') {
      const pasta = { ...JSON.parse(corpo), id: randomUUID(), conta, trashed: false };
      google.arquivos.push(pasta);
      concluir(200, { id: pasta.id });
    } else if (caminho === '/envio/files') {
      const sessao = `/envio/sessao/${randomUUID()}`;
      envios.set(sessao, { ...JSON.parse(corpo), conta });
      concluir(200, {}, { Location: `${google.endereco}${sessao}` });
    } else {
      const arquivo = daConta.find(({ id }) => caminho === `/drive/files/${id}`);
      if (!arquivo || arquivo.trashed) {
        concluir(404, { error: { errors: [{ reason: 'notFound' }] } });
      } else if (metodo === 'PATCH') {
        Object.assign(arquivo, JSON.parse(corpo));
        concluir(200, { id: arquivo.id });
      } else if (!falhar('depois')) {
        resposta.end(arquivo.texto);
      }
    }
  });

  await new Promise((resolver) => { servidor.listen(0, '127.0.0.1', resolver); });
  google.endereco = `http://127.0.0.1:${servidor.address().port}`;
  google.enderecos = {
    login: `${google.endereco}/login`,
    token: `${google.endereco}/token`,
    drive: `${google.endereco}/drive`,
    envio: `${google.endereco}/envio`,
  };
  google.parar = () => new Promise((resolver) => {
    servidor.close(resolver);
    servidor.closeAllConnections();
  });
  return google;
}

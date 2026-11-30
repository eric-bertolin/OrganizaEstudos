// Acesso ao Google Drive. Para usar outro serviço, basta criar uma classe com
// os mesmos métodos: identificar, listar, baixar, enviar e descartar.

import { ErroDoApp } from '../nucleo/modelo.js';
import { ENDERECOS, pedirToken } from './loginGoogle.js';

const NOME_DA_PASTA = 'Organiza Estudos';
const TIPO_PASTA = 'application/vnd.google-apps.folder';
const TAMANHO_MAXIMO = 100 * 1024 * 1024;
const TENTATIVAS_DE_LEITURA = 3;

// Esta marca, invisível para o usuário, identifica os arquivos mesmo que a
// pasta seja renomeada ou que dois aparelhos criem uma pasta cada um.
const marca = (valor) => ({ organizaEstudos: valor });
const busca = (valor) => `appProperties has { key='organizaEstudos' and value='${valor}' } and trashed = false`;

export class GoogleDrive {
  #acesso = null;
  #renovacao = null;
  #pastaId = null;

  constructor({ credenciais, cliente, buscar = fetch, enderecos = ENDERECOS, sinal, esperar }) {
    this.credenciais = credenciais;
    this.cliente = cliente;
    this.buscar = buscar;
    this.enderecos = enderecos;
    this.sinal = sinal;
    this.esperar = esperar ?? ((ms) => new Promise((resolver) => { setTimeout(resolver, ms); }));
  }

  async #obterAcesso() {
    if (this.#acesso && Date.now() < this.#acesso.validoAte) return this.#acesso.token;
    this.#renovacao ??= pedirToken(
      { grant_type: 'refresh_token', refresh_token: this.credenciais.refresh_token }, this,
    ).then((resposta) => {
      const segundos = Number(resposta.expires_in) || 0;
      this.#acesso = { token: resposta.access_token, validoAte: Date.now() + (segundos - 60) * 1000 };
      return resposta.access_token;
    }).finally(() => { this.#renovacao = null; });
    return this.#renovacao;
  }

  async #tentar(url, opcoes, ler) {
    const prazo = AbortSignal.timeout(opcoes.prazo ?? 60_000);
    try {
      const resposta = await this.buscar(url, {
        method: opcoes.method ?? 'GET',
        body: opcoes.body,
        headers: opcoes.semAcesso ? opcoes.headers : {
          Authorization: `Bearer ${await this.#obterAcesso()}`, ...opcoes.headers,
        },
        signal: this.sinal ? AbortSignal.any([this.sinal, prazo]) : prazo,
      });
      // O corpo é lido aqui porque a conexão também pode cair no meio dele.
      return { resposta, corpo: resposta.ok ? await ler(resposta) : await resposta.text() };
    } catch (erro) {
      if (erro instanceof ErroDoApp) throw erro;
      if (this.sinal?.aborted) throw new ErroDoApp('cancelado', 'Operação cancelada.');
      throw new ErroDoApp('sem-internet', 'Não foi possível acessar o Google Drive. Verifique a internet.');
    }
  }

  async #pedir(url, opcoes = {}, ler = (resposta) => resposta.json()) {
    // Só leituras são repetidas. Um envio que falhou é conferido na próxima
    // sincronização, pois pode ter chegado mesmo sem resposta.
    const tentativas = (opcoes.method ?? 'GET') === 'GET' ? TENTATIVAS_DE_LEITURA : 1;
    let renovou = false;
    for (let tentativa = 1; ; tentativa++) {
      let erro;
      try {
        const { resposta, corpo } = await this.#tentar(url, opcoes, ler);
        if (resposta.ok) return { resposta, corpo };
        if (resposta.status === 401 && !renovou && !opcoes.semAcesso) {
          renovou = true;
          this.#acesso = null;
          tentativa--;
          continue;
        }
        erro = traduzirErro(resposta.status, corpo);
      } catch (falha) {
        erro = falha;
      }
      const passageiro = ['sem-internet', 'limite', 'servico-indisponivel'].includes(erro.codigo);
      if (!passageiro || tentativa >= tentativas) throw erro;
      await this.esperar(500 * 2 ** tentativa);
    }
  }

  async #procurar(valor, campos) {
    const encontrados = [];
    let pageToken;
    do {
      const url = new URL(`${this.enderecos.drive}/files`);
      url.search = new URLSearchParams({
        q: busca(valor),
        spaces: 'drive',
        orderBy: 'createdTime',
        pageSize: '1000',
        fields: `nextPageToken,files(${campos})`,
        ...(pageToken && { pageToken }),
      }).toString();
      const { corpo } = await this.#pedir(url.href);
      // Uma resposta incompleta não pode ser confundida com "nuvem vazia".
      if (!Array.isArray(corpo?.files)) {
        throw new ErroDoApp('servico-indisponivel', 'O Google Drive deu uma resposta inesperada.');
      }
      encontrados.push(...corpo.files);
      pageToken = corpo.nextPageToken;
    } while (pageToken);
    return encontrados;
  }

  /** Conta conectada. O id é fixo, mesmo que o e-mail mude. */
  async identificar() {
    const { corpo } = await this.#pedir(`${this.enderecos.drive}/about?fields=user(permissionId,emailAddress)`);
    if (typeof corpo?.user?.permissionId !== 'string') {
      throw new ErroDoApp('servico-indisponivel', 'O Google Drive não informou qual conta está conectada.');
    }
    return { id: corpo.user.permissionId, email: String(corpo.user.emailAddress ?? 'Conta Google') };
  }

  async listar() {
    const arquivos = await this.#procurar('alteracoes', 'id,name,size');
    return arquivos.map(({ id, name, size }) => ({ id, nome: name, tamanho: Number(size) || 0 }));
  }

  async baixar({ id, tamanho }) {
    if (tamanho > TAMANHO_MAXIMO) {
      throw new ErroDoApp('historico-invalido', 'Há um arquivo grande demais no histórico da nuvem. Nada foi alterado.');
    }
    const { corpo } = await this.#pedir(
      `${this.enderecos.drive}/files/${encodeURIComponent(id)}?alt=media`, {}, (resposta) => resposta.text(),
    );
    return corpo;
  }

  async #obterPasta() {
    if (this.#pastaId) return this.#pastaId;
    const [existente] = await this.#procurar('pasta', 'id');
    if (existente) {
      this.#pastaId = existente.id;
    } else {
      const { corpo } = await this.#pedir(`${this.enderecos.drive}/files?fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: NOME_DA_PASTA, mimeType: TIPO_PASTA, appProperties: marca('pasta') }),
      });
      this.#pastaId = corpo.id;
    }
    return this.#pastaId;
  }

  /** Cria um arquivo novo. O arquivo só passa a existir quando chega inteiro. */
  async enviar(nome, texto) {
    const pasta = await this.#obterPasta();
    try {
      const { resposta } = await this.#pedir(`${this.enderecos.envio}/files?uploadType=resumable&fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/json' },
        body: JSON.stringify({
          name: nome, parents: [pasta], mimeType: 'application/json', appProperties: marca('alteracoes'),
        }),
      }, (inicio) => inicio.text());

      const destino = resposta.headers.get('location');
      if (!destino || new URL(destino).origin !== new URL(this.enderecos.envio).origin) {
        throw new ErroDoApp('servico-indisponivel', 'O Google Drive deu uma resposta inesperada.');
      }
      const { corpo } = await this.#pedir(destino, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: texto,
        semAcesso: true, // o próprio endereço de envio já é a autorização
        prazo: 5 * 60_000,
      });
      return { id: corpo.id, tamanho: 0 };
    } catch (erro) {
      // A pasta pode ter sido apagada; na próxima vez, ela é procurada de novo.
      if (erro.codigo === 'arquivo-ausente') this.#pastaId = null;
      throw erro;
    }
  }

  /** Manda para a lixeira do Drive, de onde ainda pode ser recuperado. */
  async descartar({ id }) {
    await this.#pedir(`${this.enderecos.drive}/files/${encodeURIComponent(id)}?fields=id`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true }),
    });
  }
}

function traduzirErro(status, corpo) {
  let motivo = '';
  try {
    motivo = JSON.parse(corpo).error.errors[0].reason;
  } catch { /* nem todo erro tem essa informação */ }

  if (status === 401) {
    return new ErroDoApp('login-necessario', 'O acesso ao Google expirou ou foi cancelado. Conecte a conta de novo.');
  }
  if (motivo === 'storageQuotaExceeded') {
    return new ErroDoApp('sem-espaco',
      'O Google Drive está cheio. Suas alterações estão salvas neste computador e serão enviadas quando houver espaço.');
  }
  if (status === 429 || /rateLimitExceeded/i.test(motivo)) {
    return new ErroDoApp('limite', 'O limite de uso do Google Drive foi atingido. Vamos tentar de novo mais tarde.');
  }
  if (motivo === 'accessNotConfigured') {
    return new ErroDoApp('api-desativada',
      'Falta ativar a Google Drive API no mesmo projeto do arquivo escolhido. Depois de ativar, espere alguns minutos e tente de novo.');
  }
  if (status === 404) return new ErroDoApp('arquivo-ausente', 'Um arquivo da nuvem não foi encontrado. Vamos conferir de novo.');
  if (status >= 500) {
    return new ErroDoApp('servico-indisponivel', 'O Google Drive está indisponível no momento. Vamos tentar de novo mais tarde.');
  }
  if (status === 403) {
    return new ErroDoApp('acesso-negado',
      'O Google Drive negou o acesso. Contas de escola ou empresa podem bloquear aplicativos. '
      + 'Confira também se a Google Drive API está ativa no projeto.');
  }
  return new ErroDoApp('erro-do-drive', `O Google Drive recusou a operação (código ${status}).`);
}

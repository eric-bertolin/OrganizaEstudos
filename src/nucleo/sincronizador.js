// Troca lotes de alterações com a nuvem. Funciona com qualquer serviço que
// tenha os métodos da classe GoogleDrive.
//
// Cada aparelho só cria arquivos novos, com nomes como
//   alteracoes_<dispositivo>_<primeiro lote>_<último lote>.json
// e nunca altera os dos outros. Assim, dois aparelhos que sincronizam ao mesmo
// tempo não sobrescrevem nada.

import { ehDispositivo, loteValido, materializar, resumoDe, selecionarProntos } from './historico.js';
import { ErroDoApp, resumir } from './modelo.js';

const FORMATO = 1;
const NOME = /^alteracoes_([0-9a-f-]{36})_(\d{1,9})_(\d{1,9})\.json$/;
const LOTES_POR_ARQUIVO = 200;
const ARQUIVOS_ANTES_DE_COMPACTAR = 20;
const MAXIMO_PARA_COMPACTAR = 20 * 1024 * 1024;

const nomeDe = (dispositivo, lotes) => `alteracoes_${dispositivo}_${lotes[0].n}_${lotes.at(-1).n}.json`;

export function empacotar(dispositivo, lotes) {
  return JSON.stringify({ formato: FORMATO, dispositivo, lotes, soma: resumoDe(lotes) });
}

/** Abre um arquivo da nuvem, que pode estar incompleto ou ter sido editado. */
function desempacotar(texto, { dispositivo, primeiro, ultimo }) {
  let pacote;
  try {
    pacote = JSON.parse(texto);
  } catch { /* tratado abaixo */ }
  if (Number.isInteger(pacote?.formato) && pacote.formato > FORMATO) {
    throw new ErroDoApp('versao-nova',
      'Outro aparelho usa uma versão mais nova do Organiza Estudos. Atualize este aplicativo para sincronizar.');
  }
  const valido = pacote?.formato === FORMATO && pacote.dispositivo === dispositivo
    && Array.isArray(pacote.lotes) && pacote.lotes.length === ultimo - primeiro + 1
    && pacote.soma === resumoDe(pacote.lotes)
    && pacote.lotes.every((lote, i) => loteValido(lote) && lote.dispositivo === dispositivo && lote.n === primeiro + i);
  if (!valido) {
    throw new ErroDoApp('historico-invalido',
      'Um arquivo do histórico na nuvem está danificado ou foi editado. Nada foi alterado neste computador.');
  }
  return pacote.lotes;
}

async function listarArquivos(nuvem) {
  const arquivos = [];
  for (const arquivo of await nuvem.listar()) {
    const partes = NOME.exec(arquivo.nome);
    if (!partes || !ehDispositivo(partes[1])) continue; // por exemplo, uma cópia feita pelo usuário
    const [primeiro, ultimo] = [Number(partes[2]), Number(partes[3])];
    if (primeiro >= 1 && ultimo >= primeiro) arquivos.push({ ...arquivo, dispositivo: partes[1], primeiro, ultimo });
  }
  return arquivos;
}

/** Trechos de 1 até "fim" que nenhum arquivo da nuvem contém. */
function trechosFaltando(arquivos, dispositivo, fim) {
  const faltando = [];
  let proximo = 1;
  const doDispositivo = arquivos.filter((arquivo) => arquivo.dispositivo === dispositivo)
    .sort((a, b) => a.primeiro - b.primeiro);
  for (const { primeiro, ultimo } of doDispositivo) {
    if (primeiro > proximo && proximo <= fim) faltando.push([proximo, Math.min(primeiro - 1, fim)]);
    proximo = Math.max(proximo, ultimo + 1);
  }
  if (proximo <= fim) faltando.push([proximo, fim]);
  return faltando;
}

/** Resumo do que existe em uma conta, para mostrar antes da primeira conexão. */
export async function resumirNuvem(nuvem) {
  const lotes = [];
  for (const arquivo of await listarArquivos(nuvem)) lotes.push(...desempacotar(await nuvem.baixar(arquivo), arquivo));
  const { prontos, aguardando } = selecionarProntos([], lotes);
  return { ...resumir(materializar(prontos).conteudo), incompleto: aguardando.length > 0 };
}

export class Sincronizador {
  #emAndamento = null;
  #parado = false;

  constructor({ repositorio, nuvem, aoMudar = () => {}, esperar }) {
    this.repositorio = repositorio;
    this.nuvem = nuvem;
    this.aoMudar = aoMudar;
    this.esperar = esperar ?? ((ms) => new Promise((resolver) => { setTimeout(resolver, ms); }));
    this.estado = { situacao: 'parado', erro: null, exclusoes: null, ultima: null, aguardando: 0 };
  }

  parar() {
    this.#parado = true;
  }

  #conferirSeParou() {
    if (this.#parado) throw new ErroDoApp('cancelado', 'A sincronização foi interrompida.');
  }

  #mudarEstado(mudanca) {
    if (this.#parado) return;
    this.estado = { ...this.estado, ...mudanca };
    this.aoMudar();
  }

  /**
   * Sincroniza e devolve o estado final. Erros não são lançados: ficam no
   * estado, e os dados locais continuam salvos e utilizáveis.
   * opcoes: { decisao } responde às exclusões; { reenviar: true } devolve à
   * nuvem os arquivos que sumiram de lá.
   */
  async sincronizar(opcoes = {}) {
    // Um pedido com decisão não pode ser trocado por uma sincronização comum já em andamento.
    while (this.#emAndamento) {
      const atual = this.#emAndamento;
      if (!opcoes.decisao && !opcoes.reenviar) return atual;
      await atual;
    }
    this.#emAndamento = this.#executar(opcoes).finally(() => { this.#emAndamento = null; });
    return this.#emAndamento;
  }

  async #executar(opcoes) {
    if (this.#parado) return this.estado;
    this.#mudarEstado({ situacao: 'sincronizando', erro: null });
    try {
      let resultado;
      try {
        resultado = await this.#rodada(opcoes);
      } catch (erro) {
        // Outro aparelho pode ter reunido os arquivos dele entre a lista e o download.
        if (erro.codigo !== 'arquivo-ausente') throw erro;
        resultado = await this.#rodada(opcoes);
      }
      this.#mudarEstado({
        situacao: resultado.exclusoes ? 'confirmar' : 'ok',
        exclusoes: resultado.exclusoes ?? null,
        aguardando: resultado.aguardando,
        ultima: resultado.exclusoes ? this.estado.ultima : new Date().toISOString(),
      });
    } catch (erro) {
      const { codigo = 'erro-interno' } = erro;
      const mensagem = erro instanceof ErroDoApp ? erro.message : `Erro inesperado: ${erro.message}`;
      this.#mudarEstado({ situacao: 'erro', erro: { codigo, mensagem } });
    }
    return this.estado;
  }

  async #rodada({ decisao, reenviar }) {
    const conta = await this.nuvem.identificar();
    this.#conferirSeParou();
    if (conta.id !== this.repositorio.sincronizacao.conta.id) {
      throw new ErroDoApp('conta-trocada',
        `O acesso é da conta ${conta.email}, mas estes dados são de outra conta. Nada foi enviado nem recebido.`);
    }

    const arquivos = await this.#listarConferindo(reenviar);
    const resultado = await this.#receber(arquivos, decisao);
    await this.#enviar();
    await this.#compactar(arquivos);
    return resultado;
  }

  /**
   * Um arquivo que sumiu da nuvem nunca significa "apagar os dados". A
   * sincronização para e o usuário pode reenviar o que falta.
   */
  async #listarConferindo(reenviar) {
    for (let tentativa = 1; ; tentativa++) {
      const arquivos = await listarArquivos(this.nuvem);
      this.#conferirSeParou();
      const faltando = Object.entries(this.repositorio.coberturaEsperada())
        .flatMap(([dispositivo, fim]) => trechosFaltando(arquivos, dispositivo, fim)
          .map(([primeiro, ultimo]) => ({ dispositivo, primeiro, ultimo })));
      if (!faltando.length) return arquivos;

      // A lista do Drive pode demorar um pouco para mostrar arquivos recém-criados.
      if (tentativa < 3) {
        await this.esperar(2000 * tentativa);
        this.#conferirSeParou();
        continue;
      }
      if (!reenviar) {
        throw new ErroDoApp('nuvem-incompleta',
          'Parte do histórico não está mais no Google Drive. Os dados deste computador foram mantidos e a '
          + 'sincronização parou. Confira a lixeira do Drive ou reenvie o que falta a partir deste computador.');
      }
      for (const trecho of faltando) {
        const lotes = this.repositorio.sincronizacao.lotes
          .filter(({ dispositivo, n }) => dispositivo === trecho.dispositivo && n >= trecho.primeiro && n <= trecho.ultimo)
          .sort((a, b) => a.n - b.n);
        await this.#enviarLotes(trecho.dispositivo, lotes);
      }
      return arquivos;
    }
  }

  async #receber(arquivos, decisao) {
    const esperada = this.repositorio.coberturaEsperada();
    const recebidos = [];
    for (const arquivo of arquivos) {
      if (arquivo.ultimo <= (esperada[arquivo.dispositivo] ?? 0)) continue;
      recebidos.push(...desempacotar(await this.nuvem.baixar(arquivo), arquivo));
      this.#conferirSeParou();
    }
    // Daqui em diante não há espera: nenhuma edição local entra no meio da junção.
    return this.repositorio.integrar(recebidos, decisao);
  }

  async #enviarLotes(dispositivo, lotes) {
    for (let inicio = 0; inicio < lotes.length; inicio += LOTES_POR_ARQUIVO) {
      const parte = lotes.slice(inicio, inicio + LOTES_POR_ARQUIVO);
      await this.nuvem.enviar(nomeDe(dispositivo, parte), empacotar(dispositivo, parte));
      this.#conferirSeParou();
      // Cada arquivo é confirmado separadamente. Se a internet cair, continua de onde parou.
      this.repositorio.confirmarEnvio(dispositivo, parte.at(-1).n);
    }
  }

  async #enviar() {
    const pendentes = Map.groupBy(this.repositorio.pendentes(), ({ dispositivo }) => dispositivo);
    for (const [dispositivo, lotes] of pendentes) {
      await this.#enviarLotes(dispositivo, lotes.sort((a, b) => a.n - b.n));
    }
  }

  /**
   * Reúne muitos arquivos pequenos deste aparelho em poucos maiores. O
   * histórico é mantido inteiro, e os antigos só vão para a lixeira depois que
   * o conteúdo dos novos foi baixado e conferido.
   */
  async #compactar(arquivos) {
    const { dispositivo, enviados, lotes } = this.repositorio.sincronizacao;
    const antigos = arquivos.filter((arquivo) => (
      arquivo.dispositivo === dispositivo && arquivo.ultimo <= enviados[dispositivo]
    ));
    if (antigos.length < ARQUIVOS_ANTES_DE_COMPACTAR) return;

    const fim = Math.max(...antigos.map(({ ultimo }) => ultimo));
    const proprios = lotes.filter((lote) => lote.dispositivo === dispositivo && lote.n <= fim).sort((a, b) => a.n - b.n);
    const pacote = empacotar(dispositivo, proprios);
    if (Buffer.byteLength(pacote) > MAXIMO_PARA_COMPACTAR) return;
    const novo = await this.nuvem.enviar(nomeDe(dispositivo, proprios), pacote);
    this.#conferirSeParou();
    if (await this.nuvem.baixar(novo) !== pacote) {
      throw new ErroDoApp('historico-invalido', 'O Google Drive não guardou um arquivo corretamente. Nada foi removido.');
    }
    for (const antigo of antigos) {
      this.#conferirSeParou();
      await this.nuvem.descartar(antigo);
    }
  }
}

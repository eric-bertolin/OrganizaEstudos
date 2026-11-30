// Reúne o banco local, os backups e o histórico de um espaço de dados
// (o espaço local ou o de uma conta). É o único lugar que altera os dados.
//
// Todas as operações são síncronas e terminam em uma única gravação no disco:
// ou tudo vale, ou nada muda.

import { randomUUID } from 'node:crypto';
import {
  aulasRepetidas, comparar, criarSincronizacao, entidadesRemovidas, idDoLote, lotesPendentes, materializar,
  novoDispositivo, registrar, registrarIndependente, resolverConflito, resumoDe, selecionarProntos,
  trocarDispositivo, vetorDe,
} from './historico.js';
import { conteudoVazio, ErroDoApp, juntarConteudos, resumir, validarConteudo } from './modelo.js';

const INTERVALO_DE_BACKUP = 15 * 60 * 1000;
const MAXIMO_DE_AVISOS = 20;

/** Muitas exclusões de uma vez, vindas de outro aparelho, exigem confirmação. */
function saoMuitasExclusoes(removidas, total) {
  return removidas >= 10 || (removidas >= 3 && removidas * 2 >= total);
}

export class Repositorio {
  #documento = null;
  // Única em cada banco aberto: a tela nunca salva em uma conta os dados de outra.
  #sessao = randomUUID();
  #versao = 0;
  #conflitos = [];
  avisoDeBackup = null;

  /**
   * selar(texto) e conferirSelo(texto, selo) ligam a identidade do dispositivo
   * a este computador, para perceber quando a pasta foi copiada de outro.
   */
  constructor({ armazenamento, aparelho, selar, conferirSelo }) {
    this.armazenamento = armazenamento;
    this.aparelho = aparelho;
    this.selar = selar;
    this.conferirSelo = conferirSelo;
  }

  abrir() {
    const resultado = this.armazenamento.abrir();
    if (resultado.documento) this.#carregar(resultado.documento);
    return { situacao: resultado.situacao, aviso: resultado.aviso };
  }

  /** Cria o espaço. Com uma conta, os dados passam a ter histórico. */
  criar(conteudo = conteudoVazio(), conta = null) {
    let documento = validarConteudo(conteudo);
    if (conta) {
      const dispositivo = novoDispositivo();
      const sincronizacao = criarSincronizacao({ conta, dispositivo, selo: this.selar(dispositivo) });
      registrar(sincronizacao, comparar(conteudoVazio(), documento), this.aparelho);
      const { temaEscuro } = documento.configuracoes;
      documento = { ...materializar(sincronizacao.lotes, temaEscuro).conteudo, sincronizacao };
    }
    this.armazenamento.iniciarCom(documento);
    this.#carregar(documento);
  }

  #carregar(documento) {
    this.#documento = documento;
    this.#versao++;
    if (!documento.sincronizacao) return;

    const novo = structuredClone(documento);
    const { sincronizacao } = novo;
    let mudou = false;

    if (!this.conferirSelo(sincronizacao.dispositivo, sincronizacao.selo)) {
      // A pasta veio de outro computador, que pode continuar usando a identidade antiga.
      for (const [dispositivo, enviados] of Object.entries(sincronizacao.enviados)) {
        trocarDispositivo(sincronizacao, dispositivo, enviados + 1);
      }
      sincronizacao.selo = this.selar(sincronizacao.dispositivo);
      mudou = true;
    }

    // Se o dados.json foi editado à mão com o aplicativo fechado, isso também é uma alteração.
    const { conteudo } = materializar(sincronizacao.lotes);
    const edicoes = comparar(conteudo, documento);
    if (edicoes.length) {
      registrar(sincronizacao, edicoes, this.aparelho);
      mudou = true;
    }

    if (mudou) this.#gravar(novo);
    else this.#conflitos = materializar(sincronizacao.lotes).conflitos;
  }

  /** Única gravação. Com histórico, o conteúdo é sempre recalculado a partir dele. */
  #gravar(documento) {
    let conflitos = [];
    if (documento.sincronizacao) {
      const resultado = materializar(documento.sincronizacao.lotes, documento.configuracoes.temaEscuro);
      conflitos = resultado.conflitos;
      documento = { ...resultado.conteudo, sincronizacao: documento.sincronizacao };
    }
    // Gravações que só mexem no histórico não substituem a versão anterior dos
    // dados nem fazem a tela pensar que algo mudou.
    const { sincronizacao, ...conteudo } = documento;
    const mudou = !iguaisEmJson(conteudo, this.conteudo);
    this.armazenamento.gravar(documento, { guardarAnterior: mudou });
    this.#documento = documento;
    this.#conflitos = conflitos;
    if (mudou) this.#versao++;
  }

  // ---------- Leitura ----------

  get conteudo() {
    const { sincronizacao, ...conteudo } = this.#documento;
    return conteudo;
  }

  get sincronizacao() {
    return this.#documento.sincronizacao ?? null;
  }

  get versao() {
    return `${this.#sessao}:${this.#versao}`;
  }

  ler() {
    return { dados: this.conteudo, versao: this.versao };
  }

  /** Conflitos com as informações necessárias para mostrá-los ao usuário. */
  listarConflitos() {
    const itens = new Map(this.#documento.itens.map((item) => [item.id, item]));
    return this.#conflitos.map((conflito) => {
      const [tipo, itemId, fileiraId] = conflito.entidade.split('/');
      const item = itens.get(itemId);
      const fileira = item?.fileiras?.find(({ id }) => id === fileiraId);
      return {
        ...conflito,
        local: tipo === 'ajustes' ? 'Ajustes' : fileira ? `${item.nome}, aula ${fileira.aula}` : item.nome,
      };
    });
  }

  // ---------- Alterações feitas neste computador ----------

  salvar(conteudo, versaoEsperada) {
    if (versaoEsperada !== this.versao) {
      throw new ErroDoApp('conflito', 'Os dados mudaram enquanto você editava.');
    }
    const novo = validarConteudo(conteudo);
    const excluiu = entidadesRemovidas(this.#documento, novo).length > 0;
    if (excluiu) {
      this.#backupObrigatorio('antes-de-excluir');
    } else {
      // Uma edição comum não é bloqueada se o backup falhar, mas o usuário é avisado.
      try {
        const ultimo = this.armazenamento.dataDoUltimoBackup();
        const antigo = !ultimo || Math.abs(this.armazenamento.agora() - ultimo) >= INTERVALO_DE_BACKUP;
        if (antigo) this.#backupObrigatorio('automatico');
      } catch (erro) {
        this.avisoDeBackup = erro.codigo
          ? erro.message
          : `Não foi possível criar a cópia de segurança: ${erro.message}`;
      }
    }
    this.#aplicar(novo);
    return this.versao;
  }

  #backupObrigatorio(motivo) {
    const nome = this.armazenamento.criarBackup(motivo);
    this.avisoDeBackup = null;
    return nome;
  }

  #aplicar(conteudo) {
    const { sincronizacao } = this.#documento;
    if (!sincronizacao) {
      this.#gravar(conteudo);
      return;
    }
    const nova = structuredClone(sincronizacao);
    registrar(nova, comparar(this.#documento, conteudo), this.aparelho);
    this.#gravar({ ...conteudo, sincronizacao: nova });
  }

  criarBackup() {
    return this.#backupObrigatorio('manual');
  }

  /** Volta ao conteúdo de um backup. Na sincronização, isso conta como uma edição normal. */
  restaurarBackup(nome) {
    const { configuracoes, itens } = this.armazenamento.lerBackup(nome);
    this.#backupObrigatorio('antes-de-restaurar');
    this.#aplicar(validarConteudo({ ...conteudoVazio(), configuracoes, itens }));
  }

  /** modo: 'manter' (junta, vale o daqui), 'usar' (junta, vale o importado) ou 'substituir'. */
  importar(importado, modo) {
    const resultado = {
      manter: () => juntarConteudos(this.conteudo, importado),
      usar: () => juntarConteudos(importado, this.conteudo),
      substituir: () => structuredClone(importado),
    }[modo]?.();
    if (!resultado) throw new ErroDoApp('escolha-invalida', 'Escolha como importar os dados.');

    // Os ajustes deste computador não são trocados pela importação.
    resultado.configuracoes = { ...this.#documento.configuracoes };
    this.#backupObrigatorio('antes-de-importar');
    this.#aplicar(validarConteudo(resultado));
  }

  resolver(conflitoId, escolha) {
    const conflito = this.#conflitos.find(({ id }) => id === conflitoId);
    if (!conflito) throw new ErroDoApp('escolha-invalida', 'Este conflito já foi resolvido.');

    if (conflito.tipo === 'exclusao' && escolha === 'excluir') {
      this.#backupObrigatorio('antes-de-excluir');
      this.#aplicar(this.#semEntidade(conflito.entidade));
      return;
    }
    const nova = structuredClone(this.sincronizacao);
    registrar(nova, resolverConflito(conflito, escolha, this.#documento), this.aparelho);
    this.#gravar({ ...this.conteudo, sincronizacao: nova });
  }

  #semEntidade(entidade) {
    const conteudo = structuredClone(this.conteudo);
    const [tipo, itemId, fileiraId] = entidade.split('/');
    if (tipo === 'fileira') {
      const arquivo = conteudo.itens.find(({ id }) => id === itemId);
      arquivo.fileiras = arquivo.fileiras.filter(({ id }) => id !== fileiraId);
      return conteudo;
    }
    const ids = new Set([itemId]);
    for (const id of ids) {
      for (const item of conteudo.itens) if (item.paiId === id) ids.add(item.id);
    }
    conteudo.itens = conteudo.itens.filter(({ id }) => !ids.has(id));
    return conteudo;
  }

  // ---------- Sincronização ----------

  /** Acrescenta os dados de outro espaço sem que um lado vença o outro em silêncio. */
  juntarIndependente(conteudo) {
    this.#backupObrigatorio('antes-de-juntar');
    const nova = structuredClone(this.sincronizacao);
    registrarIndependente(nova, conteudo, this.aparelho);
    this.#gravar({ ...this.conteudo, sincronizacao: nova });
  }

  pendentes() {
    return this.sincronizacao ? lotesPendentes(this.sincronizacao) : [];
  }

  /** Até que número a nuvem precisa ter de cada dispositivo. Menos que isso significa que algo sumiu. */
  coberturaEsperada() {
    return { ...vetorDe(this.sincronizacao.lotes), ...this.sincronizacao.enviados };
  }

  /**
   * Junta os lotes recebidos. Se eles excluírem muita coisa, nada muda e a
   * resposta traz "exclusoes", com um código. Para continuar, chame de novo
   * com decisao = { codigo, acao: 'aplicar' | 'manter' }. O código só vale
   * para as exclusões que o usuário viu.
   */
  integrar(recebidos, decisao = null) {
    const nova = structuredClone(this.sincronizacao);
    const identidade = nova.dispositivo;
    this.#reconhecerProprios(nova, recebidos);
    if (nova.dispositivo !== identidade) nova.selo = this.selar(nova.dispositivo);

    const { prontos, aguardando } = selecionarProntos(nova.lotes, recebidos);
    nova.lotes.push(...prontos);
    for (const dispositivo of Object.keys(nova.enviados)) {
      // O que chegou da nuvem já está nela.
      for (const lote of prontos) {
        if (lote.dispositivo === dispositivo) nova.enviados[dispositivo] = Math.max(nova.enviados[dispositivo], lote.n);
      }
    }
    if (iguaisEmJson(nova, this.sincronizacao)) return { recebidos: 0, aguardando: aguardando.length };

    const { temaEscuro } = this.#documento.configuracoes;
    const { conteudo } = materializar(nova.lotes, temaEscuro);
    const removidas = entidadesRemovidas(this.#documento, conteudo);
    const { pastas, arquivos, fileiras } = resumir(this.#documento);

    if (saoMuitasExclusoes(removidas.length, pastas + arquivos + fileiras)) {
      const codigo = resumoDe([prontos.map(idDoLote).sort(), [...removidas].sort()]);
      if (decisao?.codigo !== codigo) {
        return { recebidos: 0, aguardando: aguardando.length, exclusoes: this.#descreverExclusoes(removidas, codigo) };
      }
      if (decisao.acao === 'manter') {
        const completo = juntarConteudos(conteudo, this.conteudo);
        registrar(nova, comparar(conteudo, completo), this.aparelho);
      } else if (decisao.acao !== 'aplicar') {
        throw new ErroDoApp('escolha-invalida', 'Escolha o que fazer com as exclusões.');
      }
    }

    if (comparar(this.#documento, conteudo).length) this.#backupObrigatorio('antes-de-sincronizar');

    // A numeração nunca é refeita sozinha: aulas repetidas geram só um aviso.
    const jaRepetidas = aulasRepetidas(this.#documento);
    const avisos = [...aulasRepetidas(conteudo)].filter(([chave]) => !jaRepetidas.has(chave)).map(([, aviso]) => aviso);
    nova.avisos = [...nova.avisos, ...avisos].slice(-MAXIMO_DE_AVISOS);

    this.#gravar({ ...this.conteudo, sincronizacao: nova });
    return { recebidos: prontos.length, aguardando: aguardando.length };
  }

  /**
   * Compara os lotes deste computador com as cópias que estão na nuvem.
   * Iguais: o envio tinha dado certo, mesmo que a resposta tenha se perdido.
   * Diferentes e ainda não enviados: um backup antigo foi restaurado, ou a
   * pasta foi copiada. Os lotes daqui ganham outra identidade, e os dois lados são mantidos.
   */
  #reconhecerProprios(sincronizacao, recebidos) {
    for (const dispositivo of Object.keys(sincronizacao.enviados)) {
      const meus = new Map(sincronizacao.lotes.filter((lote) => lote.dispositivo === dispositivo)
        .map((lote) => [lote.n, lote]));
      const naNuvem = recebidos.filter((lote) => lote.dispositivo === dispositivo).sort((a, b) => a.n - b.n);

      const diferente = naNuvem.find((lote) => (
        lote.n > sincronizacao.enviados[dispositivo] && meus.has(lote.n) && !iguaisEmJson(meus.get(lote.n), lote)
      ));
      for (const { n } of naNuvem) {
        if (n === sincronizacao.enviados[dispositivo] + 1 && meus.has(n) && (!diferente || n < diferente.n)) {
          sincronizacao.enviados[dispositivo] = n;
        }
      }
      if (diferente) trocarDispositivo(sincronizacao, dispositivo, diferente.n);
    }
  }

  confirmarEnvio(dispositivo, n) {
    const nova = structuredClone(this.sincronizacao);
    // A identidade pode ter mudado durante o envio; nesse caso, a próxima sincronização confere.
    if (!Object.hasOwn(nova.enviados, dispositivo) || n <= nova.enviados[dispositivo]) return;
    nova.enviados[dispositivo] = n;
    this.#gravar({ ...this.conteudo, sincronizacao: nova });
  }

  limparAvisos() {
    this.#gravar({ ...this.conteudo, sincronizacao: { ...this.sincronizacao, avisos: [] } });
  }

  #descreverExclusoes(removidas, codigo) {
    const nomes = this.#documento.itens
      .filter(({ id }) => removidas.includes(`item/${id}`))
      .map(({ nome }) => nome);
    return { codigo, quantidade: removidas.length, nomes: nomes.slice(0, 10) };
  }
}

const iguaisEmJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

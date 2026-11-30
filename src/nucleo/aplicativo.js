// Controla os espaços de dados e a conta conectada. Não depende do Electron.
//
//   <base>/config.json                 espaço em uso
//   <base>/dados/<espaço>/             banco de cada espaço
//   <base>/credenciais/<espaço>.bin    autorização do Google, criptografada pelo sistema
//   <base>/credenciais/cliente.bin     arquivo do Google escolhido pelo usuário, também criptografado
//   <backups>/<espaço>/                backups com data de cada espaço
//
// O espaço "local" não usa a nuvem. Cada conta tem o seu ("google-..."), e por
// isso os dados de contas diferentes nunca se misturam.

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { interpretarCliente } from '../nuvem/clienteGoogle.js';
import { Armazenamento } from './armazenamento.js';
import { gravarComSeguranca, lerSeExistir } from './disco.js';
import { conteudoVazio, ErroDoApp, resumir } from './modelo.js';
import { Repositorio } from './repositorio.js';
import { resumirNuvem, Sincronizador } from './sincronizador.js';

const LOCAL = 'local';
const NOME_DE_ESPACO = /^(local|google-[0-9a-f]{16})$/;

const espacoDaConta = (id) => `google-${createHash('sha256').update(id).digest('hex').slice(0, 16)}`;
const temItens = (repositorio) => repositorio.conteudo.itens.length > 0;

export class Aplicativo {
  #espaco = null;
  #cliente = null; // identificação do aplicativo no Google
  #sincronizador = null;
  #cancelarNuvem = null;
  #login = null;
  #conexao = null; // login feito, esperando o usuário decidir o que fazer com os dados

  /**
   * cofre: { disponivel(), cifrar(texto), decifrar(texto) }, ligado a este computador
   * clienteEmbutido: identificação gerada junto com o aplicativo, se houver
   * entrar({ cliente, sinal }): faz o login e devolve as credenciais
   * criarNuvem({ cliente, credenciais, sinal }): devolve o acesso ao serviço
   */
  constructor({
    base, pastaDeBackups, aparelho, cofre, clienteEmbutido = null, entrar, criarNuvem, aoMudar = () => {}, esperar,
  }) {
    Object.assign(this, { base, pastaDeBackups, aparelho, cofre, entrar, criarNuvem, aoMudar, esperar });
    this.repositorio = null;
    this.#cliente = this.#decifrar(this.#arquivoDeCredenciais('cliente')) ?? clienteEmbutido;
  }

  // ---------- Abertura ----------

  /** Espaços que já têm dados neste computador. */
  espacosExistentes() {
    const nomes = new Set();
    for (const pasta of [path.join(this.base, 'dados'), this.pastaDeBackups]) {
      try {
        for (const nome of fs.readdirSync(pasta)) if (NOME_DE_ESPACO.test(nome)) nomes.add(nome);
      } catch (erro) {
        if (erro.code !== 'ENOENT') throw erro;
      }
    }
    return [...nomes].sort();
  }

  /**
   * Abre o espaço usado da última vez. Se essa informação se perdeu e há mais
   * de um espaço, devolve { situacao: 'escolher', espacos } em vez de
   * adivinhar, o que poderia mostrar uma tela vazia.
   */
  abrir(espacoEscolhido = null) {
    let espaco = espacoEscolhido ?? this.#espacoSalvo();
    if (!espaco) {
      const espacos = this.espacosExistentes();
      if (espacos.length > 1) return { situacao: 'escolher', espacos: espacos.map((nome) => this.#descrever(nome)) };
      espaco = espacos[0] ?? LOCAL;
    }
    if (!NOME_DE_ESPACO.test(espaco)) throw new ErroDoApp('espaco-invalido', 'Banco de dados não encontrado.');

    const repositorio = this.#criarRepositorio(espaco);
    const resultado = repositorio.abrir();
    if (resultado.situacao === 'novo' || resultado.situacao === 'sem-copia') {
      return { ...resultado, espaco, pasta: repositorio.armazenamento.pasta };
    }
    this.#usar(espaco, repositorio);
    return resultado;
  }

  /** Cria o espaço local depois que o usuário escolheu com o que começar. */
  comecar(conteudo = conteudoVazio()) {
    const repositorio = this.#criarRepositorio(LOCAL);
    repositorio.criar(conteudo);
    this.#usar(LOCAL, repositorio);
  }

  #espacoSalvo() {
    try {
      const { espaco } = JSON.parse(lerSeExistir(this.#arquivoDeConfig) ?? '{}');
      return NOME_DE_ESPACO.test(espaco) ? espaco : null;
    } catch (erro) {
      if (erro instanceof SyntaxError) return null;
      throw erro;
    }
  }

  get #arquivoDeConfig() {
    return path.join(this.base, 'config.json');
  }

  #arquivoDeCredenciais(espaco) {
    return path.join(this.base, 'credenciais', `${espaco}.bin`);
  }

  #descrever(espaco) {
    if (espaco === LOCAL) return { espaco, nome: 'Somente neste computador' };
    try {
      const texto = lerSeExistir(path.join(this.base, 'dados', espaco, 'dados.json'));
      return { espaco, nome: String(JSON.parse(texto).sincronizacao.conta.email) };
    } catch {
      return { espaco, nome: 'Conta Google' };
    }
  }

  #criarRepositorio(espaco) {
    return new Repositorio({
      armazenamento: new Armazenamento({
        pasta: path.join(this.base, 'dados', espaco),
        pastaDeBackups: path.join(this.pastaDeBackups, espaco),
      }),
      aparelho: this.aparelho,
      selar: (texto) => this.cofre.cifrar(texto),
      conferirSelo: (texto, selo) => {
        try {
          return this.cofre.decifrar(selo) === texto;
        } catch {
          return false;
        }
      },
    });
  }

  #usar(espaco, repositorio) {
    gravarComSeguranca(this.#arquivoDeConfig, JSON.stringify({ versao: 1, espaco }, null, 2));
    this.#pararSincronizacao();
    this.#espaco = espaco;
    this.repositorio = repositorio;
    this.#prepararSincronizacao();
    this.aoMudar();
  }

  // ---------- Conta ----------

  /** Devolve null se o arquivo não existe, veio de outro computador ou está danificado. */
  #decifrar(arquivo) {
    const texto = lerSeExistir(arquivo);
    if (texto === null) return null;
    try {
      return JSON.parse(this.cofre.decifrar(texto));
    } catch {
      return null; // basta escolher o arquivo do Google ou entrar de novo
    }
  }

  #cifrar(arquivo, valor) {
    if (!this.cofre.disponivel()) {
      throw new ErroDoApp('sem-cofre', 'Este computador não consegue guardar o acesso ao Google com segurança.');
    }
    gravarComSeguranca(arquivo, this.cofre.cifrar(JSON.stringify(valor)));
  }

  /** Guarda a identificação do aplicativo, a partir do arquivo baixado do Google. */
  configurarLogin(texto) {
    if (this.conectado) {
      throw new ErroDoApp('conectado', 'Saia da conta antes de trocar o arquivo do Google. Seus dados continuam neste computador.');
    }
    const cliente = interpretarCliente(texto);
    this.cancelarConexao();
    this.#cifrar(this.#arquivoDeCredenciais('cliente'), cliente);
    this.#cliente = cliente;
    this.#prepararSincronizacao();
    this.aoMudar();
  }

  #pararSincronizacao() {
    this.#sincronizador?.parar();
    this.#cancelarNuvem?.abort();
    this.#sincronizador = null;
    this.#cancelarNuvem = null;
  }

  #prepararSincronizacao() {
    if (!this.repositorio.sincronizacao || !this.#cliente) return;
    const credenciais = this.#decifrar(this.#arquivoDeCredenciais(this.#espaco));
    // Uma autorização só funciona com a identificação usada para criá-la.
    if (!credenciais || (credenciais.client_id ?? this.#cliente.client_id) !== this.#cliente.client_id) return;
    this.#cancelarNuvem = new AbortController();
    this.#sincronizador = new Sincronizador({
      repositorio: this.repositorio,
      nuvem: this.criarNuvem({ cliente: this.#cliente, credenciais, sinal: this.#cancelarNuvem.signal }),
      aoMudar: this.aoMudar,
      esperar: this.esperar,
    });
  }

  /**
   * Faz o login. Se for a conta já em uso, reconecta. Caso contrário, nada é
   * enviado nem alterado: devolve um resumo para o usuário decidir.
   */
  async conectar() {
    const cliente = this.#cliente;
    if (!cliente) {
      throw new ErroDoApp('nao-configurado', 'Antes de entrar, escolha o arquivo baixado do Google em Ajustes.');
    }
    if (!this.cofre.disponivel()) {
      throw new ErroDoApp('sem-cofre', 'Este computador não consegue guardar o acesso ao Google com segurança.');
    }
    this.cancelarConexao();
    const login = new AbortController();
    this.#login = login;
    const sinal = login.signal;
    try {
      const credenciais = { ...await this.entrar({ cliente, sinal }), client_id: cliente.client_id };
      const nuvem = this.criarNuvem({ cliente, credenciais, sinal });
      const conta = await nuvem.identificar();
      const espaco = espacoDaConta(conta.id);

      if (espaco === this.#espaco) {
        sinal.throwIfAborted();
        this.#guardarCredenciais(espaco, credenciais);
        this.#pararSincronizacao();
        this.#prepararSincronizacao();
        this.aoMudar();
        return { situacao: 'conectado' };
      }

      const resumoDaNuvem = await resumirNuvem(nuvem);
      sinal.throwIfAborted();
      this.#conexao = { credenciais, conta, espaco };
      return {
        situacao: 'confirmar',
        email: conta.email,
        nuvem: resumoDaNuvem,
        // Só os dados sem conta podem ser juntados, nunca os de outra conta.
        local: this.#espaco === LOCAL && temItens(this.repositorio) ? resumir(this.repositorio.conteudo) : null,
        contaAtual: this.repositorio.sincronizacao?.conta.email ?? null,
        jaExiste: this.espacosExistentes().includes(espaco),
      };
    } catch (erro) {
      if (sinal.aborted) throw new ErroDoApp('cancelado', 'O login foi cancelado.');
      throw erro;
    } finally {
      if (this.#login === login) this.#login = null;
    }
  }

  cancelarConexao() {
    this.#login?.abort();
    this.#login = null;
    this.#conexao = null;
  }

  /** juntar: leva os dados locais para a conta. Se for false, eles continuam guardados neste computador. */
  confirmarConexao({ juntar }) {
    if (!this.#conexao) throw new ErroDoApp('cancelado', 'O login expirou. Conecte a conta de novo.');
    const { credenciais, conta, espaco } = this.#conexao;
    const local = juntar && this.#espaco === LOCAL && temItens(this.repositorio) ? this.repositorio : null;

    // 1. Os dados são gravados no espaço da conta...
    const repositorio = this.#criarRepositorio(espaco);
    const { situacao, aviso } = repositorio.abrir();
    if (situacao === 'sem-copia') {
      throw new ErroDoApp('sem-copia', `Os dados desta conta neste computador estão danificados. ${aviso}`);
    }
    if (situacao === 'novo') {
      const { temaEscuro } = this.repositorio.conteudo.configuracoes;
      const inicial = { ...conteudoVazio(), configuracoes: { temaEscuro, aulaAutomatica: false } };
      repositorio.criar(local?.conteudo ?? inicial, conta);
    } else if (!repositorio.sincronizacao) {
      throw new ErroDoApp('sem-copia', 'Os dados desta conta neste computador perderam o histórico de sincronização.');
    } else if (local) {
      repositorio.juntarIndependente(local.conteudo);
    }

    // 2. ...a conta passa a ser usada...
    this.#guardarCredenciais(espaco, credenciais);
    this.#conexao = null;
    this.#usar(espaco, repositorio);

    // 3. ...e só então o espaço local é esvaziado, com backup. Assim, ele não
    // será enviado por engano para outra conta no futuro.
    if (local) {
      const { versao, dados } = local.ler();
      try {
        local.salvar({ ...dados, itens: [] }, versao);
      } catch (erro) {
        return { aviso: `A conta foi conectada, mas a cópia local anterior não foi esvaziada: ${erro.message}` };
      }
    }
    return { aviso: aviso ?? null };
  }

  #guardarCredenciais(espaco, credenciais) {
    this.#cifrar(this.#arquivoDeCredenciais(espaco), credenciais);
  }

  /**
   * Sai da conta neste computador. Não cancela a autorização no Google, porque
   * isso também desconectaria os outros aparelhos.
   *   apagar = false  continua mostrando os dados, que voltam a sincronizar ao entrar de novo
   *   apagar = true   remove deste computador os dados da conta e seus backups
   */
  sair({ apagar = false, perderPendentes = false } = {}) {
    if (!this.repositorio.sincronizacao) return;
    if (apagar && !perderPendentes && this.repositorio.pendentes().length) {
      throw new ErroDoApp('ha-pendentes',
        'Há alterações que ainda não foram enviadas. Se você continuar, elas serão perdidas.');
    }
    this.cancelarConexao();
    this.#pararSincronizacao();
    const espaco = this.#espaco;
    fs.rmSync(this.#arquivoDeCredenciais(espaco), { force: true });

    if (apagar) {
      const { armazenamento } = this.repositorio;
      this.#abrirLocal();
      armazenamento.apagarTudo();
    }
    this.aoMudar();
  }

  #abrirLocal() {
    const repositorio = this.#criarRepositorio(LOCAL);
    const { situacao, aviso } = repositorio.abrir();
    if (situacao === 'sem-copia') throw new ErroDoApp('sem-copia', `Os dados locais estão danificados. ${aviso}`);
    if (situacao === 'novo') repositorio.criar();
    this.#usar(LOCAL, repositorio);
  }

  /** Volta aos dados que ficam só neste computador. Os da conta continuam guardados. */
  usarLocal() {
    this.cancelarConexao();
    this.#abrirLocal();
  }

  // ---------- Sincronização e estado ----------

  async sincronizar(opcoes) {
    await this.#sincronizador?.sincronizar(opcoes);
  }

  get conectado() {
    return this.#sincronizador !== null;
  }

  /** Tudo o que a tela precisa saber, além dos próprios dados. */
  estado() {
    const { repositorio } = this;
    const { sincronizacao, armazenamento } = repositorio;
    return {
      pastaDeDados: armazenamento.pasta,
      pastaDeBackups: armazenamento.pastaDeBackups,
      avisoDeBackup: repositorio.avisoDeBackup,
      loginConfigurado: this.#cliente !== null,
      conta: sincronizacao && {
        email: sincronizacao.conta.email,
        conectada: this.conectado,
        pendentes: repositorio.pendentes().length,
        avisos: sincronizacao.avisos,
      },
      conflitos: repositorio.listarConflitos(),
      sincronizacao: this.#sincronizador?.estado ?? null,
    };
  }
}

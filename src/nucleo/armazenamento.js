// Banco de dados local: um arquivo JSON, a versão anterior e os backups com data.
//
//   <pasta>/dados.json            banco atual
//   <pasta>/dados.backup.json     versão anterior à última gravação
//   <pastaDeBackups>/backup_*.json cópias com data, fora da pasta de dados
//
// O documento gravado é { versao, configuracoes, itens, sincronizacao? }.
// Conteúdo e histórico ficam no mesmo arquivo para nunca se desencontrarem.

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { carimbo, gravarComSeguranca, guardarCorrompido, lerSeExistir } from './disco.js';
import { validarSincronizacao } from './historico.js';
import { ErroDoApp, resumir, validarConteudo } from './modelo.js';

const NOME_DE_BACKUP = /^backup_(\d{4}-\d{2}-\d{2})_(\d{2}-\d{2}-\d{2}-\d{3})_([a-z-]+)_[0-9a-f]{4}\.json$/;

// Guarda os mais recentes e, dos mais antigos, o último de cada dia.
const BACKUPS_RECENTES = 60;
const DIAS_DE_BACKUP = 60;

function interpretar(texto) {
  let bruto;
  try {
    bruto = JSON.parse(texto);
  } catch {
    throw new ErroDoApp('dados-invalidos', 'O arquivo está incompleto ou danificado.');
  }
  const documento = validarConteudo(bruto);
  if (bruto.sincronizacao !== undefined) documento.sincronizacao = validarSincronizacao(bruto.sincronizacao);
  return documento;
}

export class Armazenamento {
  #textoNoDisco = null;

  constructor({ pasta, pastaDeBackups, agora = () => new Date() }) {
    this.pasta = pasta;
    this.pastaDeBackups = pastaDeBackups;
    this.agora = agora;
    this.arquivo = path.join(pasta, 'dados.json');
    this.anterior = path.join(pasta, 'dados.backup.json');
  }

  /**
   * Abre o banco sem nunca começar vazio por conta própria. Devolve a situação:
   *   'aberto'      o documento está em "documento"
   *   'recuperado'  o banco estava com problema e uma cópia foi restaurada ("aviso" explica)
   *   'novo'        não há nenhum sinal de dados anteriores
   *   'sem-copia'   havia dados, mas nem o banco nem as cópias podem ser lidos
   * Falhas de leitura (permissão, disco) são lançadas sem mexer em nada.
   */
  abrir() {
    const texto = lerSeExistir(this.arquivo);
    let problema = 'O arquivo de dados não foi encontrado.';
    if (texto !== null) {
      try {
        const documento = interpretar(texto);
        this.#textoNoDisco = texto;
        return { situacao: 'aberto', documento };
      } catch (erro) {
        if (erro.codigo !== 'dados-invalidos') throw erro;
        problema = `O arquivo de dados não pôde ser usado. ${erro.message}`;
      }
    }

    const copias = [this.anterior, ...this.#nomesDosBackups().map((nome) => path.join(this.pastaDeBackups, nome))];
    let encontrouAlgo = texto !== null || this.#haCorrompidos();
    for (const copia of copias) {
      const textoDaCopia = lerSeExistir(copia);
      if (textoDaCopia === null) continue;
      encontrouAlgo = true;
      let documento;
      try {
        documento = interpretar(textoDaCopia);
      } catch (erro) {
        if (erro.codigo !== 'dados-invalidos') throw erro;
        continue;
      }

      const data = fs.statSync(copia).mtime;
      this.iniciarCom(documento);
      return {
        situacao: 'recuperado',
        documento,
        aviso: `${problema}\n\nA cópia de segurança de ${data.toLocaleString('pt-BR')} foi restaurada. `
          + 'Confira se as alterações mais recentes estão lá. Nenhum arquivo com problema foi apagado.',
      };
    }
    return encontrouAlgo ? { situacao: 'sem-copia', aviso: problema } : { situacao: 'novo' };
  }

  /** Grava um banco inicial. O que já existir com problema é guardado com outro nome. */
  iniciarCom(documento) {
    // A cópia anterior só é mantida se for válida.
    const anterior = lerSeExistir(this.anterior);
    if (anterior !== null) {
      try {
        interpretar(anterior);
      } catch {
        guardarCorrompido(this.anterior, this.agora());
      }
    }
    guardarCorrompido(this.arquivo, this.agora());
    const texto = this.#serializar(documento);
    gravarComSeguranca(this.arquivo, texto);
    this.#textoNoDisco = texto;
    try {
      this.criarBackup('inicio');
    } catch { /* o banco já está salvo; a falha aparece nos Ajustes ao salvar */ }
  }

  gravar(documento, { guardarAnterior = true } = {}) {
    if (this.#textoNoDisco === null) throw new ErroDoApp('banco-fechado', 'Este banco de dados não está aberto.');
    const atual = lerSeExistir(this.arquivo);
    if (atual !== null && atual !== this.#textoNoDisco) {
      throw new ErroDoApp('alterado-por-fora',
        'O arquivo de dados foi alterado por outro programa enquanto o aplicativo estava aberto. '
        + 'Nada foi substituído. Copie o que você digitou e abra o aplicativo de novo.');
    }
    const texto = this.#serializar(documento);
    if (atual !== null && guardarAnterior) gravarComSeguranca(this.anterior, atual);
    gravarComSeguranca(this.arquivo, texto);
    this.#textoNoDisco = texto;
  }

  #serializar(documento) {
    const texto = JSON.stringify(documento, null, 2);
    interpretar(texto); // nunca grava algo que depois não conseguiria abrir
    return texto;
  }

  #haCorrompidos() {
    try {
      return fs.readdirSync(this.pasta).some((nome) => nome.includes('.corrompido-'));
    } catch (erro) {
      if (erro.code === 'ENOENT') return false;
      throw erro;
    }
  }

  // ---------- Backups com data ----------

  #nomesDosBackups() {
    try {
      return fs.readdirSync(this.pastaDeBackups).filter((nome) => NOME_DE_BACKUP.test(nome)).sort().reverse();
    } catch (erro) {
      if (erro.code === 'ENOENT') return [];
      throw erro;
    }
  }

  /** Copia o banco atual, como está no disco, para a pasta de backups. */
  criarBackup(motivo) {
    if (this.#textoNoDisco === null) return null;
    const nome = `backup_${carimbo(this.agora())}_${motivo}_${randomUUID().slice(0, 4)}.json`;
    try {
      gravarComSeguranca(path.join(this.pastaDeBackups, nome), this.#textoNoDisco);
    } catch (erro) {
      throw new ErroDoApp('falha-no-backup',
        `Não foi possível criar a cópia de segurança em "${this.pastaDeBackups}": ${erro.message}`);
    }
    this.#limparBackups();
    return nome;
  }

  dataDoUltimoBackup() {
    const [nome] = this.#nomesDosBackups();
    return nome ? fs.statSync(path.join(this.pastaDeBackups, nome)).mtime : null;
  }

  /** Do mais novo para o mais antigo. Backups ilegíveis aparecem com resumo null. */
  listarBackups() {
    return this.#nomesDosBackups().map((nome) => {
      const [, dia, hora, motivo] = NOME_DE_BACKUP.exec(nome);
      let resumo = null;
      try {
        resumo = resumir(this.lerBackup(nome));
      } catch { /* aparece na lista como ilegível */ }
      return { nome, data: `${dia}T${hora.slice(0, 8).replaceAll('-', ':')}`, motivo, resumo };
    });
  }

  lerBackup(nome) {
    // Só aceita nomes gerados aqui, o que impede ler arquivos de outras pastas.
    if (!NOME_DE_BACKUP.test(nome)) throw new ErroDoApp('backup-invalido', 'Backup não encontrado.');
    const texto = lerSeExistir(path.join(this.pastaDeBackups, nome));
    if (texto === null) throw new ErroDoApp('backup-invalido', 'Este backup não existe mais.');
    return interpretar(texto);
  }

  #limparBackups() {
    const dias = new Set();
    this.#nomesDosBackups().forEach((nome, posicao) => {
      const dia = NOME_DE_BACKUP.exec(nome)[1];
      const ultimoDoDia = !dias.has(dia);
      dias.add(dia);
      if (posicao < BACKUPS_RECENTES || (ultimoDoDia && dias.size <= DIAS_DE_BACKUP)) return;
      // Não conseguir apagar um backup antigo não é motivo para falhar.
      try {
        fs.rmSync(path.join(this.pastaDeBackups, nome));
      } catch { /* tenta de novo no próximo backup */ }
    });
  }

  /** Apaga o banco e todos os backups. Só para "remover deste computador". */
  apagarTudo() {
    fs.rmSync(this.pasta, { recursive: true, force: true });
    fs.rmSync(this.pastaDeBackups, { recursive: true, force: true });
    this.#textoNoDisco = null;
  }
}

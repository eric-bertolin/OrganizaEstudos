// Operações que a tela pode pedir. A lista precisa ser igual à do preload.cjs.

import fs from 'node:fs';
import path from 'node:path';
import { app, dialog, ipcMain, shell } from 'electron';
import { lerSeExistir } from '../nucleo/disco.js';
import { exportarBanco, lerBanco } from '../nucleo/importacao.js';
import { ErroDoApp, resumir } from '../nucleo/modelo.js';
import { ORIGEM } from './janela.js';

const MAXIMO_DO_ARQUIVO_DO_GOOGLE = 100 * 1024;
const FILTROS = [{ name: 'Dados do Organiza Estudos', extensions: ['json'] }];

export function registrarOperacoes({ aplicativo, obterJanela, sincronizarDepois }) {
  let importacao = null; // arquivo já conferido, esperando o usuário escolher como importar

  const mudou = () => {
    aplicativo.aoMudar();
    sincronizarDepois();
  };

  const operacoes = {
    ler: () => aplicativo.repositorio.ler(),
    estado: () => aplicativo.estado(),

    salvar(dados, versao) {
      const avisoAnterior = aplicativo.repositorio.avisoDeBackup;
      const nova = aplicativo.repositorio.salvar(dados, versao);
      sincronizarDepois();
      // A tela que salvou já tem os dados; só o estado pode ter mudado.
      if (aplicativo.repositorio.sincronizacao || avisoAnterior !== aplicativo.repositorio.avisoDeBackup) {
        aplicativo.aoMudar();
      }
      return nova;
    },

    async abrirPasta(qual) {
      const { pastaDeDados, pastaDeBackups } = aplicativo.estado();
      const pasta = qual === 'backups' ? pastaDeBackups : pastaDeDados;
      fs.mkdirSync(pasta, { recursive: true });
      const erro = await shell.openPath(pasta);
      if (erro) throw new ErroDoApp('pasta', `Não foi possível abrir a pasta: ${erro}`);
    },

    // ---------- Backups ----------

    listarBackups: () => aplicativo.repositorio.armazenamento.listarBackups(),
    criarBackup() {
      aplicativo.repositorio.criarBackup();
      aplicativo.aoMudar();
    },
    restaurarBackup(nome) {
      aplicativo.repositorio.restaurarBackup(String(nome));
      mudou();
    },

    // ---------- Exportação e importação ----------

    async exportar() {
      const data = new Date().toLocaleDateString('sv-SE'); // 2026-11-30
      const { canceled, filePath } = await dialog.showSaveDialog(obterJanela(), {
        title: 'Exportar dados',
        defaultPath: path.join(app.getPath('documents'), `Organiza Estudos ${data}.json`),
        filters: FILTROS,
      });
      if (canceled || !filePath) return null;

      // Exportar por cima do banco ou de um backup os estragaria.
      const destino = path.resolve(filePath).toLowerCase();
      for (const protegida of [aplicativo.base, aplicativo.pastaDeBackups]) {
        if (destino.startsWith(path.resolve(protegida).toLowerCase() + path.sep)) {
          throw new ErroDoApp('pasta', 'Escolha uma pasta fora das usadas pelo aplicativo.');
        }
      }
      exportarBanco(aplicativo.repositorio.conteudo, filePath);
      return filePath;
    },

    async escolherImportacao() {
      importacao = null;
      const { canceled, filePaths } = await dialog.showOpenDialog(obterJanela(), {
        title: 'Importar dados', filters: FILTROS, properties: ['openFile'],
      });
      if (canceled || !filePaths.length) return null;
      importacao = { conteudo: lerBanco(filePaths[0]), repositorio: aplicativo.repositorio };
      return {
        nome: path.basename(filePaths[0]),
        importado: resumir(importacao.conteudo),
        atual: resumir(aplicativo.repositorio.conteudo),
      };
    },

    confirmarImportacao(modo) {
      // Se a conta mudou depois da escolha, o resumo mostrado não vale mais.
      if (!importacao || importacao.repositorio !== aplicativo.repositorio) {
        throw new ErroDoApp('importacao', 'Escolha o arquivo de novo.');
      }
      aplicativo.repositorio.importar(importacao.conteudo, String(modo));
      importacao = null;
      mudou();
    },

    // ---------- Conta e sincronização ----------

    /** Devolve false se o usuário desistir de escolher o arquivo. */
    async configurarLogin() {
      const { canceled, filePaths } = await dialog.showOpenDialog(obterJanela(), {
        title: 'Escolher o arquivo baixado do Google',
        defaultPath: app.getPath('downloads'),
        filters: [{ name: 'Arquivo JSON do Google', extensions: ['json'] }],
        properties: ['openFile'],
      });
      if (canceled || !filePaths.length) return false;
      if (fs.statSync(filePaths[0]).size > MAXIMO_DO_ARQUIVO_DO_GOOGLE) {
        throw new ErroDoApp('arquivo-do-google', 'Este arquivo é grande demais para ser o arquivo do Google.');
      }
      aplicativo.configurarLogin(lerSeExistir(filePaths[0]));
      sincronizarDepois(0);
      return true;
    },
    async conectar() {
      const resposta = await aplicativo.conectar();
      obterJanela()?.focus();
      if (resposta.situacao === 'conectado') sincronizarDepois(0);
      return resposta;
    },
    cancelarConexao: () => aplicativo.cancelarConexao(),
    confirmarConexao(opcoes) {
      const resposta = aplicativo.confirmarConexao({ juntar: opcoes?.juntar === true });
      sincronizarDepois(0);
      return resposta;
    },
    sair: (opcoes) => aplicativo.sair({
      apagar: opcoes?.apagar === true, perderPendentes: opcoes?.perderPendentes === true,
    }),
    usarLocal: () => aplicativo.usarLocal(),
    sincronizar: (opcoes) => aplicativo.sincronizar({
      reenviar: opcoes?.reenviar === true, decisao: opcoes?.decisao ?? null,
    }),
    resolverConflito(id, escolha) {
      aplicativo.repositorio.resolver(id, escolha);
      mudou();
    },
    limparAvisos() {
      aplicativo.repositorio.limparAvisos();
      aplicativo.aoMudar();
    },
  };

  for (const [nome, operacao] of Object.entries(operacoes)) {
    ipcMain.handle(nome, async (evento, ...argumentos) => {
      const quadro = evento.senderFrame;
      const daInterface = quadro?.url.startsWith(`${ORIGEM}/`) && quadro === obterJanela()?.webContents.mainFrame;
      if (!daInterface) return { ok: false, erro: { codigo: 'negado', mensagem: 'Acesso negado.' } };
      try {
        return { ok: true, valor: await operacao(...argumentos) };
      } catch (erro) {
        const mensagem = erro instanceof ErroDoApp ? erro.message : `Erro inesperado: ${erro.message}`;
        return { ok: false, erro: { codigo: erro.codigo ?? 'erro-interno', mensagem } };
      }
    });
  }
}

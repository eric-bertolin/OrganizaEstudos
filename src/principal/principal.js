// Ponto de partida do aplicativo (processo principal do Electron), no Windows e no Mac.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, dialog, Menu, net, safeStorage, shell } from 'electron';
import { Aplicativo } from '../nucleo/aplicativo.js';
import { GoogleDrive } from '../nuvem/googleDrive.js';
import { ENDERECOS, entrarComGoogle } from '../nuvem/loginGoogle.js';
import { abrirDados } from './abertura.js';
import { criarJanela, registrarProtocolo, reservarProtocolo } from './janela.js';
import { registrarOperacoes } from './operacoes.js';

const TITULO = 'Organiza Estudos';
const INTERVALO_DE_SINCRONIZACAO = 2 * 60 * 1000;
const ESPERA_APOS_SALVAR = 5 * 1000;
const ESPERA_AO_FECHAR = 4 * 1000;

// Só em desenvolvimento ("npm start"). O aplicativo pronto ignora estas
// variáveis, para que ninguém consiga desviar os dados ou o login.
const teste = app.isPackaged ? {} : {
  pasta: process.env.ORGANIZA_PASTA_DE_TESTE,
  google: process.env.ORGANIZA_GOOGLE_DE_TESTE,
};

// Em desenvolvimento, os dados ficam separados dos reais.
const nomeDaPasta = app.isPackaged ? 'OrganizaEstudos' : 'OrganizaEstudos-Desenvolvimento';
const base = teste.pasta ? path.join(teste.pasta, 'app') : path.join(app.getPath('appData'), nomeDaPasta);
const pastaDeBackups = teste.pasta
  ? path.join(teste.pasta, 'backups')
  : path.join(app.getPath('home'), `${nomeDaPasta}-Backups`);

app.setName(TITULO);
app.setPath('userData', base);
reservarProtocolo();

let aplicativo;
let janela = null;
let temporizador;

function lerClienteDoGoogle() {
  if (teste.google) return { client_id: 'cliente-de-teste', client_secret: 'segredo-de-teste' };
  try {
    // O arquivo baixado do Google Cloud para "App para computador" tem este formato.
    const arquivo = path.join(app.getAppPath(), 'configuracao', 'google.json');
    const { client_id: id, client_secret: segredo } = JSON.parse(fs.readFileSync(arquivo, 'utf8')).installed;
    return id && segredo && !id.startsWith('COLE_AQUI') ? { client_id: id, client_secret: segredo } : null;
  } catch {
    return null; // sem esse arquivo, o aplicativo funciona normalmente, mas sem login
  }
}

/** Criptografia ligada ao usuário do computador: DPAPI no Windows e Chaves no Mac. */
const cofre = {
  disponivel: () => safeStorage.isEncryptionAvailable(),
  cifrar: (texto) => safeStorage.encryptString(texto).toString('base64'),
  decifrar: (texto) => safeStorage.decryptString(Buffer.from(texto, 'base64')),
};

function criarAplicativo() {
  const cliente = lerClienteDoGoogle();
  const enderecos = teste.google ? {
    login: `${teste.google}/login`,
    token: `${teste.google}/token`,
    drive: `${teste.google}/drive`,
    envio: `${teste.google}/envio`,
  } : ENDERECOS;
  // O acesso à internet do Electron respeita o proxy configurado no computador.
  const buscar = (url, opcoes) => net.fetch(url, opcoes);
  const abrirNavegador = teste.google
    ? (url) => buscar(url).then(() => {})
    : (url) => shell.openExternal(url);

  return new Aplicativo({
    base,
    pastaDeBackups,
    aparelho: `${process.platform === 'darwin' ? 'Mac' : 'Windows'} (${os.hostname()})`.slice(0, 80),
    cofre,
    entrar: cliente && (({ sinal }) => entrarComGoogle({ cliente, abrirNavegador, buscar, enderecos, sinal })),
    criarNuvem: ({ credenciais, sinal }) => new GoogleDrive({ credenciais, cliente, buscar, enderecos, sinal }),
    aoMudar: () => janela?.webContents.send('mudou'),
  });
}

function sincronizarDepois(espera = ESPERA_APOS_SALVAR) {
  clearTimeout(temporizador);
  temporizador = setTimeout(() => aplicativo.sincronizar(), espera);
}

function mostrarJanela() {
  if (janela) {
    if (janela.isMinimized()) janela.restore();
    janela.focus();
    return;
  }
  janela = criarJanela({ temaEscuro: () => aplicativo.repositorio.conteudo.configuracoes.temaEscuro });
  janela.on('closed', () => { janela = null; });
}

/** No Mac, sem este menu não funcionariam atalhos como Cmd+Q, Cmd+C e Cmd+V. */
function criarMenu() {
  if (process.platform !== 'darwin') return null;
  return Menu.buildFromTemplate([
    {
      label: TITULO,
      submenu: [
        { role: 'about', label: `Sobre o ${TITULO}` },
        { type: 'separator' },
        { role: 'hide', label: `Ocultar ${TITULO}` },
        { role: 'hideOthers', label: 'Ocultar Outros' },
        { role: 'unhide', label: 'Mostrar Tudo' },
        { type: 'separator' },
        { role: 'quit', label: `Encerrar ${TITULO}` },
      ],
    },
    {
      label: 'Editar',
      submenu: [
        { role: 'undo', label: 'Desfazer' },
        { role: 'redo', label: 'Refazer' },
        { type: 'separator' },
        { role: 'cut', label: 'Recortar' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Colar' },
        { role: 'selectAll', label: 'Selecionar Tudo' },
      ],
    },
    {
      label: 'Janela',
      submenu: [
        { role: 'minimize', label: 'Minimizar' },
        { role: 'close', label: 'Fechar' },
        { role: 'togglefullscreen', label: 'Tela Cheia' },
      ],
    },
  ]);
}

async function iniciar() {
  await app.whenReady();
  Menu.setApplicationMenu(criarMenu());
  aplicativo = criarAplicativo();
  if (!abrirDados(aplicativo, { procurarVersao1: !teste.pasta })) {
    app.quit();
    return;
  }

  registrarProtocolo({ temaEscuro: () => aplicativo.repositorio.conteudo.configuracoes.temaEscuro });
  registrarOperacoes({ aplicativo, obterJanela: () => janela, sincronizarDepois });
  mostrarJanela();

  // No Mac, o aplicativo continua aberto sem janelas; clicar no Dock abre outra.
  app.on('activate', mostrarJanela);
  app.on('browser-window-focus', () => sincronizarDepois(500));
  setInterval(() => aplicativo.sincronizar(), INTERVALO_DE_SINCRONIZACAO);
  sincronizarDepois(500);
}

// Ao sair, tenta enviar o que falta, sem prender o usuário. O que não der
// tempo de enviar já está salvo e fica para a próxima abertura.
let despedida = false;
app.on('will-quit', (evento) => {
  if (despedida || !aplicativo?.repositorio || !aplicativo.conectado || !aplicativo.repositorio.pendentes().length) return;
  evento.preventDefault();
  despedida = true;
  clearTimeout(temporizador);
  const limite = new Promise((resolver) => { setTimeout(resolver, ESPERA_AO_FECHAR); });
  Promise.race([aplicativo.sincronizar(), limite]).finally(() => app.quit());
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Uma segunda abertura só mostra a janela que já existe. Assim, dois programas
// nunca usam os mesmos dados ao mesmo tempo.
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => { if (aplicativo?.repositorio) mostrarJanela(); });
  iniciar().catch((erro) => {
    dialog.showErrorBox(TITULO, `Não foi possível abrir o aplicativo. Nenhum dado foi alterado.\n\n${erro.message}`);
    app.exit(1);
  });
} else {
  app.quit();
}

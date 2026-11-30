// Janela do aplicativo e entrega dos arquivos da interface.

import fs from 'node:fs/promises';
import path from 'node:path';
import { app, BrowserWindow, dialog, protocol, session, shell } from 'electron';

export const ORIGEM = 'app://interface';

const PASTA_DA_INTERFACE = path.resolve(import.meta.dirname, '..', 'interface');
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};
const POLITICA = "default-src 'self'; connect-src 'none'; object-src 'none'; frame-src 'none'; "
  + "base-uri 'none'; form-action 'none'";

/** Precisa ser chamada antes de o Electron terminar de iniciar. */
export function reservarProtocolo() {
  protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);
}

export function registrarProtocolo({ temaEscuro }) {
  protocol.handle('app', async (pedido) => {
    const url = new URL(pedido.url);
    const nome = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const arquivo = path.resolve(PASTA_DA_INTERFACE, nome);
    const tipo = TIPOS[path.extname(arquivo)];
    const dentro = arquivo.startsWith(PASTA_DA_INTERFACE + path.sep);
    if (url.host !== 'interface' || !dentro || !tipo) return new Response('Não encontrado', { status: 404 });

    let texto;
    try {
      texto = await fs.readFile(arquivo, 'utf8');
    } catch {
      return new Response('Não encontrado', { status: 404 });
    }
    // A página já começa no tema certo, sem piscar.
    if (nome === 'index.html' && temaEscuro()) texto = texto.replace('data-tema="claro"', 'data-tema="escuro"');
    return new Response(texto, {
      headers: {
        'Content-Type': tipo,
        'Content-Security-Policy': POLITICA,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  });

  // O aplicativo não usa câmera, microfone, localização nem notificações.
  session.defaultSession.setPermissionRequestHandler((conteudo, permissao, responder) => responder(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
}

function abrirLink(endereco) {
  // Links das gravações abrem no navegador padrão, e só se forem da web.
  if (/^https?:\/\//i.test(endereco)) shell.openExternal(endereco);
}

export function criarJanela({ temaEscuro }) {
  const janela = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 560,
    minHeight: 480,
    title: 'Organiza Estudos',
    backgroundColor: temaEscuro() ? '#151a19' : '#fbfcfb',
    webPreferences: {
      preload: path.join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: !app.isPackaged,
    },
  });

  const { webContents } = janela;
  webContents.setWindowOpenHandler(({ url }) => {
    abrirLink(url);
    return { action: 'deny' };
  });
  webContents.on('will-navigate', (evento, url) => {
    if (!url.startsWith(`${ORIGEM}/`)) evento.preventDefault();
  });
  webContents.on('will-attach-webview', (evento) => evento.preventDefault());

  // A tela avisa se há um formulário com texto não salvo.
  webContents.on('will-prevent-unload', (evento) => {
    const escolha = dialog.showMessageBoxSync(janela, {
      type: 'warning',
      title: 'Organiza Estudos',
      message: 'Descartar o que você digitou?',
      detail: 'Há um formulário aberto com informações que ainda não foram salvas.',
      buttons: ['Continuar editando', 'Descartar e fechar'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (escolha === 1) evento.preventDefault(); // aqui, isto permite fechar
  });

  janela.loadURL(`${ORIGEM}/`);
  return janela;
}

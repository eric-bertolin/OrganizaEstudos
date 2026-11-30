// O que acontece antes de a janela abrir: primeiro uso, dados da versão 1 e
// problemas no banco. O aplicativo nunca começa vazio sem o usuário escolher.

import fs from 'node:fs';
import path from 'node:path';
import { app, dialog } from 'electron';
import { lerBanco } from '../nucleo/importacao.js';
import { resumir } from '../nucleo/modelo.js';

const TITULO = 'Organiza Estudos';

/** Mostra uma pergunta e devolve o valor da opção escolhida. A última opção é a saída. */
function perguntar(tipo, mensagem, detalhe, opcoes) {
  const escolhida = dialog.showMessageBoxSync({
    type: tipo,
    title: TITULO,
    message: mensagem,
    detail: detalhe,
    buttons: opcoes.map(({ texto }) => texto),
    defaultId: 0,
    cancelId: opcoes.length - 1,
    noLink: true,
  });
  return opcoes[escolhida].valor;
}

const avisar = (tipo, mensagem, detalhe) => perguntar(tipo, mensagem, detalhe, [{ texto: 'OK' }]);

/** Lugares em que a versão 1 guardava os dados. */
function encontrarVersao1() {
  const pastas = [
    // No Windows, o .exe portátil informa aqui a pasta em que foi aberto.
    process.env.PORTABLE_EXECUTABLE_DIR && path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'dados'),
    app.isPackaged && path.join(path.dirname(app.getPath('exe')), 'dados'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'OrganizaEstudos'),
  ];
  return [...new Set(pastas.filter(Boolean))]
    .map((pasta) => path.join(pasta, 'dados.json'))
    .filter((arquivo) => fs.existsSync(arquivo));
}

function lerComAviso(arquivo) {
  try {
    const conteudo = lerBanco(arquivo);
    const { pastas, arquivos, fileiras } = resumir(conteudo);
    const usar = perguntar('question', 'Usar estes dados?',
      `${arquivo}\n\nPastas: ${pastas}\nArquivos: ${arquivos}\nFileiras: ${fileiras}\n\n`
      + 'Os dados serão copiados. O arquivo original não será alterado.',
      [{ texto: 'Usar estes dados', valor: true }, { texto: 'Voltar', valor: false }]);
    return usar ? conteudo : null;
  } catch (erro) {
    avisar('error', 'Não foi possível usar este arquivo.', `${arquivo}\n\n${erro.message}`);
    return null;
  }
}

function escolherArquivo() {
  const [arquivo] = dialog.showOpenDialogSync({
    title: 'Escolher arquivo de dados',
    filters: [{ name: 'Dados do Organiza Estudos', extensions: ['json'] }],
    properties: ['openFile'],
  }) ?? [];
  return arquivo ? lerComAviso(arquivo) : null;
}

/** Só termina quando o usuário escolhe com o que começar ou decide sair. */
function escolherInicio(aplicativo, { tipo, mensagem, detalhe, encontrados }) {
  for (;;) {
    const acao = perguntar(tipo, mensagem, detalhe, [
      ...encontrados.map((arquivo, i) => ({
        texto: encontrados.length > 1 ? `Usar dados da versão 1 (${i + 1})` : 'Usar dados da versão 1',
        valor: () => lerComAviso(arquivo),
      })),
      { texto: 'Escolher um arquivo...', valor: escolherArquivo },
      { texto: 'Começar vazio', valor: 'vazio' },
      { texto: 'Sair', valor: 'sair' },
    ]);
    if (acao === 'sair') return false;
    if (acao === 'vazio') {
      aplicativo.comecar();
      return true;
    }
    const conteudo = acao();
    if (conteudo) {
      aplicativo.comecar(conteudo);
      return true;
    }
  }
}

/** Devolve false se o usuário preferir sair. */
export function abrirDados(aplicativo, { procurarVersao1 }) {
  let resultado = aplicativo.abrir();

  if (resultado.situacao === 'escolher') {
    const espaco = perguntar('question', 'Quais dados você quer abrir?',
      'Há mais de um banco de dados neste computador, e a informação de qual estava em uso se perdeu. '
      + 'Os outros continuam guardados.',
      [...resultado.espacos.map(({ nome, espaco: valor }) => ({ texto: nome, valor })), { texto: 'Sair', valor: null }]);
    if (!espaco) return false;
    resultado = aplicativo.abrir(espaco);
  }

  if (resultado.situacao === 'aberto') return true;
  if (resultado.situacao === 'recuperado') {
    avisar('warning', 'Seus dados foram recuperados de uma cópia de segurança.', resultado.aviso);
    return true;
  }

  if (resultado.espaco !== 'local') {
    const abrirLocal = perguntar('warning', 'Os dados da conta não foram encontrados neste computador.',
      `${resultado.aviso ?? ''}\n\nPasta: ${resultado.pasta}\n\nO que já foi enviado continua no Google Drive. Abra os dados `
      + 'locais e entre de novo na conta pelos Ajustes. Se havia um arquivo com problema, ele não foi apagado.',
      [{ texto: 'Abrir dados locais', valor: true }, { texto: 'Sair', valor: false }]);
    if (abrirLocal) aplicativo.usarLocal();
    return abrirLocal;
  }

  const encontrados = procurarVersao1 ? encontrarVersao1() : [];
  if (resultado.situacao === 'sem-copia') {
    return escolherInicio(aplicativo, {
      tipo: 'warning',
      mensagem: 'Seus dados não puderam ser lidos, e nenhuma cópia válida foi encontrada.',
      detalhe: `${resultado.aviso}\n\nPasta: ${resultado.pasta}\n\nSe você continuar, os arquivos com problema serão `
        + 'guardados com outro nome. Para tentar recuperá-los antes, escolha Sair e copie essa pasta.',
      encontrados,
    });
  }
  return escolherInicio(aplicativo, {
    tipo: 'question',
    mensagem: 'Nenhum dado foi encontrado neste computador. Como você quer começar?',
    detalhe: `${encontrados.length
      ? `Dados da versão 1 encontrados:\n${encontrados.map((arquivo, i) => `${i + 1}. ${arquivo}`).join('\n')}\n\n`
      : ''}`
      + `A partir de agora, os dados ficarão sempre em:\n${resultado.pasta}\n\n`
      + 'Se você já usava o aplicativo, escolha os dados da versão 1 ou um arquivo (backup, exportação ou dados.json). '
      + 'Se eles estão no Google Drive, comece vazio e conecte a conta nos Ajustes.',
    encontrados,
  });
}

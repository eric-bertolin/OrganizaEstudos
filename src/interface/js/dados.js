// Ajustes > Seus dados: backups, exportação, importação e local dos arquivos.

import { chamar } from './api.js';
import { abrirPainel, mostrarErro } from './formulario.js';
import { botao, criar, descreverResumo, mostrarSucesso } from './util.js';

const MOTIVOS = {
  inicio: 'Início do banco de dados',
  automatico: 'Automático',
  manual: 'Criado por você',
  'antes-de-excluir': 'Antes de excluir',
  'antes-de-restaurar': 'Antes de restaurar',
  'antes-de-importar': 'Antes de importar',
  'antes-de-juntar': 'Antes de juntar dados',
  'antes-de-sincronizar': 'Antes de sincronizar',
};

const formatarMomento = (data) => new Date(data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

// ---------- Backups ----------

function confirmarRestauracao(backup, painelDaLista) {
  abrirPainel({
    titulo: 'Restaurar este backup?',
    corpo: [
      criar('p', { textContent: `${formatarMomento(backup.data)}: ${descreverResumo(backup.resumo)}.` }),
      criar('p', {
        className: 'ajuda',
        textContent: 'Os dados atuais serão trocados pelos do backup. Antes, uma cópia deles será guardada '
          + 'nesta lista. Se houver uma conta conectada, a mudança também chegará aos outros aparelhos.',
      }),
    ],
    fechar: 'Cancelar',
    botoes: [{
      texto: 'Restaurar',
      classe: 'principal',
      acao: async () => {
        await chamar('restaurarBackup', backup.nome);
        painelDaLista.close();
        mostrarSucesso('Backup restaurado.');
      },
    }],
  });
}

async function abrirBackups() {
  const lista = criar('ul', { className: 'lista' });
  const { dialogo } = abrirPainel({
    titulo: 'Backups',
    largo: true,
    corpo: [
      criar('p', {
        className: 'ajuda',
        textContent: 'São criados automaticamente enquanto você usa o aplicativo e antes de excluir, importar, '
          + 'restaurar ou receber mudanças de outro aparelho. Eles ficam neste computador: para se proteger '
          + 'de um defeito no disco, exporte seus dados e guarde o arquivo em outro lugar.',
      }),
      lista,
    ],
    botoes: [{
      texto: 'Criar backup agora',
      classe: 'principal',
      acao: async () => {
        await chamar('criarBackup');
        await desenhar();
        return false;
      },
    }],
  });

  async function desenhar() {
    const backups = await chamar('listarBackups');
    lista.replaceChildren(...backups.map((backup) => criar('li', {},
      criar('div', {},
        criar('strong', { textContent: formatarMomento(backup.data) }),
        criar('small', {
          className: 'ajuda',
          textContent: `${MOTIVOS[backup.motivo] ?? backup.motivo} · `
            + (backup.resumo ? descreverResumo(backup.resumo) : 'não pode ser lido'),
        })),
      ...(backup.resumo ? [botao('Restaurar', () => confirmarRestauracao(backup, dialogo))] : []))));
    if (!backups.length) lista.append(criar('li', { textContent: 'Nenhum backup ainda.' }));
  }

  await desenhar().catch((erro) => mostrarErro(dialogo, erro.message));
}

// ---------- Exportação e importação ----------

async function exportar() {
  const caminho = await chamar('exportar');
  if (caminho) mostrarSucesso(`Dados exportados para ${caminho}`);
}

const MODOS_DE_IMPORTACAO = [
  ['manter', 'Juntar e manter os dados daqui', 'Se um item existir nos dois, vale o deste aplicativo.'],
  ['usar', 'Juntar e usar os dados do arquivo', 'Se um item existir nos dois, vale o do arquivo.'],
  ['substituir', 'Substituir tudo', 'O que não estiver no arquivo será excluído.'],
];

async function importar() {
  const escolha = await chamar('escolherImportacao');
  if (!escolha) return;

  const opcoes = MODOS_DE_IMPORTACAO.map(([valor, titulo, explicacao], indice) => criar('label', { className: 'escolha' },
    criar('input', { type: 'radio', name: 'modo', value: valor, checked: indice === 0 }),
    criar('span', {},
      criar('strong', { textContent: titulo }),
      criar('small', { className: 'ajuda', textContent: explicacao }))));

  const { dialogo } = abrirPainel({
    titulo: `Importar "${escolha.nome}"`,
    corpo: [
      criar('p', { textContent: `No arquivo: ${descreverResumo(escolha.importado)}.` }),
      criar('p', { textContent: `Neste aplicativo: ${descreverResumo(escolha.atual)}.` }),
      ...opcoes,
      criar('p', {
        className: 'ajuda',
        textContent: 'Os ajustes não mudam. Antes de importar, um backup dos dados atuais será criado.',
      }),
    ],
    fechar: 'Cancelar',
    botoes: [{
      texto: 'Importar',
      classe: 'principal',
      acao: async () => {
        await chamar('confirmarImportacao', dialogo.querySelector('[name="modo"]:checked').value);
        mostrarSucesso('Dados importados.');
      },
    }],
  });
}

/** Monta esta parte dos Ajustes. "tentar" executa uma ação e mostra o erro, se houver. */
export function desenharDados(area, estado, tentar) {
  area.replaceChildren(
    criar('h3', { textContent: 'Seus dados' }),
    criar('p', { className: 'ajuda caminho', textContent: `Os dados ficam em ${estado.pastaDeDados}` }),
    criar('p', { className: 'ajuda caminho', textContent: `Os backups ficam em ${estado.pastaDeBackups}` }),
    ...(estado.avisoDeBackup ? [criar('p', { className: 'erro', textContent: estado.avisoDeBackup })] : []),
    criar('div', { className: 'botoes' },
      botao('Backups e Restaurar', () => tentar(abrirBackups)),
      botao('Exportar', () => tentar(exportar)),
      botao('Importar', () => tentar(importar)),
      botao('Abrir pasta dos dados', () => tentar(() => chamar('abrirPasta', 'dados'))),
      botao('Abrir pasta dos backups', () => tentar(() => chamar('abrirPasta', 'backups')))),
  );
}

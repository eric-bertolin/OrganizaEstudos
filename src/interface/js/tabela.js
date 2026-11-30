// Área principal: mostra o arquivo aberto como uma tabela.

import { dialogoFileira, excluirFileira } from './dialogos.js';
import { caminhoDe, permiteGravacoes } from './estado.js';
import { botaoIcone, criar, formatarData, icone } from './util.js';

const area = document.getElementById('conteudo');

// Para criar uma nova coluna, acrescente-a aqui e também no formulário de
// fileira (index.html e dialogos.js).
const COLUNAS = [
  { titulo: 'Data', conteudo: (fileira) => formatarData(fileira.data) },
  { titulo: 'Aula', conteudo: (fileira) => String(fileira.aula) },
  { titulo: 'Presença', conteudo: (fileira) => etiquetaPresenca(fileira.presenca) },
  {
    titulo: 'Conteúdo abordado',
    classe: 'coluna-conteudo',
    textoLongo: true,
    conteudo: (fileira) => fileira.conteudo,
  },
  {
    titulo: 'Gravação',
    deGravacao: true,
    conteudo: (fileira) => textoGravacao(fileira.gravacao),
  },
  {
    titulo: 'Link da gravação',
    classe: 'coluna-link',
    textoLongo: true,
    deGravacao: true,
    conteudo: (fileira) => (fileira.gravacao ? link(fileira.linkGravacao) : ''),
  },
];

function etiquetaPresenca(presente) {
  return criar('span', {
    className: `etiqueta ${presente ? 'presente' : 'falta'}`,
    textContent: presente ? 'Presente' : 'Falta',
  });
}

function textoGravacao(gravacao) {
  if (gravacao === null) return ''; // criada quando a pasta não tinha gravações
  return gravacao ? 'S' : 'N';
}

function link(endereco) {
  // O JSON pode ter sido editado à mão: só endereços da web viram link clicável.
  if (!/^https?:\/\//i.test(endereco)) return endereco;
  return criar('a', { href: endereco, target: '_blank', rel: 'noopener noreferrer', textContent: endereco });
}

export function desenharConteudo(arquivo) {
  // Sem arquivo aberto, a tela fica vazia.
  if (!arquivo) {
    area.replaceChildren();
    return;
  }

  // Ao redesenhar o mesmo arquivo, mantém a posição da rolagem.
  const anterior = area.dataset.arquivo === arquivo.id ? area.querySelector('.tabela-area') : null;
  const { scrollTop = 0, scrollLeft = 0 } = anterior ?? {};
  area.dataset.arquivo = arquivo.id;

  const caminho = caminhoDe(arquivo);
  const titulo = criar('div', { className: 'arquivo-titulo' },
    criar('p', { textContent: caminho.map((pasta) => pasta.nome).join(' › ') }),
    criar('h2', { textContent: arquivo.nome }));
  titulo.style.setProperty('--cor-pasta', caminho.at(-1)?.cor ?? 'transparent');

  const adicionar = criar('button', {
    type: 'button',
    className: 'botao principal',
    onclick: () => dialogoFileira(arquivo),
  }, icone('mais'), 'Adicionar fileira');

  const tabela = criar('div', { className: 'tabela-area' }, desenharTabela(arquivo));
  area.replaceChildren(criar('header', { className: 'arquivo-topo' }, titulo, adicionar), tabela);
  tabela.scrollTo(scrollLeft, scrollTop);
}

function desenharTabela(arquivo) {
  const comGravacao = permiteGravacoes(arquivo.paiId);
  const colunas = COLUNAS.filter((coluna) => comGravacao || !coluna.deGravacao);

  const cabecalho = criar('tr', {},
    ...colunas.map((coluna) => criar('th', {
      scope: 'col',
      className: coluna.classe ?? '',
      textContent: coluna.titulo,
    })),
    criar('th', { scope: 'col', className: 'coluna-acoes', 'aria-label': 'Ações' }));

  const linhas = arquivo.fileiras.map((fileira) => criar('tr', {},
    ...colunas.map((coluna) => {
      const conteudo = coluna.conteudo(fileira);
      return criar('td', {}, coluna.textoLongo
        ? criar('div', { className: 'texto-longo' }, conteudo)
        : conteudo);
    }),
    criar('td', { className: 'coluna-acoes' },
      botaoIcone('editar', `Editar aula ${fileira.aula}`, () => dialogoFileira(arquivo, fileira)),
      botaoIcone('excluir', `Excluir aula ${fileira.aula}`, () => excluirFileira(arquivo, fileira)))));

  if (!linhas.length) {
    linhas.push(criar('tr', {}, criar('td', {
      colSpan: colunas.length + 1,
      className: 'tabela-vazia',
      textContent: 'Nenhuma fileira ainda.',
    })));
  }

  return criar('table', {}, criar('thead', {}, cabecalho), criar('tbody', {}, ...linhas));
}

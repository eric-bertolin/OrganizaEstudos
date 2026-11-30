// Aba lateral com as pastas e os arquivos.

import { dialogoArquivo, dialogoPasta, excluirItem } from './dialogos.js';
import { filhosDe } from './estado.js';
import { abrirMenu, fecharMenu } from './menu.js';
import { botaoIcone, criar, icone } from './util.js';

const area = document.getElementById('arvore');
const recolhidas = new Set();

/** aoSelecionar(id) é chamada quando o usuário abre um arquivo. */
export function desenharArvore(selecionadoId, aoSelecionar) {
  fecharMenu();
  // Redesenhar recria os botões; devolvemos o foco para quem usa o teclado.
  const focado = document.activeElement?.dataset.foco;
  area.replaceChildren(desenharLista(null, 0));
  if (focado) area.querySelector(`[data-foco="${CSS.escape(focado)}"]`)?.focus();

  function desenharLista(paiId, nivel) {
    return criar('ul', {}, ...filhosDe(paiId).map((item) => (
      item.tipo === 'pasta' ? desenharPasta(item, nivel) : desenharArquivo(item, nivel)
    )));
  }

  function desenharPasta(pasta, nivel) {
    const aberta = !recolhidas.has(pasta.id);
    const expandir = () => {
      recolhidas.delete(pasta.id);
      desenharArvore(selecionadoId, aoSelecionar);
    };

    const iconePasta = icone('pasta');
    iconePasta.style.color = pasta.cor;
    const nome = criar('button', {
      type: 'button',
      className: 'no-nome',
      title: pasta.nome,
      'aria-expanded': String(aberta),
      onclick: () => {
        if (!aberta) return expandir();
        recolhidas.add(pasta.id);
        desenharArvore(selecionadoId, aoSelecionar);
      },
    }, icone('seta', 'seta'), iconePasta, criar('span', { textContent: pasta.nome }));
    nome.dataset.foco = pasta.id;

    const adicionar = botaoIcone('mais', `Adicionar em ${pasta.nome}`, () => abrirMenu(adicionar, [
      {
        texto: 'Nova subpasta',
        icone: 'pasta',
        acao: () => dialogoPasta({ paiId: pasta.id, aoCriar: expandir }),
      },
      {
        texto: 'Novo arquivo',
        icone: 'arquivo',
        acao: () => dialogoArquivo({
          paiId: pasta.id,
          aoCriar: (novo) => {
            recolhidas.delete(pasta.id);
            aoSelecionar(novo.id);
          },
        }),
      },
    ]));

    const opcoes = botaoIcone('opcoes', `Opções de ${pasta.nome}`, () => abrirMenu(opcoes, [
      { texto: 'Editar', icone: 'editar', acao: () => dialogoPasta({ pasta }) },
      { texto: 'Excluir', icone: 'excluir', perigoso: true, acao: () => excluirItem(pasta) },
    ]));

    const linha = criar('div', { className: 'no' }, nome, adicionar, opcoes);
    linha.style.setProperty('--nivel', nivel);
    return criar('li', {}, linha, ...(aberta ? [desenharLista(pasta.id, nivel + 1)] : []));
  }

  function desenharArquivo(arquivo, nivel) {
    const selecionado = arquivo.id === selecionadoId;
    const nome = criar('button', {
      type: 'button',
      className: 'no-nome',
      title: arquivo.nome,
      onclick: () => aoSelecionar(arquivo.id),
    }, icone('arquivo'), criar('span', { textContent: arquivo.nome }));
    nome.dataset.foco = arquivo.id;
    if (selecionado) nome.setAttribute('aria-current', 'page');

    const opcoes = botaoIcone('opcoes', `Opções de ${arquivo.nome}`, () => abrirMenu(opcoes, [
      { texto: 'Renomear', icone: 'editar', acao: () => dialogoArquivo({ arquivo }) },
      { texto: 'Excluir', icone: 'excluir', perigoso: true, acao: () => excluirItem(arquivo) },
    ]));

    const linha = criar('div', {
      className: `no no-arquivo${selecionado ? ' selecionado' : ''}`,
    }, nome, opcoes);
    linha.style.setProperty('--nivel', nivel);
    return criar('li', {}, linha);
  }
}

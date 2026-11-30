// Ponto de partida da interface: liga os dados às partes da tela.

import { acompanharJanela } from './api.js';
import { desenharArvore } from './arvore.js';
import { dialogoAjustes, dialogoPasta } from './dialogos.js';
import { aoMudar, buscarItem, estaSalvando, obterDados, recarregar } from './estado.js';
import { desenharConteudo } from './tabela.js';
import { mostrarAviso } from './util.js';

let selecionadoId = null;

function selecionar(id) {
  selecionadoId = id;
  desenhar();
}

function desenhar() {
  const arquivo = buscarItem(selecionadoId);
  if (!arquivo) selecionadoId = null; // nenhum arquivo aberto, ou ele foi excluído
  document.documentElement.dataset.tema = obterDados().configuracoes.temaEscuro ? 'escuro' : 'claro';
  desenharArvore(selecionadoId, selecionar);
  desenharConteudo(arquivo);
}

aoMudar(desenhar);
acompanharJanela();

// Pede confirmação se a janela for fechada no meio de uma gravação.
addEventListener('beforeunload', (evento) => {
  if (estaSalvando()) evento.preventDefault();
});

try {
  await recarregar();
  document.getElementById('nova-pasta').onclick = () => dialogoPasta({});
  document.getElementById('abrir-ajustes').onclick = dialogoAjustes;

  // Ao voltar para esta janela, mostra o que foi alterado em outra.
  addEventListener('focus', () => {
    if (document.querySelector('dialog[open]')) return;
    recarregar().catch((erro) => mostrarAviso(erro.message));
  });
} catch (erro) {
  mostrarAviso(erro.message);
}

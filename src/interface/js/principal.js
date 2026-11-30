// Ponto de partida da interface: liga os dados às partes da tela.

import { aoMudarNoPrograma, chamar } from './api.js';
import { desenharArvore } from './arvore.js';
import { desenharConta, desenharSituacao } from './conta.js';
import { desenharDados } from './dados.js';
import { dialogoAjustes, dialogoPasta } from './dialogos.js';
import { aoMudar, buscarItem, estaSalvando, obterDados, recarregar } from './estado.js';
import { mostrarErro, temTextoNaoSalvo } from './formulario.js';
import { desenharConteudo } from './tabela.js';
import { mostrarAviso } from './util.js';

const ajustes = document.getElementById('dialogo-ajustes');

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

/** Executa uma ação dos Ajustes e mostra nele o erro, se houver. */
async function tentar(acao) {
  mostrarErro(ajustes, '');
  try {
    await acao();
  } catch (erro) {
    mostrarErro(ajustes, erro.message);
  }
}

async function atualizarEstado() {
  const estado = await chamar('estado');
  desenharDados(document.getElementById('ajustes-dados'), estado, tentar);
  desenharConta(document.getElementById('ajustes-conta'), estado, tentar);
  desenharSituacao(estado, dialogoAjustes);
}

const atualizarTudo = () => Promise.all([recarregar(), atualizarEstado()])
  .catch((erro) => mostrarAviso(erro.message));

aoMudar(desenhar);

// Pede confirmação se a janela for fechada com algo não salvo.
addEventListener('beforeunload', (evento) => {
  if (estaSalvando() || temTextoNaoSalvo()) evento.preventDefault();
});

await atualizarTudo();
if (obterDados()) {
  document.getElementById('nova-pasta').onclick = () => dialogoPasta({});
  document.getElementById('abrir-ajustes').onclick = dialogoAjustes;
  aoMudarNoPrograma(atualizarTudo);
}

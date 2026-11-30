// Comportamento comum das janelas de diálogo.

import { criar } from './util.js';

export function mostrarErro(dialogo, mensagem) {
  const erro = dialogo.querySelector('.erro');
  erro.textContent = mensagem;
  erro.hidden = !mensagem;
}

/** Informa qual campo falta preencher ou está errado. */
function validarCampos(formulario) {
  for (const campo of formulario.elements) {
    if (!campo.willValidate || campo.validity.valid) continue;
    const rotulo = campo.closest('fieldset')?.querySelector('legend')
      ?? campo.closest('label').querySelector('span');
    const nome = rotulo.textContent;
    campo.focus();

    const { badInput, valueMissing } = campo.validity;
    if (valueMissing && !badInput) throw new Error(`Preencha o campo "${nome}".`);
    if (campo.type === 'number') {
      throw new Error(`O campo "${nome}" deve ser um número inteiro de ${campo.min} a ${campo.max}.`);
    }
    throw new Error(`O valor do campo "${nome}" não é válido.`);
  }
}

// ---------- Formulários ----------

const valoresDe = (formulario) => JSON.stringify([...new FormData(formulario)]);

let haTextoNaoSalvo = () => false;

/** Há um formulário aberto com algo digitado e não salvo? */
export const temTextoNaoSalvo = () => haTextoNaoSalvo();

/**
 * Abre um diálogo do index.html e só o fecha depois que "aoSalvar" terminar
 * sem erro. Com "proteger", pede confirmação antes de descartar o que foi digitado.
 */
export function abrir(dialogo, aoSalvar, { proteger = false } = {}) {
  const formulario = dialogo.querySelector('form');
  const botaoSalvar = formulario.querySelector('[type="submit"]');
  const acoes = formulario.querySelector('.acoes');
  const iniciais = valoresDe(formulario);
  let salvando = false;

  const mudou = () => proteger && valoresDe(formulario) !== iniciais;
  haTextoNaoSalvo = () => dialogo.open && mudou();

  formulario.querySelector('.descartar')?.remove();
  acoes.hidden = false;
  mostrarErro(dialogo, '');

  const pedirConfirmacao = () => {
    if (formulario.querySelector('.descartar')) return;
    const voltar = () => {
      confirmacao.remove();
      acoes.hidden = false;
    };
    const continuar = criar('button', {
      type: 'button', className: 'botao', textContent: 'Continuar editando', onclick: voltar,
    });
    const confirmacao = criar('div', { className: 'descartar', role: 'alert' },
      criar('p', { textContent: 'Descartar o que você digitou?' }),
      criar('div', { className: 'acoes' }, continuar, criar('button', {
        type: 'button', className: 'botao perigo', textContent: 'Descartar', onclick: () => dialogo.close(),
      })));
    acoes.hidden = true;
    formulario.append(confirmacao);
    continuar.focus();
  };

  const tentarFechar = () => {
    if (salvando) return;
    if (mudou()) pedirConfirmacao();
    else dialogo.close();
  };
  dialogo.querySelector('[data-cancelar]').onclick = tentarFechar;
  dialogo.oncancel = (evento) => {
    if (evento.target !== dialogo) return;
    evento.preventDefault();
    tentarFechar();
  };
  // O navegador pode ignorar o bloqueio do segundo Esc seguido; por isso, ele é tratado antes.
  dialogo.onkeydown = (evento) => {
    if (evento.key !== 'Escape') return;
    evento.preventDefault();
    tentarFechar();
  };

  formulario.onsubmit = async (evento) => {
    evento.preventDefault();
    if (salvando || !aoSalvar || acoes.hidden) return;
    salvando = true;
    botaoSalvar.disabled = true;
    mostrarErro(dialogo, '');
    try {
      validarCampos(formulario);
      await aoSalvar();
      dialogo.close();
    } catch (erro) {
      mostrarErro(dialogo, erro.message);
    } finally {
      salvando = false;
      botaoSalvar.disabled = false;
    }
  };

  dialogo.showModal();
}

// ---------- Painéis ----------

/**
 * Abre um diálogo criado na hora, inclusive por cima de outro.
 * botoes: [{ texto, classe, acao }]. O painel fecha quando a ação termina,
 * a não ser que ela devolva false. Erros aparecem no próprio painel.
 */
export function abrirPainel({ titulo, corpo = [], botoes = [], fechar = 'Fechar', largo = false, aoFechar }) {
  const erro = criar('p', { className: 'erro', role: 'alert', hidden: true });
  const acoes = criar('div', { className: 'acoes' });
  const dialogo = criar('dialog', { className: largo ? 'largo' : '', 'aria-label': titulo },
    criar('form', { onsubmit: (evento) => evento.preventDefault() },
      criar('h2', { textContent: titulo }), ...corpo, erro, acoes));
  let ocupado = false;

  async function executar(acao) {
    if (ocupado) return;
    ocupado = true;
    const ativos = [...dialogo.querySelectorAll('button, input')].filter((campo) => !campo.disabled);
    ativos.forEach((campo) => { campo.disabled = true; });
    mostrarErro(dialogo, '');
    try {
      if (await acao() !== false) dialogo.close();
    } catch (falha) {
      mostrarErro(dialogo, falha.message);
    } finally {
      ocupado = false;
      ativos.forEach((campo) => { campo.disabled = false; });
    }
  }

  acoes.append(
    criar('button', { type: 'button', className: 'botao', textContent: fechar, onclick: () => dialogo.close() }),
    ...botoes.map(({ texto, classe = '', acao }) => criar('button', {
      type: 'button', className: `botao ${classe}`, textContent: texto, onclick: () => executar(acao),
    })),
  );
  dialogo.oncancel = (evento) => { if (ocupado) evento.preventDefault(); };
  dialogo.onclose = () => {
    dialogo.remove();
    aoFechar?.();
  };
  document.body.append(dialogo);
  dialogo.showModal();
  return { dialogo, executar };
}

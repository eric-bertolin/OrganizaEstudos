// Menu suspenso dos botões "+" e "⋮".

import { criar, icone } from './util.js';

const menu = document.getElementById('menu');
let botaoDeOrigem = null;

/** opcoes: [{ texto, icone, perigoso, acao }] */
export function abrirMenu(botao, opcoes) {
  const jaAberto = botao === botaoDeOrigem;
  fecharMenu();
  if (jaAberto) return;

  botaoDeOrigem = botao;
  menu.replaceChildren(...opcoes.map((opcao) => criar('button', {
    type: 'button',
    role: 'menuitem',
    className: opcao.perigoso ? 'perigoso' : '',
    onclick: () => { fecharMenu(); opcao.acao(); },
  }, icone(opcao.icone), opcao.texto)));
  menu.hidden = false;

  // Mantém o menu inteiro dentro da janela.
  const area = botao.getBoundingClientRect();
  const x = Math.min(area.left, innerWidth - menu.offsetWidth - 8);
  const cabeAbaixo = area.bottom + menu.offsetHeight + 8 < innerHeight;
  const y = cabeAbaixo ? area.bottom + 4 : Math.max(8, area.top - menu.offsetHeight - 4);
  menu.style.left = `${x}px`;
  menu.style.top = `${y}px`;
  menu.firstElementChild.focus();
}

export function fecharMenu() {
  menu.hidden = true;
  botaoDeOrigem = null;
}

addEventListener('pointerdown', (evento) => {
  if (!menu.contains(evento.target) && !botaoDeOrigem?.contains(evento.target)) fecharMenu();
});
addEventListener('resize', fecharMenu);
document.getElementById('arvore').addEventListener('scroll', fecharMenu);

menu.addEventListener('keydown', (evento) => {
  const botoes = [...menu.children];
  const atual = botoes.indexOf(document.activeElement);
  if (evento.key === 'Escape') {
    const origem = botaoDeOrigem;
    fecharMenu();
    origem?.focus();
  } else if (evento.key === 'ArrowDown') {
    botoes[(atual + 1) % botoes.length].focus();
  } else if (evento.key === 'ArrowUp') {
    botoes[(atual - 1 + botoes.length) % botoes.length].focus();
  } else {
    return;
  }
  evento.preventDefault();
});

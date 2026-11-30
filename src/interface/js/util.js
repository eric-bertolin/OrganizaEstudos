// Pequenas funções usadas por toda a interface.

/**
 * Cria um elemento HTML. Textos entram sempre como texto puro, nunca como HTML,
 * então nada que o usuário digite pode ser executado como código.
 */
export function criar(tag, propriedades = {}, ...filhos) {
  const elemento = document.createElement(tag);
  for (const [nome, valor] of Object.entries(propriedades)) {
    if (nome in elemento) elemento[nome] = valor;
    else elemento.setAttribute(nome, valor);
  }
  elemento.append(...filhos);
  return elemento;
}

/** Os desenhos ficam no início do index.html. */
export function icone(nome, classe = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `icone ${classe}`);
  svg.setAttribute('aria-hidden', 'true');
  const uso = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  uso.setAttribute('href', `#i-${nome}`);
  svg.append(uso);
  return svg;
}

export function botaoIcone(nomeIcone, descricao, aoClicar) {
  return criar('button', {
    type: 'button',
    className: 'botao-icone',
    title: descricao,
    'aria-label': descricao,
    onclick: aoClicar,
  }, icone(nomeIcone));
}

/** "2026-03-09" → "09/03/2026" */
export function formatarData(data) {
  return (data || '').split('-').reverse().join('/');
}

/** Completa e valida um link. Devolve null se ele não for um endereço da web. */
export function normalizarLink(texto) {
  const valor = texto.trim();
  if (!valor) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(valor) ? valor : `https://${valor}`);
    return url.hostname.includes('.') || url.hostname === 'localhost' ? url.href : null;
  } catch {
    return null;
  }
}

let temporizador;

export function mostrarAviso(mensagem) {
  const aviso = document.getElementById('aviso');
  aviso.textContent = mensagem;
  aviso.hidden = false;
  clearTimeout(temporizador);
  temporizador = setTimeout(() => { aviso.hidden = true; }, 8000);
}

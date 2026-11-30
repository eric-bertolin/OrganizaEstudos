// Regras da tela que protegem edições feitas durante uma sincronização.

import assert from 'node:assert/strict';
import test from 'node:test';

// O estado.js conversa com o programa; aqui isso não é necessário.
globalThis.window = { organizaEstudos: {} };
const { aplicarEdicao, ErroDeEdicao } = await import('../src/interface/js/estado.js');

const original = () => ({ aula: 1, conteudo: 'Original', gravacao: true, linkGravacao: 'https://a.com/' });

test('salva só os campos mudados e preserva o que veio de outro aparelho', () => {
  const atual = { ...original(), aula: 7 };
  aplicarEdicao(atual, original(), { ...original(), conteudo: 'Meu texto' });
  assert.deepEqual(atual, { ...original(), aula: 7, conteudo: 'Meu texto' });
});

test('mesmo campo mudado nos dois: avisa, e só substitui a versão que foi avisada', () => {
  const valores = { ...original(), conteudo: 'Meu texto' };
  const atual = { ...original(), conteudo: 'De outro aparelho' };
  let erro;
  assert.throws(() => aplicarEdicao(atual, original(), valores), (lancado) => {
    erro = lancado;
    return lancado instanceof ErroDeEdicao;
  });
  assert.equal(atual.conteudo, 'De outro aparelho');

  // Mudou mais uma vez depois do aviso: precisa avisar de novo.
  const maisNovo = { ...atual, conteudo: 'Outra mudança' };
  assert.throws(() => aplicarEdicao(maisNovo, original(), valores, erro.atual), ErroDeEdicao);

  aplicarEdicao(atual, original(), valores, erro.atual);
  assert.equal(atual.conteudo, 'Meu texto');
});

test('gravação e link contam como um campo só', () => {
  const atual = { ...original(), linkGravacao: 'https://novo.com/' };
  const valores = { ...original(), gravacao: false, linkGravacao: '' };
  assert.throws(() => aplicarEdicao(atual, original(), valores), ErroDeEdicao);
});

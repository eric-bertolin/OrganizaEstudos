// Histórico e junção entre aparelhos, sem usar nenhuma nuvem.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { comparar, loteValido, materializar, selecionarProntos } from '../src/nucleo/historico.js';
import {
  arquivo, banco, CONTA, criarAparelho, editar, fileira, fileiraDe, item, pasta, pastaTemporaria,
  repositorioEm, trocarLotes,
} from './apoio/ambiente.js';

const inicial = () => banco(pasta('p'), arquivo('a', 'p', [fileira('f1', 1), fileira('f2', 2)]));

/** Windows e Mac já sincronizados com os mesmos dados. */
function criarPar(t, conteudo = inicial()) {
  const windows = criarAparelho(t, 'Windows', { conteudo });
  const mac = criarAparelho(t, 'Mac');
  trocarLotes(windows, mac);
  assert.deepEqual(mac.conteudo, windows.conteudo);
  return [windows, mac];
}

function conferirIguais(...aparelhos) {
  const [primeiro, ...outros] = aparelhos;
  for (const outro of outros) {
    assert.deepEqual(outro.conteudo, primeiro.conteudo);
    assert.deepEqual(outro.listarConflitos(), primeiro.listarConflitos());
  }
}

test('edições em itens e campos diferentes são combinadas', (t) => {
  const [windows, mac] = criarPar(t);
  editar(windows, (dados, buscar) => {
    buscar('a').fileiras[0].conteudo = 'Texto do Windows';
    buscar('a').fileiras.push(fileira('f3', 3));
  });
  editar(mac, (dados, buscar) => {
    buscar('a').fileiras[0].presenca = false;
    buscar('p').nome = 'Nome do Mac';
  });
  trocarLotes(windows, mac);

  conferirIguais(windows, mac);
  assert.equal(windows.listarConflitos().length, 0);
  assert.equal(fileiraDe(mac, 'a', 'f1').conteudo, 'Texto do Windows');
  assert.equal(fileiraDe(windows, 'a', 'f1').presenca, false);
  assert.equal(item(windows, 'p').nome, 'Nome do Mac');
  assert.ok(fileiraDe(mac, 'a', 'f3'));
});

for (const escolhida of [0, 1]) {
  test(`mesmo campo editado nos dois: guarda as duas versões e aceita a opção ${escolhida}`, (t) => {
    const [windows, mac] = criarPar(t);
    editar(windows, (dados, buscar) => { buscar('a').fileiras[0].conteudo = 'Windows'; });
    editar(mac, (dados, buscar) => { buscar('a').fileiras[0].conteudo = 'Mac'; });
    trocarLotes(windows, mac);

    conferirIguais(windows, mac);
    const [conflito] = windows.listarConflitos();
    assert.deepEqual(conflito.opcoes.map(({ valor }) => valor).sort(), ['Mac', 'Windows']);
    assert.equal(conflito.local, 'Arquivo a, aula 1');

    windows.resolver(conflito.id, escolhida);
    trocarLotes(windows, mac);
    conferirIguais(windows, mac);
    assert.equal(mac.listarConflitos().length, 0);
    assert.equal(fileiraDe(mac, 'a', 'f1').conteudo, conflito.opcoes[escolhida].valor);
  });
}

test('a mesma edição nos dois aparelhos não é conflito', (t) => {
  const [windows, mac] = criarPar(t);
  for (const aparelho of [windows, mac]) editar(aparelho, (dados, buscar) => { buscar('p').nome = 'Igual'; });
  trocarLotes(windows, mac);
  conferirIguais(windows, mac);
  assert.equal(windows.listarConflitos().length, 0);
});

test('gravação e link nunca se misturam', (t) => {
  const com = { gravacao: true, linkGravacao: 'https://exemplo.com/1' };
  const [windows, mac] = criarPar(t, banco(pasta('p'), arquivo('a', 'p', [fileira('f1', 1, com)])));
  editar(windows, (dados, buscar) => Object.assign(buscar('a').fileiras[0], { gravacao: false, linkGravacao: '' }));
  editar(mac, (dados, buscar) => { buscar('a').fileiras[0].linkGravacao = 'https://exemplo.com/2'; });
  trocarLotes(windows, mac);
  conferirIguais(windows, mac);
  const { gravacao, linkGravacao } = fileiraDe(windows, 'a', 'f1');
  assert.equal(gravacao, linkGravacao !== '');
  assert.equal(windows.listarConflitos().length, 1);
});

test('exclusão chega ao outro aparelho, e um aparelho desatualizado não a desfaz', (t) => {
  const [windows, mac] = criarPar(t);
  editar(windows, (dados, buscar) => { buscar('a').fileiras.shift(); });
  editar(mac, (dados, buscar) => { buscar('p').nome = 'Outro assunto'; });
  trocarLotes(windows, mac);
  trocarLotes(windows, mac);
  conferirIguais(windows, mac);
  assert.equal(fileiraDe(mac, 'a', 'f1'), undefined);
  assert.equal(windows.listarConflitos().length, 0);
});

for (const escolha of ['manter', 'excluir']) {
  test(`fileira excluída em um e editada no outro é mantida, e depois: ${escolha}`, (t) => {
    const [windows, mac] = criarPar(t);
    editar(windows, (dados, buscar) => { buscar('a').fileiras.shift(); });
    editar(mac, (dados, buscar) => { buscar('a').fileiras[0].conteudo = 'Editada no Mac'; });
    trocarLotes(windows, mac);

    conferirIguais(windows, mac);
    assert.equal(fileiraDe(windows, 'a', 'f1').conteudo, 'Editada no Mac');
    const [conflito] = windows.listarConflitos();
    assert.equal(conflito.tipo, 'exclusao');

    windows.resolver(conflito.id, escolha);
    trocarLotes(windows, mac);
    conferirIguais(windows, mac);
    assert.equal(mac.listarConflitos().length, 0);
    assert.equal(Boolean(fileiraDe(mac, 'a', 'f1')), escolha === 'manter');
  });

  test(`pasta excluída enquanto o outro cria algo nela volta inteira, e depois: ${escolha}`, (t) => {
    const [windows, mac] = criarPar(t);
    editar(mac, (dados, buscar) => { buscar('a').fileiras.push(fileira('nova', 3)); });
    const decisao = { acao: 'aplicar' };
    editar(windows, (dados) => { dados.itens = []; });
    trocarLotes(windows, mac);

    conferirIguais(windows, mac);
    assert.deepEqual(item(windows, 'a').fileiras.map(({ id }) => id), ['f1', 'f2', 'nova']);
    assert.equal(windows.listarConflitos().length, 1);
    assert.equal(windows.listarConflitos()[0].local, 'Pasta p');

    mac.resolver(windows.listarConflitos()[0].id, escolha);
    const [resultado] = trocarLotes(windows, mac);
    if (escolha === 'excluir') {
      // São 5 itens, ou seja, tudo: o outro aparelho precisa confirmar.
      decisao.codigo = resultado.exclusoes.codigo;
      windows.integrar(structuredClone(mac.sincronizacao.lotes)
        .filter(({ dispositivo }) => dispositivo !== windows.sincronizacao.dispositivo), decisao);
    }
    conferirIguais(windows, mac);
    assert.equal(windows.listarConflitos().length, 0);
    assert.equal(windows.conteudo.itens.length, escolha === 'manter' ? 2 : 0);
  });
}

test('os dois excluem a mesma pasta: não há conflito', (t) => {
  const conteudo = banco(...inicial().itens, pasta('q'), ...['x', 'y', 'z'].map((id) => pasta(id)));
  const [windows, mac] = criarPar(t, conteudo);
  for (const aparelho of [windows, mac]) {
    editar(aparelho, (dados) => { dados.itens = dados.itens.filter(({ id }) => id !== 'q'); });
  }
  trocarLotes(windows, mac);
  conferirIguais(windows, mac);
  assert.equal(windows.listarConflitos().length, 0);
  assert.equal(item(windows, 'q'), undefined);
});

test('aulas com o mesmo número são mantidas, com aviso e sem renumerar', (t) => {
  const [windows, mac] = criarPar(t);
  editar(windows, (dados, buscar) => { buscar('a').fileiras.push(fileira('w', 3)); });
  editar(mac, (dados, buscar) => { buscar('a').fileiras.push(fileira('m', 3)); });
  trocarLotes(windows, mac);
  conferirIguais(windows, mac);
  assert.deepEqual(item(windows, 'a').fileiras.map(({ aula }) => aula), [1, 2, 3, 3]);
  assert.match(windows.sincronizacao.avisos[0], /mais de uma aula 3/);
});

test('muitas exclusões esperam confirmação, e o código só vale para o que foi mostrado', (t) => {
  const aulas = Array.from({ length: 12 }, (_, i) => fileira(`f${i}`, i + 1));
  const [windows, mac] = criarPar(t, banco(pasta('p'), arquivo('a', 'p', aulas)));
  editar(windows, (dados) => { dados.itens = []; });
  const recebidos = () => structuredClone(windows.sincronizacao.lotes);

  const { exclusoes } = mac.integrar(recebidos());
  assert.equal(exclusoes.quantidade, 14);
  assert.equal(mac.conteudo.itens.length, 2);

  assert.ok(mac.integrar(recebidos(), { codigo: 'outro', acao: 'aplicar' }).exclusoes);
  assert.equal(mac.conteudo.itens.length, 2);

  mac.integrar(recebidos(), { codigo: exclusoes.codigo, acao: 'manter' });
  assert.equal(item(mac, 'a').fileiras.length, 12);
  trocarLotes(windows, mac);
  conferirIguais(windows, mac);
  assert.equal(item(windows, 'a').fileiras.length, 12);
});

test('o tema fica em cada aparelho, e a numeração automática é sincronizada', (t) => {
  const [windows, mac] = criarPar(t);
  editar(windows, (dados) => Object.assign(dados.configuracoes, { temaEscuro: true, aulaAutomatica: true }));
  trocarLotes(windows, mac);
  assert.deepEqual(mac.conteudo.configuracoes, { temaEscuro: false, aulaAutomatica: true });
  assert.equal(windows.conteudo.configuracoes.temaEscuro, true);
});

test('restaurar um backup vira edição e chega ao outro aparelho', (t) => {
  const [windows, mac] = criarPar(t);
  const backup = windows.criarBackup();
  editar(windows, (dados, buscar) => { buscar('a').fileiras.shift(); });
  trocarLotes(windows, mac);
  assert.equal(fileiraDe(mac, 'a', 'f1'), undefined);
  windows.restaurarBackup(backup);
  trocarLotes(windows, mac);
  conferirIguais(windows, mac);
  assert.ok(fileiraDe(mac, 'a', 'f1'));
});

test('lotes fora de ordem esperam pelos que faltam', (t) => {
  const [windows, mac] = criarPar(t);
  for (const nome of ['Um', 'Dois']) editar(windows, (dados, buscar) => { buscar('p').nome = nome; });
  const lotes = structuredClone(windows.sincronizacao.lotes);
  assert.deepEqual(mac.integrar([lotes.at(-1)]), { recebidos: 0, aguardando: 1 });
  assert.equal(item(mac, 'p').nome, 'Pasta p');
  mac.integrar(lotes);
  assert.equal(item(mac, 'p').nome, 'Dois');
});

test('receber o mesmo lote outra vez não muda nada; um conteúdo diferente é recusado', (t) => {
  const [windows, mac] = criarPar(t);
  const lotes = structuredClone(windows.sincronizacao.lotes);
  assert.equal(mac.integrar(lotes).recebidos, 0);
  lotes[0].aparelho = 'Adulterado';
  assert.throws(() => mac.integrar(lotes), { codigo: 'historico-divergente' });
});

test('edição manual do dados.json com o aplicativo fechado também é sincronizada', (t) => {
  const [windows, mac] = criarPar(t);
  const caminho = path.join(windows.base, 'dados', 'dados.json');
  const documento = JSON.parse(fs.readFileSync(caminho, 'utf8'));
  documento.itens.find(({ id }) => id === 'p').nome = 'Editada à mão';
  fs.writeFileSync(caminho, JSON.stringify(documento));

  const reaberto = repositorioEm(windows.base, { aparelho: 'Windows' });
  assert.equal(reaberto.abrir().situacao, 'aberto');
  trocarLotes(reaberto, mac);
  assert.equal(item(mac, 'p').nome, 'Editada à mão');
});

test('pasta copiada para outro computador ganha uma identidade nova', (t) => {
  const [windows, mac] = criarPar(t);
  const base = pastaTemporaria(t);
  fs.cpSync(windows.base, base, { recursive: true });
  const copia = repositorioEm(base, { aparelho: 'Cópia', computador: 'outro-pc' });
  copia.abrir();
  assert.notEqual(copia.sincronizacao.dispositivo, windows.sincronizacao.dispositivo);

  editar(windows, (dados, buscar) => { buscar('p').nome = 'Do original'; });
  editar(copia, (dados, buscar) => { buscar('a').nome = 'Da cópia'; });
  trocarLotes(windows, mac, copia);
  conferirIguais(windows, mac, copia);
  assert.equal(item(mac, 'p').nome, 'Do original');
  assert.equal(item(mac, 'a').nome, 'Da cópia');
});

test('backup antigo restaurado por fora não apaga nem confunde o que já foi enviado', (t) => {
  const [windows, mac] = criarPar(t);
  windows.confirmarEnvio(windows.sincronizacao.dispositivo, 1);
  const antigo = pastaTemporaria(t);
  fs.cpSync(windows.base, antigo, { recursive: true });

  editar(windows, (dados, buscar) => { buscar('p').nome = 'Já enviado'; });
  const nuvem = structuredClone(windows.sincronizacao.lotes);
  mac.integrar(nuvem);

  const restaurado = repositorioEm(antigo, { aparelho: 'Windows' });
  restaurado.abrir();
  editar(restaurado, (dados, buscar) => { buscar('a').nome = 'Feito depois'; });
  restaurado.integrar([...nuvem, ...structuredClone(mac.sincronizacao.lotes)]);
  assert.equal(item(restaurado, 'p').nome, 'Já enviado');
  assert.equal(item(restaurado, 'a').nome, 'Feito depois');
  assert.equal(restaurado.pendentes().length, 1);

  mac.integrar(structuredClone(restaurado.sincronizacao.lotes));
  conferirIguais(restaurado, mac);
});

test('juntar dados independentes guarda as diferenças como conflito', (t) => {
  const conta = criarAparelho(t, 'Conta', { conteudo: inicial() });
  const local = banco(pasta('p', null, { nome: 'Nome local' }), pasta('so-local'));
  conta.juntarIndependente(local);
  assert.ok(item(conta, 'so-local'));
  assert.ok(item(conta, 'a'));
  const [conflito] = conta.listarConflitos();
  assert.deepEqual(conflito.opcoes.map(({ valor }) => valor).sort(), ['Nome local', 'Pasta p']);
});

test('alterações malformadas são recusadas', (t) => {
  const [windows] = criarPar(t);
  const [lote] = windows.sincronizacao.lotes;
  assert.ok(loteValido(lote));
  const com = (alteracao) => ({ ...lote, alteracoes: [alteracao] });
  assert.ok(!loteValido(com({ e: 'item/../x', c: 'nome', v: 'x' })));
  assert.ok(!loteValido(com({ e: 'item/p', c: '__proto__', v: 'x' })));
  assert.ok(!loteValido(com({ e: 'item/p', c: 'nome', v: 5 })));
  assert.ok(!loteValido({ ...lote, n: 5 }));
  assert.ok(!loteValido({ ...lote, vetor: { qualquer: 1 } }));
});

// ---------- Sorteio ----------

function criarSorteio(semente) {
  let estado = semente;
  const sortear = (limite) => {
    estado = (Math.imul(estado, 1664525) + 1013904223) >>> 0;
    return Math.floor((estado / 2 ** 32) * limite);
  };
  sortear.de = (lista) => lista[sortear(lista.length)];
  return sortear;
}

let contador = 0;

function edicaoSorteada(dados, sortear) {
  const pastas = dados.itens.filter(({ tipo }) => tipo === 'pasta');
  const arquivos = dados.itens.filter(({ tipo }) => tipo === 'arquivo');
  const id = `n${++contador}`;
  const tabela = arquivos.length ? sortear.de(arquivos) : null;
  switch (sortear(7)) {
    case 0: dados.itens.push(pasta(id, pastas.length && sortear(2) ? sortear.de(pastas).id : null)); break;
    case 1: if (pastas.length) dados.itens.push(arquivo(id, sortear.de(pastas).id)); break;
    case 2: case 3: tabela?.fileiras.push(fileira(id, sortear(9) + 1)); break;
    case 4: if (tabela?.fileiras.length) sortear.de(tabela.fileiras).conteudo = `texto ${sortear(5)}`; break;
    case 5: if (tabela?.fileiras.length) tabela.fileiras.splice(sortear(tabela.fileiras.length), 1); break;
    default: {
      if (!dados.itens.length) break;
      const ids = new Set([sortear.de(dados.itens).id]);
      for (const atual of ids) for (const filho of dados.itens) if (filho.paiId === atual) ids.add(filho.id);
      if (sortear(3)) dados.itens.find((atual) => ids.has(atual.id)).nome = `nome ${sortear(5)}`;
      else dados.itens = dados.itens.filter((atual) => !ids.has(atual.id));
    }
  }
}

/** Integra confirmando exclusões em massa, que aqui fazem parte do sorteio. */
function integrarTudo(repositorio, lotes) {
  const resultado = repositorio.integrar(lotes);
  if (resultado.exclusoes) repositorio.integrar(lotes, { codigo: resultado.exclusoes.codigo, acao: 'aplicar' });
}

test('sorteio: 40 rodadas com 3 aparelhos sempre terminam iguais, sem perder edições simultâneas', (t) => {
  for (let semente = 1; semente <= 40; semente++) {
    const sortear = criarSorteio(semente);
    const aparelhos = ['Windows', 'Mac', 'Notebook'].map((nome) => criarAparelho(t, nome, {
      conteudo: nome === 'Windows' ? inicial() : undefined,
    }));

    for (let passo = 0; passo < 30; passo++) {
      const aparelho = sortear.de(aparelhos);
      if (sortear(4)) {
        editar(aparelho, (dados) => edicaoSorteada(dados, sortear));
        continue;
      }
      // Recebe os lotes de outro aparelho, embaralhados e às vezes incompletos.
      const origem = sortear.de(aparelhos.filter((outro) => outro !== aparelho));
      const lotes = structuredClone(origem.sincronizacao.lotes)
        .filter(() => sortear(5) > 0)
        .sort(() => sortear(3) - 1);
      integrarTudo(aparelho, lotes);
    }

    const todos = () => structuredClone(aparelhos.flatMap((aparelho) => aparelho.sincronizacao.lotes));
    for (const aparelho of aparelhos) integrarTudo(aparelho, todos());
    conferirIguais(...aparelhos);

    // O resultado não depende da ordem dos lotes.
    const unicos = [...new Map(todos().map((lote) => [`${lote.dispositivo}:${lote.n}`, lote])).values()];
    const invertido = materializar(unicos.reverse()).conteudo;
    assert.deepEqual(comparar(invertido, aparelhos[0].conteudo), []);
    assert.equal(selecionarProntos([], unicos).aguardando.length, 0);

    // Toda edição que ninguém viu ao excluir continua existindo (semente indicada se falhar).
    conferirNadaIgnoradoFoiExcluido(unicos, aparelhos[0].conteudo, semente);
  }
});

/** Confere a regra principal por outro caminho: comparando todas as operações entre si. */
function conferirNadaIgnoradoFoiExcluido(lotes, conteudo, semente) {
  const existentes = new Set(conteudo.itens.flatMap((atual) => [
    `item/${atual.id}`, ...(atual.fileiras ?? []).map(({ id }) => `fileira/${atual.id}/${id}`),
  ]));
  const operacoes = lotes.flatMap((lote) => lote.alteracoes.map((alteracao) => ({ ...alteracao, lote })));
  const exclusoes = operacoes.filter(({ c, v }) => c === '_existe' && v === null);
  for (const edicao of operacoes) {
    if (edicao.e === 'ajustes' || edicao.v === null || existentes.has(edicao.e)) continue;
    const conhecida = exclusoes.some(({ e, lote }) => (
      e === edicao.e && (lote.vetor[edicao.lote.dispositivo] ?? 0) >= edicao.lote.n
    ));
    assert.ok(conhecida, `semente ${semente}: "${edicao.e}" sumiu sem que ninguém conhecesse a edição`);
  }
}

test('os dados continuam iguais depois de fechar e abrir', (t) => {
  const [windows, mac] = criarPar(t);
  editar(windows, (dados, buscar) => { buscar('p').nome = 'W'; });
  editar(mac, (dados, buscar) => { buscar('p').nome = 'M'; });
  trocarLotes(windows, mac);
  const reaberto = repositorioEm(windows.base, { aparelho: 'Windows' });
  reaberto.abrir();
  conferirIguais(windows, reaberto);
  assert.equal(reaberto.sincronizacao.conta.id, CONTA.id);
  assert.equal(reaberto.sincronizacao.lotes.length, windows.sincronizacao.lotes.length);
});

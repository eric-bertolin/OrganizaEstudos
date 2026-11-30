// Gravação segura, recuperação, backups e importação.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { validarConteudo } from '../src/nucleo/modelo.js';
import {
  armazenamentoEm, arquivo, banco, criarRelogio, editar, fileira, pasta, pastaTemporaria, repositorioEm,
} from './apoio/ambiente.js';

const exemplo = () => banco(pasta('p'), arquivo('a', 'p', [fileira('f1', 1), fileira('f2', 2)]));
const listar = (caminho) => fs.readdirSync(caminho);

test('pasta nova é informada como nova, sem criar nada', (t) => {
  const base = pastaTemporaria(t);
  assert.equal(armazenamentoEm(base).abrir().situacao, 'novo');
  assert.deepEqual(listar(base), []);
});

test('abre os dados da versão 1', () => {
  const v1 = { ...exemplo(), versao: 1 };
  assert.equal(validarConteudo(v1).versao, 2);
  assert.equal(validarConteudo(v1).itens.length, 2);
});

test('banco danificado: guarda o arquivo e restaura a versão anterior', (t) => {
  const base = pastaTemporaria(t);
  const repositorio = repositorioEm(base);
  repositorio.criar(exemplo());
  editar(repositorio, (dados, buscar) => { buscar('p').nome = 'Primeira'; });
  editar(repositorio, (dados, buscar) => { buscar('p').nome = 'Segunda'; });
  fs.writeFileSync(path.join(base, 'dados', 'dados.json'), '{"versao": 2, "ite');

  const outro = repositorioEm(base);
  assert.equal(outro.abrir().situacao, 'recuperado');
  assert.equal(outro.conteudo.itens[0].nome, 'Primeira');
  assert.ok(listar(path.join(base, 'dados')).some((nome) => nome.startsWith('dados.corrompido-')));
});

test('banco e versão anterior danificados: usa o backup com data e guarda os dois', (t) => {
  const base = pastaTemporaria(t);
  const repositorio = repositorioEm(base);
  repositorio.criar(exemplo());
  editar(repositorio, (dados, buscar) => { buscar('p').nome = 'Nova'; });
  fs.writeFileSync(path.join(base, 'dados', 'dados.json'), 'x');
  fs.writeFileSync(path.join(base, 'dados', 'dados.backup.json'), 'x');

  const outro = repositorioEm(base);
  assert.equal(outro.abrir().situacao, 'recuperado');
  assert.equal(outro.conteudo.itens.length, 2);
  assert.equal(listar(path.join(base, 'dados')).filter((nome) => nome.includes('corrompido')).length, 2);
});

test('pasta de dados inteira apagada: recupera dos backups em vez de abrir vazia', (t) => {
  const base = pastaTemporaria(t);
  repositorioEm(base).criar(exemplo());
  fs.rmSync(path.join(base, 'dados'), { recursive: true });
  const outro = repositorioEm(base);
  assert.equal(outro.abrir().situacao, 'recuperado');
  assert.equal(outro.conteudo.itens.length, 2);
});

test('sem nenhuma cópia legível: avisa e não mexe em nada', (t) => {
  const base = pastaTemporaria(t);
  fs.mkdirSync(path.join(base, 'dados'));
  fs.writeFileSync(path.join(base, 'dados', 'dados.json'), 'x');
  assert.equal(armazenamentoEm(base).abrir().situacao, 'sem-copia');
  assert.deepEqual(listar(path.join(base, 'dados')), ['dados.json']);
});

test('dados de uma versão mais nova são recusados sem alteração', (t) => {
  const base = pastaTemporaria(t);
  fs.mkdirSync(path.join(base, 'dados'));
  const texto = JSON.stringify({ versao: 99, configuracoes: {}, itens: [] });
  fs.writeFileSync(path.join(base, 'dados', 'dados.json'), texto);
  assert.throws(() => armazenamentoEm(base).abrir(), { codigo: 'versao-nova' });
  assert.equal(fs.readFileSync(path.join(base, 'dados', 'dados.json'), 'utf8'), texto);
});

test('arquivo alterado por outro programa não é sobrescrito', (t) => {
  const base = pastaTemporaria(t);
  const repositorio = repositorioEm(base);
  repositorio.criar(exemplo());
  const externo = JSON.stringify(banco(pasta('externa')));
  fs.writeFileSync(path.join(base, 'dados', 'dados.json'), externo);
  assert.throws(
    () => editar(repositorio, (dados, buscar) => { buscar('p').nome = 'Nova'; }),
    { codigo: 'alterado-por-fora' },
  );
  assert.equal(fs.readFileSync(path.join(base, 'dados', 'dados.json'), 'utf8'), externo);
});

for (const etapa of ['writeFileSync', 'fsyncSync', 'renameSync']) {
  test(`falha em ${etapa} mantém os dados e não deixa sobras`, (t) => {
    const base = pastaTemporaria(t);
    const repositorio = repositorioEm(base);
    repositorio.criar(exemplo());
    const antes = fs.readFileSync(path.join(base, 'dados', 'dados.json'), 'utf8');

    const simulada = t.mock.method(fs, etapa, () => {
      throw Object.assign(new Error('disco cheio'), { code: 'ENOSPC' });
    });
    assert.throws(() => editar(repositorio, (dados, buscar) => { buscar('p').nome = 'Perdida'; }));
    simulada.mock.restore();

    assert.equal(fs.readFileSync(path.join(base, 'dados', 'dados.json'), 'utf8'), antes);
    assert.equal(repositorio.conteudo.itens[0].nome, 'Pasta p');
    assert.ok(!listar(path.join(base, 'dados')).some((nome) => nome.endsWith('.tmp')));
    editar(repositorio, (dados, buscar) => { buscar('p').nome = 'Depois'; });
    assert.equal(repositorio.conteudo.itens[0].nome, 'Depois');
  });
}

test('bloqueio passageiro do antivírus é contornado', (t) => {
  const base = pastaTemporaria(t);
  const repositorio = repositorioEm(base);
  repositorio.criar(exemplo());
  const original = fs.renameSync;
  let falhas = 2;
  t.mock.method(fs, 'renameSync', (...args) => {
    if (falhas-- > 0) throw Object.assign(new Error('em uso'), { code: 'EBUSY' });
    return original(...args);
  });
  editar(repositorio, (dados, buscar) => { buscar('p').nome = 'Salvou'; });
  assert.equal(repositorio.conteudo.itens[0].nome, 'Salvou');
});

test('excluir cria um backup, e Restaurar traz tudo de volta', (t) => {
  const base = pastaTemporaria(t);
  const repositorio = repositorioEm(base, { agora: criarRelogio() });
  repositorio.criar(exemplo());
  editar(repositorio, (dados) => { dados.itens = []; });
  editar(repositorio, (dados) => { dados.configuracoes.temaEscuro = true; });

  const backups = () => repositorio.armazenamento.listarBackups();
  const backup = backups().find(({ motivo }) => motivo === 'antes-de-excluir');
  assert.deepEqual(backup.resumo, { pastas: 1, arquivos: 1, fileiras: 2 });
  repositorio.restaurarBackup(backup.nome);
  assert.deepEqual(repositorio.conteudo.itens, exemplo().itens);
  assert.ok(backups().some(({ motivo }) => motivo === 'antes-de-restaurar'));
});

test('sem conseguir fazer backup, recusa a exclusão e salva a edição comum com aviso', (t) => {
  const base = pastaTemporaria(t);
  const repositorio = repositorioEm(base);
  repositorio.criar(exemplo());
  // Um arquivo no lugar da pasta impede qualquer backup.
  fs.rmSync(path.join(base, 'backups'), { recursive: true });
  fs.writeFileSync(path.join(base, 'backups'), 'não é uma pasta');

  assert.throws(() => editar(repositorio, (dados) => { dados.itens = []; }), { codigo: 'falha-no-backup' });
  assert.equal(repositorio.conteudo.itens.length, 2);
  editar(repositorio, (dados, buscar) => { buscar('p').nome = 'Editada'; });
  assert.equal(repositorio.conteudo.itens[0].nome, 'Editada');
  assert.match(repositorio.avisoDeBackup, /cópia de segurança/);
});

test('a limpeza mantém os recentes e o último backup de cada dia', (t) => {
  const agora = criarRelogio('2026-01-01T08:00:00');
  const armazenamento = armazenamentoEm(pastaTemporaria(t), agora);
  armazenamento.iniciarCom(banco());
  for (let dia = 0; dia < 80; dia++) {
    armazenamento.criarBackup('manual');
    armazenamento.criarBackup('automatico');
    agora.avancar(24 * 60);
  }
  const backups = armazenamento.listarBackups();
  assert.equal(new Set(backups.map(({ data }) => data.slice(0, 10))).size, 60);
  assert.equal(backups.length, 60 + 30); // 30 dias com 2 backups e mais 30 com só o último
});

test('restaurar só aceita nomes de backup, nunca caminhos', (t) => {
  const armazenamento = armazenamentoEm(pastaTemporaria(t));
  assert.throws(() => armazenamento.lerBackup('../dados/dados.json'), { codigo: 'backup-invalido' });
});

test('importação: junta mantendo, junta usando o arquivo ou substitui', (t) => {
  const importado = banco(
    pasta('p', null, { nome: 'Nome do arquivo' }),
    arquivo('a', 'p', [fileira('f2', 20), fileira('f3', 3)]),
    pasta('nova'),
  );
  const resultado = (modo) => {
    const repositorio = repositorioEm(pastaTemporaria(t));
    repositorio.criar(exemplo());
    repositorio.importar(importado, modo);
    const motivos = repositorio.armazenamento.listarBackups().map(({ motivo }) => motivo);
    assert.ok(motivos.includes('antes-de-importar'));
    const itens = Object.fromEntries(repositorio.conteudo.itens.map((atual) => [atual.id, atual]));
    return {
      nome: itens.p.nome,
      aulas: itens.a.fileiras.map(({ aula }) => aula).sort((a, b) => a - b),
      nova: 'nova' in itens,
    };
  };
  assert.deepEqual(resultado('manter'), { nome: 'Pasta p', aulas: [1, 2, 3], nova: true });
  assert.deepEqual(resultado('usar'), { nome: 'Nome do arquivo', aulas: [1, 3, 20], nova: true });
  assert.deepEqual(resultado('substituir'), { nome: 'Nome do arquivo', aulas: [3, 20], nova: true });
});

test('recusa dados inválidos', () => {
  const comFileira = (extra) => banco(pasta('p'), arquivo('a', 'p', [fileira('f', 1, extra)]));
  const casos = {
    'pasta inexistente': banco(arquivo('a', 'sumiu')),
    'ids repetidos': banco(pasta('p'), pasta('p')),
    'pasta dentro de si': banco(pasta('p', 'q'), pasta('q', 'p')),
    'data impossível': comFileira({ data: '2026-02-30' }),
    'aula não inteira': comFileira({ aula: 1.5 }),
    'arquivo como pai': banco(arquivo('a', null), pasta('p', 'a')),
    'não é um banco': [],
  };
  for (const [nome, dados] of Object.entries(casos)) {
    assert.throws(() => validarConteudo(dados), { codigo: 'dados-invalidos' }, nome);
  }
});

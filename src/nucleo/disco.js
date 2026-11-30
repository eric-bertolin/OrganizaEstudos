// Operações básicas de disco. As gravações são síncronas de propósito: como o
// programa faz uma coisa de cada vez, nada se mistura no meio de uma gravação.

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// Antivírus e programas de sincronização costumam segurar arquivos por instantes.
const ERROS_PASSAGEIROS = new Set(['EPERM', 'EACCES', 'EBUSY']);
const TENTATIVAS = 6;

function pausar(milissegundos) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milissegundos);
}

function renomear(origem, destino) {
  for (let tentativa = 1; ; tentativa++) {
    try {
      fs.renameSync(origem, destino);
      return;
    } catch (erro) {
      if (!ERROS_PASSAGEIROS.has(erro.code) || tentativa === TENTATIVAS) throw erro;
      pausar(40 * tentativa);
    }
  }
}

/** Devolve o texto do arquivo ou null se ele não existir. Outros erros são lançados. */
export function lerSeExistir(arquivo) {
  try {
    return fs.readFileSync(arquivo, 'utf8').replace(/^﻿/, '');
  } catch (erro) {
    if (erro.code === 'ENOENT') return null;
    throw erro;
  }
}

/**
 * Grava em um arquivo temporário, confere o que chegou ao disco e só então
 * troca o arquivo de uma vez. Se algo falhar, o arquivo anterior fica intacto:
 * nunca há uma cópia "por cima", que poderia parar no meio.
 */
export function gravarComSeguranca(arquivo, texto) {
  const pasta = path.dirname(arquivo);
  fs.mkdirSync(pasta, { recursive: true });
  const temporario = path.join(pasta, `.${path.basename(arquivo)}.${randomUUID()}.tmp`);
  try {
    const descritor = fs.openSync(temporario, 'wx', 0o600);
    try {
      fs.writeFileSync(descritor, texto, 'utf8');
      fs.fsyncSync(descritor);
    } finally {
      fs.closeSync(descritor);
    }
    if (fs.readFileSync(temporario, 'utf8') !== texto) throw new Error('O disco não gravou os dados corretamente.');
    renomear(temporario, arquivo);
  } catch (erro) {
    fs.rmSync(temporario, { force: true });
    throw erro;
  }
  sincronizarPasta(pasta);
}

/** No Mac, garante que a troca do nome também chegou ao disco. O Windows não permite isso. */
function sincronizarPasta(pasta) {
  if (process.platform === 'win32') return;
  const descritor = fs.openSync(pasta, 'r');
  try {
    fs.fsyncSync(descritor);
  } finally {
    fs.closeSync(descritor);
  }
}

/** "2026-11-30_14-05-33-123", no horário do computador. */
export function carimbo(data) {
  const n = (valor, casas = 2) => String(valor).padStart(casas, '0');
  return `${data.getFullYear()}-${n(data.getMonth() + 1)}-${n(data.getDate())}`
    + `_${n(data.getHours())}-${n(data.getMinutes())}-${n(data.getSeconds())}-${n(data.getMilliseconds(), 3)}`;
}

/** Guarda um arquivo com problema usando outro nome. Nada é apagado. */
export function guardarCorrompido(arquivo, data) {
  if (!fs.existsSync(arquivo)) return null;
  const { dir, name } = path.parse(arquivo);
  const nome = `${name}.corrompido-${carimbo(data)}-${randomUUID().slice(0, 4)}.json`;
  renomear(arquivo, path.join(dir, nome));
  return nome;
}

// Histórico de alterações e junção entre aparelhos. Não usa disco nem internet.
//
// Cada gravação vira um ou mais "lotes", que nunca mudam depois de criados:
//   { dispositivo, n, l, vetor, aparelho, alteracoes }
//   n      número do lote naquele dispositivo: 1, 2, 3...
//   vetor  o que o dispositivo já conhecia ao criar o lote: { dispositivo: n }
//   l      relógio lógico, sempre maior que o de tudo o que já era conhecido
//
// Com o vetor sabemos se uma alteração foi feita conhecendo a outra ou se as
// duas foram feitas ao mesmo tempo, sem depender do relógio do computador.
//
// Uma alteração muda um campo de uma entidade:
//   { e: 'item/ID' | 'fileira/ID_DO_ARQUIVO/ID' | 'ajustes', c: campo, v: valor }
// O campo especial "_existe" guarda o tipo ao criar ou null ao excluir.
// Exclusões feitas juntas (uma pasta e seu conteúdo) têm o mesmo grupo "g"
// e a mesma raiz "r".

import { createHash, randomUUID } from 'node:crypto';
import { CAMPOS, conteudoVazio, ehId, ErroDoApp, validarConteudo } from './modelo.js';

const EXISTE = '_existe';
const ALTERACOES_POR_LOTE = 500;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const ehObjeto = (valor) => typeof valor === 'object' && valor !== null && !Array.isArray(valor);
const ehContador = (valor) => Number.isSafeInteger(valor) && valor >= 1;

export const novoDispositivo = () => randomUUID();
export const ehDispositivo = (valor) => typeof valor === 'string' && UUID.test(valor);
export const idDoLote = (lote) => `${lote.dispositivo}:${lote.n}`;
export const resumoDe = (valor) => createHash('sha256').update(JSON.stringify(valor)).digest('hex');
const iguais = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- Conteúdo <-> entidades ----------

/** Transforma os dados em uma lista plana: entidade → { tipo, pai, campos }. */
function achatar(conteudo) {
  const entidades = new Map();
  entidades.set('ajustes', {
    tipo: 'ajustes', pai: null, campos: { aulaAutomatica: conteudo.configuracoes.aulaAutomatica },
  });
  for (const item of conteudo.itens) {
    const campos = {};
    for (const campo of Object.keys(CAMPOS[item.tipo])) campos[campo] = item[campo];
    entidades.set(`item/${item.id}`, {
      tipo: item.tipo, pai: item.paiId === null ? null : `item/${item.paiId}`, campos,
    });
    for (const { id, gravacao, linkGravacao, ...resto } of item.fileiras ?? []) {
      entidades.set(`fileira/${item.id}/${id}`, {
        tipo: 'fileira',
        pai: `item/${item.id}`,
        // Gravação e link mudam juntos: separados, poderiam virar "N" com link.
        campos: { ...resto, gravacao: { tem: gravacao, link: linkGravacao } },
      });
    }
  }
  return entidades;
}

function profundidade(entidade, entidades) {
  let nivel = 0;
  for (let pai = entidades.get(entidade).pai; pai; pai = entidades.get(pai).pai) nivel++;
  return nivel;
}

/** Entidades (pastas, arquivos e fileiras) que existem em "antes" e não em "depois". */
export function entidadesRemovidas(antes, depois) {
  const restantes = achatar(depois);
  return [...achatar(antes).keys()].filter((entidade) => !restantes.has(entidade));
}

/** Alterações que transformam "antes" em "depois". A ordem dos itens não conta. */
export function comparar(antes, depois) {
  const velhas = achatar(antes);
  const novas = achatar(depois);
  const alteracoes = [];

  // Pais antes dos filhos ao criar...
  const emOrdem = [...novas.keys()]
    .map((entidade) => [profundidade(entidade, novas), entidade])
    .sort((a, b) => a[0] - b[0]);
  for (const [, entidade] of emOrdem) {
    const nova = novas.get(entidade);
    const velha = velhas.get(entidade);
    const criada = velha?.tipo !== nova.tipo;
    if (criada) alteracoes.push({ e: entidade, c: EXISTE, v: nova.tipo });
    for (const [campo, valor] of Object.entries(nova.campos)) {
      if (criada || !iguais(valor, velha.campos[campo])) alteracoes.push({ e: entidade, c: campo, v: valor });
    }
  }

  // ...e filhos antes dos pais ao excluir.
  const grupos = new Map();
  const removidas = [...velhas.keys()].filter((entidade) => !novas.has(entidade))
    .map((entidade) => [profundidade(entidade, velhas), entidade])
    .sort((a, b) => b[0] - a[0]);
  for (const [, entidade] of removidas) {
    let raiz = entidade;
    for (let pai = velhas.get(raiz).pai; pai && !novas.has(pai); pai = velhas.get(raiz).pai) raiz = pai;
    if (!grupos.has(raiz)) grupos.set(raiz, randomUUID());
    alteracoes.push({ e: entidade, c: EXISTE, v: null, g: grupos.get(raiz), r: raiz });
  }
  return alteracoes;
}

// ---------- Lotes ----------

/** O último lote conhecido de cada dispositivo. */
export function vetorDe(lotes) {
  const vetor = {};
  for (const { dispositivo, n } of lotes) vetor[dispositivo] = Math.max(vetor[dispositivo] ?? 0, n);
  return vetor;
}

export function criarSincronizacao({ conta, selo, dispositivo }) {
  return {
    conta,
    dispositivo,
    selo,
    lotes: [],
    // Dispositivos cujos lotes foram criados aqui → último já enviado à nuvem.
    enviados: { [dispositivo]: 0 },
    avisos: [],
  };
}

/** Acrescenta as alterações ao histórico. "vetor" só é informado em junções especiais. */
export function registrar(sincronizacao, alteracoes, aparelho, { dispositivo = sincronizacao.dispositivo, vetor } = {}) {
  let l = sincronizacao.lotes.reduce((maior, lote) => Math.max(maior, lote.l), 0);
  const conhecido = vetor ?? vetorDe(sincronizacao.lotes);
  for (let inicio = 0; inicio < alteracoes.length; inicio += ALTERACOES_POR_LOTE) {
    const n = (conhecido[dispositivo] ?? 0) + 1;
    sincronizacao.lotes.push({
      dispositivo,
      n,
      l: ++l,
      vetor: { ...conhecido },
      aparelho,
      alteracoes: alteracoes.slice(inicio, inicio + ALTERACOES_POR_LOTE),
    });
    conhecido[dispositivo] = n;
  }
}

/**
 * Registra um conteúdo como se tivesse sido criado em outro aparelho, que não
 * conhecia nada deste histórico. Assim, o que for diferente vira um conflito
 * para o usuário decidir, e nenhum dos lados vence em silêncio.
 */
export function registrarIndependente(sincronizacao, conteudo, aparelho) {
  const alteracoes = comparar(conteudoVazio(), conteudo);
  if (!alteracoes.length) return;
  const dispositivo = novoDispositivo();
  sincronizacao.enviados[dispositivo] = 0;
  registrar(sincronizacao, alteracoes, aparelho, { dispositivo, vetor: {} });
}

export function lotesPendentes(sincronizacao) {
  const { enviados } = sincronizacao;
  return sincronizacao.lotes.filter(({ dispositivo, n }) => (
    Object.hasOwn(enviados, dispositivo) && n > enviados[dispositivo]
  ));
}

/**
 * Passa os lotes ainda não enviados de um dispositivo, a partir do número
 * informado, para uma identidade nova. É usado quando o mesmo dispositivo
 * aparece em dois lugares: um backup antigo restaurado ou a pasta copiada.
 */
export function trocarDispositivo(sincronizacao, antigo, aPartirDe) {
  const novo = novoDispositivo();
  sincronizacao.lotes = sincronizacao.lotes.map((lote) => {
    const vetor = { ...lote.vetor };
    if ((vetor[antigo] ?? 0) >= aPartirDe) {
      vetor[novo] = vetor[antigo] - aPartirDe + 1;
      if (aPartirDe > 1) vetor[antigo] = aPartirDe - 1;
      else delete vetor[antigo];
    }
    if (lote.dispositivo !== antigo || lote.n < aPartirDe) return { ...lote, vetor };
    return { ...lote, dispositivo: novo, n: lote.n - aPartirDe + 1, vetor };
  });
  delete sincronizacao.enviados[antigo];
  sincronizacao.enviados[novo] = 0;
  if (sincronizacao.dispositivo === antigo) sincronizacao.dispositivo = novo;
  return novo;
}

function valorValido(entidade, campo, valor) {
  const tipo = entidade === 'ajustes' ? 'ajustes' : entidade.startsWith('fileira/') ? 'fileira' : null;
  if (campo === 'gravacao') {
    return tipo === 'fileira' && ehObjeto(valor)
      && CAMPOS.fileira.gravacao(valor.tem) && CAMPOS.fileira.linkGravacao(valor.link);
  }
  if (campo === 'linkGravacao') return false;
  const tipos = tipo ? [tipo] : ['pasta', 'arquivo'];
  return tipos.some((nome) => Object.hasOwn(CAMPOS[nome], campo) && CAMPOS[nome][campo](valor));
}

function entidadeValida(entidade) {
  if (typeof entidade !== 'string') return false;
  if (entidade === 'ajustes') return true;
  const [prefixo, ...ids] = entidade.split('/');
  return ids.every(ehId)
    && ((prefixo === 'item' && ids.length === 1) || (prefixo === 'fileira' && ids.length === 2));
}

function alteracaoValida(alteracao) {
  if (!ehObjeto(alteracao) || !entidadeValida(alteracao.e)) return false;
  const { e, c, v, g, r } = alteracao;
  if (c !== EXISTE) return typeof c === 'string' && valorValido(e, c, v);
  if (e === 'ajustes') return false;
  if (v === null) return ehDispositivo(g) && entidadeValida(r);
  return e.startsWith('fileira/') ? v === 'fileira' : v === 'pasta' || v === 'arquivo';
}

function vetorValido(vetor) {
  return ehObjeto(vetor) && Object.entries(vetor).every(([chave, n]) => ehDispositivo(chave) && ehContador(n));
}

export function loteValido(lote) {
  return ehObjeto(lote) && ehDispositivo(lote.dispositivo) && ehContador(lote.n) && ehContador(lote.l)
    && typeof lote.aparelho === 'string' && vetorValido(lote.vetor)
    && (lote.vetor[lote.dispositivo] ?? 0) === lote.n - 1
    && Array.isArray(lote.alteracoes) && lote.alteracoes.every(alteracaoValida);
}

/** Confere o histórico guardado no dados.json. */
export function validarSincronizacao(valor) {
  const erro = () => new ErroDoApp('dados-invalidos', 'O histórico de sincronização está danificado.');
  if (!ehObjeto(valor) || !ehObjeto(valor.conta) || typeof valor.conta.id !== 'string'
    || !ehDispositivo(valor.dispositivo) || !Array.isArray(valor.lotes) || !valor.lotes.every(loteValido)
    || !ehObjeto(valor.enviados) || !Object.hasOwn(valor.enviados, valor.dispositivo)
    || !Array.isArray(valor.avisos)) throw erro();
  const { prontos, aguardando } = selecionarProntos([], valor.lotes);
  if (aguardando.length || prontos.length !== valor.lotes.length) throw erro();
  const vetor = vetorDe(valor.lotes);
  for (const [dispositivo, n] of Object.entries(valor.enviados)) {
    if (!ehDispositivo(dispositivo) || !Number.isSafeInteger(n) || n < 0 || n > (vetor[dispositivo] ?? 0)) throw erro();
  }
  return valor;
}

/**
 * Separa os lotes recebidos que já podem ser usados. Um lote espera até que
 * todos os anteriores a ele, e tudo o que ele conhecia, também tenham chegado.
 */
export function selecionarProntos(conhecidos, recebidos) {
  const divergente = () => new ErroDoApp('historico-divergente',
    'O mesmo trecho do histórico tem dois conteúdos diferentes. A sincronização parou para não misturar os dados. '
    + 'Nada foi alterado neste computador.');

  const porId = new Map(conhecidos.map((lote) => [idDoLote(lote), lote]));
  const novos = new Map();
  for (const lote of recebidos) {
    const id = idDoLote(lote);
    const existente = porId.get(id) ?? novos.get(id);
    if (!existente) novos.set(id, lote);
    else if (resumoDe(existente) !== resumoDe(lote)) throw divergente();
  }

  const vetor = vetorDe(conhecidos);
  const prontos = [];
  let restantes = [...novos.values()].sort((a, b) => a.l - b.l || a.n - b.n);
  for (let avancou = true; avancou;) {
    avancou = false;
    restantes = restantes.filter((lote) => {
      const pronto = lote.n === (vetor[lote.dispositivo] ?? 0) + 1
        && Object.entries(lote.vetor).every(([dispositivo, n]) => (vetor[dispositivo] ?? 0) >= n);
      if (!pronto) return true;
      for (const [dispositivo, n] of Object.entries(lote.vetor)) {
        if (porId.get(`${dispositivo}:${n}`).l >= lote.l) {
          throw new ErroDoApp('historico-invalido', 'O histórico da nuvem tem uma ordem impossível. Nada foi alterado.');
        }
      }
      porId.set(idDoLote(lote), lote);
      vetor[lote.dispositivo] = lote.n;
      prontos.push(lote);
      avancou = true;
      return false;
    });
  }
  return { prontos, aguardando: restantes };
}

// ---------- Junção ----------

/** A operação "a" já era conhecida por quem fez a operação "b"? */
function veioAntes(a, b) {
  if (a.lote === b.lote) return a.posicao < b.posicao;
  return (b.lote.vetor[a.lote.dispositivo] ?? 0) >= a.lote.n;
}

/**
 * Guarda, para cada campo, as operações que nenhuma outra substituiu
 * ("cabeças"). Mais de uma cabeça significa edições simultâneas.
 */
function reunirRegistros(lotes) {
  const registros = new Map();
  const ordenados = [...lotes].sort((a, b) => a.l - b.l || (a.dispositivo < b.dispositivo ? -1 : 1));
  let ordem = 0;
  for (const lote of ordenados) {
    lote.alteracoes.forEach((alteracao, posicao) => {
      const operacao = { ...alteracao, lote, posicao };
      let registro = registros.get(alteracao.e);
      if (!registro) {
        registro = { ordem: ordem++, campos: new Map() };
        registros.set(alteracao.e, registro);
      }
      const cabecas = registro.campos.get(alteracao.c) ?? [];
      registro.campos.set(alteracao.c, [...cabecas.filter((cabeca) => !veioAntes(cabeca, operacao)), operacao]);
    });
  }
  return registros;
}

// As cabeças estão na mesma ordem em todos os aparelhos, então a última serve
// de valor provisório: todos mostram o mesmo até o usuário decidir.
const provisoria = (cabecas) => cabecas?.at(-1);

/**
 * Decide o que existe. Uma exclusão só vale se quem excluiu conhecia as
 * alterações mais recentes. Caso contrário, o conteúdo é mantido e a exclusão
 * vira um conflito. Se algo novo foi criado dentro de uma pasta excluída, a
 * pasta e o resto do que foi excluído com ela também são mantidos.
 */
function decidirExistencia(registros) {
  const vivas = new Set();
  const contestados = new Set();
  const exclusoes = new Map(); // entidade → cabeças que a excluem
  const membros = new Map(); // grupo → entidades

  for (const [entidade, { campos }] of registros) {
    if (entidade === 'ajustes') continue;
    const cabecas = campos.get(EXISTE) ?? [];
    const mortas = cabecas.filter((operacao) => operacao.v === null);
    if (cabecas.length > mortas.length) vivas.add(entidade);
    if (!mortas.length) continue;

    exclusoes.set(entidade, mortas);
    for (const { g } of mortas) {
      if (!membros.has(g)) membros.set(g, []);
      membros.get(g).push(entidade);
    }
    const edicoes = [...campos].filter(([campo]) => campo !== EXISTE).flatMap(([, operacoes]) => operacoes);
    const ignorada = edicoes.some((edicao) => !mortas.some((exclusao) => veioAntes(edicao, exclusao)));
    if (vivas.has(entidade) || ignorada) {
      vivas.add(entidade);
      mortas.forEach(({ g }) => contestados.add(g));
    }
  }

  const paiDe = (entidade) => {
    if (entidade.startsWith('fileira/')) return `item/${entidade.split('/')[1]}`;
    const paiId = provisoria(registros.get(entidade).campos.get('paiId'))?.v;
    return paiId ? `item/${paiId}` : null;
  };

  for (let mudou = true; mudou;) {
    const antes = vivas.size + contestados.size;
    for (const entidade of vivas) {
      const pai = paiDe(entidade);
      if (!pai || vivas.has(pai) || !exclusoes.has(pai)) continue;
      vivas.add(pai);
      exclusoes.get(pai).forEach(({ g }) => contestados.add(g));
    }
    for (const grupo of contestados) {
      for (const entidade of membros.get(grupo)) {
        if (exclusoes.get(entidade).every(({ g }) => contestados.has(g))) vivas.add(entidade);
      }
    }
    mudou = vivas.size + contestados.size !== antes;
  }
  return { vivas, contestados, exclusoes };
}

function montarConteudo(registros, vivas, temaEscuro) {
  const valor = (entidade, campo) => provisoria(registros.get(entidade)?.campos.get(campo))?.v;
  const emOrdem = [...vivas].sort((a, b) => registros.get(a).ordem - registros.get(b).ordem);
  const itens = new Map();

  for (const entidade of emOrdem.filter((nome) => nome.startsWith('item/'))) {
    const tipos = registros.get(entidade).campos.get(EXISTE).filter((operacao) => operacao.v !== null);
    // Em uma exclusão contestada o tipo não está nas cabeças; só pastas têm cor.
    const tipo = provisoria(tipos)?.v ?? (registros.get(entidade).campos.has('cor') ? 'pasta' : 'arquivo');
    const id = entidade.slice('item/'.length);
    const item = { id, tipo };
    for (const campo of Object.keys(CAMPOS[tipo])) item[campo] = valor(entidade, campo);
    if (tipo === 'arquivo') item.fileiras = [];
    itens.set(id, item);
  }

  for (const entidade of emOrdem.filter((nome) => nome.startsWith('fileira/'))) {
    const [, arquivoId, id] = entidade.split('/');
    const fileira = { id };
    for (const campo of Object.keys(CAMPOS.fileira)) fileira[campo] = valor(entidade, campo);
    const gravacao = valor(entidade, 'gravacao');
    fileira.gravacao = gravacao?.tem;
    fileira.linkGravacao = gravacao?.link;
    itens.get(arquivoId)?.fileiras?.push(fileira);
  }

  // Duas mudanças de pasta simultâneas poderiam formar um círculo, que sumiria
  // da tela. Nesse caso, um dos itens volta para o nível principal.
  for (const item of itens.values()) {
    const visitados = new Set();
    for (let atual = item; atual; atual = itens.get(atual.paiId)) {
      if (visitados.has(atual.id)) {
        atual.paiId = null;
        break;
      }
      visitados.add(atual.id);
    }
  }

  return validarConteudo({
    ...conteudoVazio(),
    configuracoes: { temaEscuro, aulaAutomatica: valor('ajustes', 'aulaAutomatica') ?? false },
    itens: [...itens.values()],
  });
}

/**
 * Calcula os dados e os conflitos a partir do histórico. O resultado depende
 * só de quais lotes existem, e não da ordem em que chegaram: todos os
 * aparelhos com os mesmos lotes mostram os mesmos dados.
 */
export function materializar(lotes, temaEscuro = false) {
  const registros = reunirRegistros(lotes);
  const { vivas, contestados, exclusoes } = decidirExistencia(registros);
  const conflitos = [];

  // Uma pasta excluída com todo o conteúdo aparece como um único conflito.
  const porRaiz = new Map();
  for (const [entidade, mortas] of exclusoes) {
    if (!vivas.has(entidade)) continue;
    for (const { g, r, lote } of mortas) {
      if (!contestados.has(g)) continue;
      if (!porRaiz.has(r)) porRaiz.set(r, { entidades: new Set(), aparelhos: new Set() });
      porRaiz.get(r).entidades.add(entidade);
      porRaiz.get(r).aparelhos.add(lote.aparelho);
    }
  }
  for (const [raiz, { entidades, aparelhos }] of porRaiz) {
    conflitos.push({
      id: `exclusao:${raiz}`,
      tipo: 'exclusao',
      entidade: vivas.has(raiz) ? raiz : [...entidades][0],
      entidades: [...entidades],
      aparelhos: [...aparelhos],
    });
  }

  for (const entidade of vivas) {
    for (const [campo, cabecas] of registros.get(entidade).campos) {
      if (campo === EXISTE || campo === 'paiId') continue;
      const opcoes = [];
      for (const { v, lote } of cabecas) {
        if (!opcoes.some((opcao) => iguais(opcao.valor, v))) opcoes.push({ valor: v, aparelho: lote.aparelho });
      }
      if (opcoes.length < 2) continue;
      conflitos.push({
        id: `valor:${entidade}:${campo}`, tipo: 'valor', entidade, campo, opcoes, atual: provisoria(cabecas).v,
      });
    }
  }

  return { conteudo: montarConteudo(registros, vivas, temaEscuro), conflitos };
}

/**
 * Alterações que resolvem um conflito. A escolha é o número da opção (valor)
 * ou 'manter' (exclusão). Para confirmar uma exclusão, basta excluir o item
 * dos dados normalmente, agora que as alterações dos dois lados são conhecidas.
 */
export function resolverConflito(conflito, escolha, conteudo) {
  if (conflito.tipo === 'valor') {
    const opcao = Number.isInteger(escolha) ? conflito.opcoes[escolha] : undefined;
    if (!opcao) throw new ErroDoApp('escolha-invalida', 'Esta opção não existe mais.');
    return [{ e: conflito.entidade, c: conflito.campo, v: opcao.valor }];
  }
  if (escolha !== 'manter') throw new ErroDoApp('escolha-invalida', 'Esta opção não existe mais.');
  const entidades = achatar(conteudo);
  return conflito.entidades.map((entidade) => ({ e: entidade, c: EXISTE, v: entidades.get(entidade).tipo }));
}

/** Números de aula repetidos dentro de um mesmo arquivo: "arquivo › aula". */
export function aulasRepetidas(conteudo) {
  const repetidas = new Map();
  for (const item of conteudo.itens) {
    const vistas = new Set();
    for (const { aula } of item.fileiras ?? []) {
      if (vistas.has(aula)) repetidas.set(`${item.id}:${aula}`, `"${item.nome}" tem mais de uma aula ${aula}.`);
      vistas.add(aula);
    }
  }
  return repetidas;
}

// Formato dos dados e suas regras. Tudo o que entra no aplicativo (arquivo
// local, importação, backup ou nuvem) passa por esta validação.

/** Versão do formato do dados.json. A versão 1 é a do aplicativo em C#. */
export const VERSAO = 2;

/** Erro com mensagem pronta para o usuário e um código para o programa. */
export class ErroDoApp extends Error {
  constructor(codigo, mensagem) {
    super(mensagem);
    this.codigo = codigo;
  }
}

const ehTexto = (valor) => typeof valor === 'string';
const ehBooleano = (valor) => typeof valor === 'boolean';
const ehObjeto = (valor) => typeof valor === 'object' && valor !== null && !Array.isArray(valor);

export const ehId = (valor) => ehTexto(valor) && /^[A-Za-z0-9_-]{1,64}$/.test(valor);

function ehData(valor) {
  if (!ehTexto(valor) || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const data = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().startsWith(valor);
}

const ehNome = (valor) => ehTexto(valor) && valor.trim() !== '';

/** Campos de cada tipo de item e como validar cada um. */
export const CAMPOS = {
  ajustes: { aulaAutomatica: ehBooleano },
  pasta: {
    nome: ehNome,
    cor: (valor) => ehTexto(valor) && /^#[0-9a-f]{6}$/i.test(valor),
    paiId: (valor) => valor === null || ehId(valor),
    temGravacoes: (valor) => valor === null || ehBooleano(valor),
  },
  arquivo: {
    nome: ehNome,
    paiId: (valor) => valor === null || ehId(valor),
  },
  fileira: {
    data: ehData,
    aula: (valor) => Number.isSafeInteger(valor) && valor >= 1,
    presenca: ehBooleano,
    conteudo: ehTexto,
    gravacao: (valor) => valor === null || ehBooleano(valor),
    linkGravacao: ehTexto,
  },
};

export function conteudoVazio() {
  return { versao: VERSAO, configuracoes: { temaEscuro: false, aulaAutomatica: false }, itens: [] };
}

function invalido(detalhe) {
  return new ErroDoApp('dados-invalidos', `Os dados não são válidos: ${detalhe}.`);
}

function copiarCampos(origem, tipo, descricao) {
  const copia = {};
  for (const [campo, valido] of Object.entries(CAMPOS[tipo])) {
    if (!valido(origem[campo])) throw invalido(`o campo "${campo}" de ${descricao} está ausente ou incorreto`);
    copia[campo] = origem[campo];
  }
  return copia;
}

function validarFileiras(fileiras, nomeDoArquivo) {
  if (!Array.isArray(fileiras)) throw invalido(`a tabela "${nomeDoArquivo}" não tem uma lista de fileiras`);
  const ids = new Set();
  return fileiras.map((fileira) => {
    if (!ehObjeto(fileira) || !ehId(fileira.id)) throw invalido(`há uma fileira sem identificação em "${nomeDoArquivo}"`);
    if (ids.has(fileira.id)) throw invalido(`há fileiras com a mesma identificação em "${nomeDoArquivo}"`);
    ids.add(fileira.id);
    const campos = copiarCampos(fileira, 'fileira', `uma fileira de "${nomeDoArquivo}"`);
    if (!campos.gravacao) campos.linkGravacao = '';
    return { id: fileira.id, ...campos };
  });
}

/**
 * Confere os dados por completo e devolve uma cópia limpa, no formato atual.
 * Aceita também o formato da versão 1. Lança ErroDoApp se algo estiver errado.
 */
export function validarConteudo(valor) {
  if (!ehObjeto(valor)) throw invalido('o conteúdo não é um banco do Organiza Estudos');
  if (Number.isInteger(valor.versao) && valor.versao > VERSAO) {
    throw new ErroDoApp('versao-nova',
      'Estes dados foram criados por uma versão mais nova do Organiza Estudos. Atualize o aplicativo.');
  }
  if (valor.versao !== 1 && valor.versao !== VERSAO) throw invalido('a versão não foi reconhecida');
  if (!Array.isArray(valor.itens)) throw invalido('a lista de itens não foi encontrada');
  if (!ehObjeto(valor.configuracoes)) throw invalido('as configurações não foram encontradas');

  const porId = new Map();
  for (const item of valor.itens) {
    if (!ehObjeto(item) || !ehId(item.id)) throw invalido('há um item sem identificação');
    if (item.tipo !== 'pasta' && item.tipo !== 'arquivo') throw invalido('há um item de tipo desconhecido');
    if (porId.has(item.id)) throw invalido('há itens com a mesma identificação');
    const campos = copiarCampos(item, item.tipo, 'um item');
    const limpo = { id: item.id, tipo: item.tipo, ...campos };
    if (item.tipo === 'arquivo') limpo.fileiras = validarFileiras(item.fileiras, campos.nome);
    porId.set(item.id, limpo);
  }

  for (const item of porId.values()) {
    const visitados = new Set([item.id]);
    for (let paiId = item.paiId; paiId !== null; paiId = porId.get(paiId).paiId) {
      if (porId.get(paiId)?.tipo !== 'pasta') throw invalido(`a pasta que contém "${item.nome}" não existe`);
      if (visitados.has(paiId)) throw invalido(`a pasta de "${item.nome}" está dentro dela mesma`);
      visitados.add(paiId);
    }
  }

  return {
    versao: VERSAO,
    configuracoes: {
      temaEscuro: valor.configuracoes.temaEscuro === true,
      aulaAutomatica: valor.configuracoes.aulaAutomatica === true,
    },
    itens: [...porId.values()],
  };
}

export function resumir(conteudo) {
  const arquivos = conteudo.itens.filter((item) => item.tipo === 'arquivo');
  return {
    pastas: conteudo.itens.length - arquivos.length,
    arquivos: arquivos.length,
    fileiras: arquivos.reduce((total, arquivo) => total + arquivo.fileiras.length, 0),
  };
}

/**
 * Junta dois bancos sem excluir nada: o que só existe em um deles é mantido.
 * Se um item existir nos dois, valem os dados de "principal".
 */
export function juntarConteudos(principal, outro) {
  const itens = new Map(structuredClone(principal.itens).map((item) => [item.id, item]));
  for (const item of structuredClone(outro.itens)) {
    const existente = itens.get(item.id);
    if (!existente) {
      itens.set(item.id, item);
    } else if (existente.tipo !== item.tipo) {
      throw invalido(`"${item.nome}" é uma pasta em um banco e um arquivo no outro`);
    } else if (existente.tipo === 'arquivo') {
      const ids = new Set(existente.fileiras.map((fileira) => fileira.id));
      existente.fileiras.push(...item.fileiras.filter((fileira) => !ids.has(fileira.id)));
    }
  }
  return validarConteudo({
    versao: VERSAO,
    configuracoes: { ...principal.configuracoes },
    itens: [...itens.values()],
  });
}

// Janelas de formulário: pasta, arquivo, fileira, exclusão e ajustes.

import { abrir, mostrarErro } from './formulario.js';
import {
  alterar, aplicarEdicao, buscarItem, ErroDeEdicao, exigirItem, idsComDescendentes, novoId, obterDados,
  pastaSemGravacoes, permiteGravacoes, proximaAula,
} from './estado.js';
import { criar, formatarData, normalizarLink } from './util.js';

const CORES = ['#2f7fd1', '#1f9d86', '#5a9e3a', '#e0a526', '#e0743a', '#d14b5a', '#b04fa3', '#7560cf'];
const NOMES_DAS_CORES = ['Azul', 'Turquesa', 'Verde', 'Amarelo', 'Laranja', 'Vermelho', 'Rosa', 'Roxo'];

const AVISO_DE_BACKUP = 'Um backup será criado antes. Para voltar atrás, use Ajustes > Backups e Restaurar.';

const porId = (id) => document.getElementById(id);

/**
 * Edita um item pelo formulário. Se ele mudou em outro aparelho enquanto era
 * editado, o primeiro "Salvar" avisa e o segundo confirma a substituição.
 */
function criarEdicao(original) {
  const inicial = structuredClone(original);
  let aceito = null;
  return async (localizar, valores) => {
    try {
      await alterar((base) => aplicarEdicao(localizar(base), inicial, valores, aceito));
    } catch (erro) {
      if (erro instanceof ErroDeEdicao) aceito = erro.atual;
      throw erro;
    }
  };
}

function lerNome(campos) {
  const nome = campos.nome.value.trim();
  if (!nome) {
    campos.nome.focus();
    throw new Error('Preencha o campo "Nome".');
  }
  return nome;
}

// ---------- Pasta ----------

const botoesDeCor = CORES.map((cor, indice) => {
  const botao = criar('button', {
    type: 'button',
    title: NOMES_DAS_CORES[indice],
    'aria-label': NOMES_DAS_CORES[indice],
    onclick: () => escolherCor(cor),
  });
  botao.style.setProperty('--cor', cor);
  return botao;
});
porId('cores-prontas').append(...botoesDeCor);

const campoCor = porId('dialogo-pasta').querySelector('[name="cor"]');
campoCor.oninput = () => escolherCor(campoCor.value);

function escolherCor(cor) {
  campoCor.value = cor;
  botoesDeCor.forEach((botao, indice) => botao.setAttribute('aria-pressed', String(CORES[indice] === cor)));
}

/** Sem "pasta", cria uma nova dentro de paiId (null = raiz). */
export function dialogoPasta({ pasta = null, paiId = null, aoCriar }) {
  const dialogo = porId('dialogo-pasta');
  const campos = dialogo.querySelector('form').elements;
  const herdado = pastaSemGravacoes(pasta ? pasta.paiId : paiId);

  dialogo.querySelector('[data-titulo]').textContent =
    pasta ? 'Editar pasta' : paiId ? 'Nova subpasta' : 'Nova pasta';
  campos.nome.value = pasta?.nome ?? '';
  escolherCor(pasta?.cor ?? buscarItem(paiId)?.cor ?? CORES[0]);

  const permite = !herdado && pasta?.temGravacoes !== false;
  campos.temGravacoes.value = permite ? 'sim' : 'nao';
  dialogo.querySelector('[data-gravacoes]').disabled = Boolean(herdado);
  dialogo.querySelector('[data-ajuda]').textContent = herdado
    ? `Definido pela pasta "${herdado.nome}", que não tem gravações.`
    : 'Se "Não", as colunas de gravação não aparecem nos arquivos desta pasta nem nos das subpastas.'
      + (pasta ? ' Links já salvos ficam guardados e voltam a aparecer se você escolher "Sim".' : '');

  const editar = pasta && criarEdicao(pasta);
  abrir(dialogo, async () => {
    const valores = { nome: lerNome(campos), cor: campos.cor.value };
    // Com valor herdado, a escolha própria da pasta é mantida como estava.
    if (!herdado) valores.temGravacoes = campos.temGravacoes.value === 'sim';

    if (pasta) {
      await editar((base) => exigirItem(pasta.id, base), valores);
    } else {
      const nova = { id: novoId(), tipo: 'pasta', paiId, temGravacoes: null, ...valores };
      await alterar((base) => {
        if (paiId) exigirItem(paiId, base);
        base.itens.push(nova);
      });
      aoCriar?.(nova);
    }
  }, { proteger: true });
}

// ---------- Arquivo ----------

/** Sem "arquivo", cria um novo dentro de paiId. */
export function dialogoArquivo({ arquivo = null, paiId, aoCriar }) {
  const dialogo = porId('dialogo-arquivo');
  const campos = dialogo.querySelector('form').elements;

  dialogo.querySelector('[data-titulo]').textContent = arquivo ? 'Renomear arquivo' : 'Novo arquivo';
  campos.nome.value = arquivo?.nome ?? '';

  const editar = arquivo && criarEdicao(arquivo);
  abrir(dialogo, async () => {
    const nome = lerNome(campos);
    if (arquivo) {
      await editar((base) => exigirItem(arquivo.id, base), { nome });
    } else {
      const novo = { id: novoId(), tipo: 'arquivo', paiId, nome, fileiras: [] };
      await alterar((base) => {
        exigirItem(paiId, base);
        base.itens.push(novo);
      });
      aoCriar?.(novo);
    }
  }, { proteger: true });
}

// ---------- Fileira ----------

/** Sem "fileira", adiciona uma nova ao arquivo. */
export function dialogoFileira(arquivo, fileira = null) {
  const dialogo = porId('dialogo-fileira');
  const formulario = dialogo.querySelector('form');
  const campos = formulario.elements;
  const comGravacao = permiteGravacoes(arquivo.paiId);
  const automatica = !fileira && obterDados().configuracoes.aulaAutomatica;
  const travarAula = automatica && arquivo.fileiras.length > 0;

  formulario.reset();
  dialogo.querySelector('[data-titulo]').textContent = fileira ? 'Editar fileira' : 'Adicionar fileira';
  campos.aula.readOnly = travarAula;
  dialogo.querySelector('[data-ajuda-aula]').textContent = travarAula
    ? 'Preenchido automaticamente.'
    : automatica ? 'A numeração continua a partir deste número.' : '';

  // Campos desativados não são validados.
  const areaGravacao = dialogo.querySelector('[data-gravacao]');
  const areaLink = dialogo.querySelector('[data-link]');
  areaGravacao.hidden = !comGravacao;
  areaGravacao.disabled = !comGravacao;
  const atualizarLink = () => {
    areaLink.hidden = !comGravacao || campos.gravacao.value !== 'S';
    campos.linkGravacao.disabled = areaLink.hidden;
  };
  areaGravacao.onchange = atualizarLink;

  if (fileira) {
    campos.data.value = fileira.data;
    campos.aula.value = fileira.aula;
    campos.presenca.value = fileira.presenca ? 'presente' : 'falta';
    campos.conteudo.value = fileira.conteudo;
    if (fileira.gravacao !== null) campos.gravacao.value = fileira.gravacao ? 'S' : 'N';
    campos.linkGravacao.value = fileira.linkGravacao;
  } else if (automatica) {
    campos.aula.value = proximaAula(arquivo);
  }
  atualizarLink();

  const editar = fileira && criarEdicao(fileira);
  abrir(dialogo, async () => {
    const valores = {
      data: campos.data.value,
      aula: Number(campos.aula.value),
      presenca: campos.presenca.value === 'presente',
      conteudo: campos.conteudo.value.trim(),
    };
    // Em pasta sem gravações, o que já estava salvo na fileira não é alterado.
    if (comGravacao) {
      valores.gravacao = campos.gravacao.value === 'S';
      valores.linkGravacao = valores.gravacao ? normalizarLink(campos.linkGravacao.value) : '';
      if (valores.linkGravacao === null) {
        campos.linkGravacao.focus();
        throw new Error('O link da gravação não é válido. Exemplo: https://site.com/aula');
      }
    }

    if (fileira) {
      await editar((base) => exigirFileira(arquivo.id, fileira.id, base), valores);
      return;
    }
    const nova = { id: novoId(), gravacao: null, linkGravacao: '', ...valores };
    await alterar((base) => {
      const destino = exigirItem(arquivo.id, base);
      if (automatica && destino.fileiras.length > 0) nova.aula = proximaAula(destino);
      destino.fileiras.push(nova);
    });
  }, { proteger: true });
}

function exigirFileira(arquivoId, id, base) {
  const fileira = exigirItem(arquivoId, base).fileiras.find((atual) => atual.id === id);
  if (!fileira) throw new Error('Esta fileira não existe mais. Ela pode ter sido excluída em outro aparelho.');
  return fileira;
}

// ---------- Exclusão ----------

/** "retratar" descreve o que será excluído. Se isso mudar antes da confirmação, nada é excluído. */
function confirmarExclusao(titulo, mensagem, retratar, mudanca) {
  const dialogo = porId('dialogo-excluir');
  dialogo.querySelector('[data-titulo]').textContent = titulo;
  dialogo.querySelector('[data-mensagem]').textContent = mensagem;
  const mostrado = JSON.stringify(retratar(obterDados()));
  abrir(dialogo, () => alterar((base) => {
    if (JSON.stringify(retratar(base)) !== mostrado) {
      throw new Error('O conteúdo mudou em outro aparelho. Nada foi excluído. Cancele, confira e tente de novo.');
    }
    mudanca(base);
  }));
}

const contar = (quantidade, singular, plural) => `${quantidade} ${quantidade === 1 ? singular : plural}`;

export function excluirItem(item) {
  let mensagem;
  if (item.tipo === 'pasta') {
    const ids = idsComDescendentes(item.id);
    const dentro = obterDados().itens.filter((outro) => ids.has(outro.id) && outro.id !== item.id);
    const pastas = dentro.filter((outro) => outro.tipo === 'pasta').length;
    mensagem = dentro.length
      ? `A pasta contém ${contar(pastas, 'subpasta', 'subpastas')} e `
        + `${contar(dentro.length - pastas, 'arquivo', 'arquivos')}, que também serão excluídos. `
        + AVISO_DE_BACKUP
      : 'A pasta está vazia.';
  } else {
    mensagem = `A tabela tem ${contar(item.fileiras.length, 'fileira', 'fileiras')}. ${AVISO_DE_BACKUP}`;
  }

  const retratar = (base) => {
    const ids = idsComDescendentes(item.id, base);
    return base.itens.filter((outro) => ids.has(outro.id));
  };
  confirmarExclusao(`Excluir "${item.nome}"?`, mensagem, retratar, (base) => {
    const ids = idsComDescendentes(item.id, base);
    base.itens = base.itens.filter((outro) => !ids.has(outro.id));
  });
}

export function excluirFileira(arquivo, fileira) {
  confirmarExclusao(
    `Excluir a aula ${fileira.aula}?`,
    `A fileira do dia ${formatarData(fileira.data)} será excluída. `
      + `As outras aulas mantêm seus números. ${AVISO_DE_BACKUP}`,
    (base) => exigirFileira(arquivo.id, fileira.id, base),
    (base) => {
      const destino = exigirItem(arquivo.id, base);
      destino.fileiras = destino.fileiras.filter((item) => item.id !== fileira.id);
    },
  );
}

// ---------- Ajustes ----------

/** Cada ajuste é salvo assim que a chave é alterada. */
export function dialogoAjustes() {
  const dialogo = porId('dialogo-ajustes');
  for (const chave of dialogo.querySelectorAll('.chave')) {
    chave.checked = obterDados().configuracoes[chave.name] === true;
    chave.onchange = async () => {
      const valor = chave.checked;
      mostrarErro(dialogo, '');
      try {
        await alterar((base) => { base.configuracoes[chave.name] = valor; });
      } catch (erro) {
        chave.checked = !valor;
        mostrarErro(dialogo, erro.message);
      }
    };
  }
  abrir(dialogo);
}

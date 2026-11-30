// Conta Google, sincronização, conflitos e confirmação de exclusões.

import { chamar } from './api.js';
import { abrirPainel } from './formulario.js';
import { botao, criar, descreverResumo, formatarData, mostrarAviso, mostrarSucesso } from './util.js';

const botaoDeSituacao = document.getElementById('situacao');

// ---------- Configurar, conectar e sair ----------

const LINK_DO_CADASTRO = 'https://console.cloud.google.com/auth/overview/personal';
const LINK_DA_API = 'https://console.cloud.google.com/apis/library/drive.googleapis.com';

const link = (textContent, href) => criar('a', { textContent, href, target: '_blank', rel: 'noopener noreferrer' });

function configurarLogin() {
  abrirPainel({
    titulo: 'Configurar o login com Google',
    largo: true,
    corpo: [
      criar('p', {
        className: 'ajuda',
        textContent: 'Você só precisa fazer o cadastro uma vez, com a mesma conta do Google Drive que vai usar. '
          + 'Ele serve só para o Google identificar o aplicativo. Nos outros computadores, escolha o mesmo arquivo.',
      }),
      criar('ol', { className: 'passos' },
        criar('li', {}, 'Abra o ', link('cadastro no modo Pessoal', LINK_DO_CADASTRO),
          ' e crie ou escolha um projeto do modo Pessoal.'),
        criar('li', {}, 'Em "Application type" (tipo de aplicativo), escolha "Desktop app" (app para computador).'),
        criar('li', {}, 'Leia os termos. Se concordar, continue e clique em "Download JSON" antes de fechar a janela.'),
        criar('li', {}, 'Abra a ', link('Google Drive API', LINK_DA_API),
          ', confira se o mesmo projeto está selecionado e ative-a.'),
        criar('li', {}, 'Clique abaixo e escolha o arquivo baixado.')),
      criar('p', {
        className: 'ajuda',
        textContent: 'O aplicativo guarda uma cópia criptografada. Guarde o arquivo original em um lugar seguro '
          + 'para usar no outro computador e não o envie para ninguém.',
      }),
    ],
    fechar: 'Cancelar',
    botoes: [{
      texto: 'Escolher arquivo JSON',
      classe: 'principal',
      acao: async () => {
        if (!await chamar('configurarLogin')) return false;
        mostrarSucesso('Arquivo do Google aceito. Agora você já pode entrar.');
        return true;
      },
    }],
  });
}

function confirmarConexao(resposta) {
  const { email, nuvem, local, contaAtual, jaExiste } = resposta;
  const nuvemVazia = !nuvem.pastas && !nuvem.arquivos;
  let decidiu = false;

  const concluir = async (juntar) => {
    const { aviso } = await chamar('confirmarConexao', { juntar });
    decidiu = true;
    if (aviso) mostrarAviso(aviso);
    else mostrarSucesso(`Conta ${email} conectada.`);
  };

  const textos = [`No Google Drive de ${email}: ${nuvemVazia ? 'nenhum dado ainda' : descreverResumo(nuvem)}.`];
  if (nuvem.incompleto) textos.push('Parte do histórico ainda não chegou ao Google Drive. Este resumo pode estar incompleto.');
  if (local) textos.push(`Somente neste computador: ${descreverResumo(local)}.`);
  if (contaAtual) {
    textos.push(`Os dados de ${contaAtual} não serão misturados. Eles continuam guardados neste computador `
      + 'e voltam a aparecer quando você entrar nessa conta.');
  }
  if (jaExiste) textos.push('Este computador já tem dados guardados dessa conta, que também serão usados.');

  const explicacao = local
    ? 'Ao juntar, seus dados serão enviados para essa conta. Se houver diferenças no mesmo item, você escolhe '
      + 'qual versão manter. Sem juntar, os dados atuais continuam guardados e fora da conta.'
    : 'Os dados exibidos passarão a ser os dessa conta.';

  abrirPainel({
    titulo: 'Conectar esta conta?',
    largo: true,
    corpo: [
      ...textos.map((textContent) => criar('p', { textContent })),
      criar('p', { className: 'ajuda', textContent: explicacao }),
    ],
    fechar: 'Cancelar',
    botoes: local
      ? [
        { texto: 'Não juntar', acao: () => concluir(false) },
        { texto: 'Juntar e conectar', classe: 'principal', acao: () => concluir(true) },
      ]
      : [{ texto: 'Conectar', classe: 'principal', acao: () => concluir(false) }],
    aoFechar: () => { if (!decidiu) chamar('cancelarConexao'); },
  });
}

function conectar() {
  const { dialogo } = abrirPainel({
    titulo: 'Entrar com Google',
    corpo: [
      criar('p', { textContent: 'Continue o login no navegador que foi aberto.' }),
      criar('p', {
        className: 'ajuda',
        textContent: 'O aplicativo não vê sua senha e só acessa os arquivos que ele mesmo cria no Google Drive. '
          + 'Marque essa permissão na tela do Google. Nada será enviado antes da sua confirmação. '
          + 'O nome deste computador aparecerá no histórico.',
      }),
    ],
    fechar: 'Cancelar',
    aoFechar: () => { if (!terminou) chamar('cancelarConexao'); },
  });
  let terminou = false;

  chamar('conectar').then((resposta) => {
    if (!dialogo.open) return;
    terminou = true;
    dialogo.close();
    if (resposta.situacao === 'confirmar') confirmarConexao(resposta);
    else mostrarSucesso('Conta conectada de novo.');
  }).catch((erro) => {
    terminou = true;
    if (dialogo.open) dialogo.close();
    if (erro.codigo !== 'cancelado') mostrarAviso(erro.message);
  });
}

function sair({ email, pendentes }) {
  const apagar = criar('input', { type: 'checkbox' });
  abrirPainel({
    titulo: `Sair de ${email}?`,
    corpo: [
      criar('p', {
        textContent: 'Por padrão, os dados continuam neste computador e voltam a sincronizar quando você entrar de novo.',
      }),
      ...(pendentes ? [criar('p', {
        className: 'erro',
        textContent: 'Há alterações que ainda não foram enviadas. Se você remover os dados deste computador, elas serão perdidas.',
      })] : []),
      criar('label', { className: 'escolha' }, apagar, criar('span', {},
        criar('strong', { textContent: 'Remover os dados e os backups desta conta deste computador' }),
        criar('small', {
          className: 'ajuda',
          textContent: 'Use em um computador compartilhado. Não dá para desfazer. O que já foi enviado continua no Google Drive.',
        }))),
      criar('p', {
        className: 'ajuda',
        textContent: 'Os outros aparelhos continuam conectados. Para cancelar o acesso de todos, use as configurações '
          + 'de segurança da sua Conta Google.',
      }),
    ],
    fechar: 'Cancelar',
    botoes: [{
      texto: 'Sair da conta',
      classe: 'perigo',
      // Se surgir uma alteração depois deste aviso, o programa recusa e o aviso precisa ser reaberto.
      acao: () => chamar('sair', { apagar: apagar.checked, perderPendentes: apagar.checked && pendentes > 0 }),
    }],
  });
}

// ---------- Conflitos ----------

const NOMES_DOS_CAMPOS = {
  nome: 'Nome', cor: 'Cor', temGravacoes: 'Contém gravações', data: 'Data', aula: 'Aula',
  presenca: 'Presença', conteudo: 'Conteúdo abordado', gravacao: 'Gravação',
  aulaAutomatica: 'Número da aula preenche sozinho',
};

function descreverValor(campo, valor) {
  if (campo === 'gravacao') {
    if (valor.tem === null) return 'Não informada';
    return valor.tem ? `Sim ${valor.link || '(sem link)'}` : 'Não';
  }
  if (campo === 'presenca') return valor ? 'Presente' : 'Falta';
  if (campo === 'data') return formatarData(valor);
  if (valor === true) return 'Sim';
  if (valor === false) return 'Não';
  if (valor === null) return 'Definido pela pasta principal';
  return String(valor) || '(vazio)';
}

function descreverConflito(conflito, resolver) {
  const { id, local, tipo } = conflito;
  if (tipo === 'exclusao') {
    return criar('li', { className: 'conflito' },
      criar('strong', { textContent: local }),
      criar('p', {
        textContent: `Foi excluído em ${conflito.aparelhos.join(' e ')}, mas recebeu mudanças em outro aparelho. `
          + 'Tudo foi mantido até você decidir.',
      }),
      criar('div', { className: 'botoes' },
        botao('Manter', () => resolver(id, 'manter')),
        botao('Excluir tudo', () => resolver(id, 'excluir'), 'perigo')));
  }
  return criar('li', { className: 'conflito' },
    criar('strong', { textContent: `${local}: ${NOMES_DOS_CAMPOS[conflito.campo] ?? conflito.campo}` }),
    ...conflito.opcoes.map(({ valor, aparelho }, indice) => {
      const emUso = JSON.stringify(valor) === JSON.stringify(conflito.atual);
      return criar('div', { className: 'versao' },
        criar('div', {},
          criar('small', { className: 'ajuda', textContent: emUso ? `${aparelho} · em uso agora` : aparelho }),
          criar('p', { textContent: descreverValor(conflito.campo, valor) })),
        botao('Usar esta', () => resolver(id, indice)));
    }));
}

async function abrirConflitos() {
  const lista = criar('ul', { className: 'lista' });
  const painel = abrirPainel({
    titulo: 'Conflitos para revisar',
    largo: true,
    corpo: [
      criar('p', {
        className: 'ajuda',
        textContent: 'O mesmo item mudou em mais de um aparelho antes da sincronização. Nenhuma versão foi perdida.',
      }),
      lista,
    ],
  });

  const desenhar = (conflitos) => {
    if (!conflitos.length) painel.dialogo.close();
    lista.replaceChildren(...conflitos.map((conflito) => descreverConflito(conflito, resolver)));
  };
  const resolver = (id, escolha) => painel.executar(async () => {
    // As opções podem ter mudado por causa da sincronização. Só vale a escolha feita sobre o que está na tela.
    const atuais = (await chamar('estado')).conflitos;
    const igual = (conflito) => conflito?.id === id;
    if (JSON.stringify(atuais.find(igual)) !== JSON.stringify(mostrados.find(igual))) {
      mostrados = atuais;
      desenhar(atuais);
      throw new Error('As opções mudaram por causa da sincronização. Confira e escolha de novo.');
    }
    await chamar('resolverConflito', id, escolha);
    mostrados = (await chamar('estado')).conflitos;
    desenhar(mostrados);
    return false;
  });

  let mostrados = (await chamar('estado')).conflitos;
  desenhar(mostrados);
}

// ---------- Exclusões e problemas ----------

function abrirExclusoes({ codigo, quantidade, nomes }) {
  const decidir = (acao) => chamar('sincronizar', { decisao: { codigo, acao } });
  abrirPainel({
    titulo: 'Muitas exclusões vindas de outro aparelho',
    largo: true,
    corpo: [
      criar('p', { textContent: `Outro aparelho excluiu ${quantidade} itens (pastas, arquivos e fileiras). Nada foi excluído aqui ainda.` }),
      ...(nomes.length ? [criar('p', { textContent: `Entre eles: ${nomes.join(', ')}.` })] : []),
      criar('p', {
        className: 'ajuda',
        textContent: 'Se você não fez essas exclusões, escolha "Manter os dados": os itens também voltam nos outros '
          + 'aparelhos. Nos dois casos, um backup é criado antes de qualquer mudança nos dados daqui.',
      }),
    ],
    fechar: 'Decidir depois',
    botoes: [
      { texto: 'Aplicar exclusões', classe: 'perigo', acao: () => decidir('aplicar') },
      { texto: 'Manter os dados', classe: 'principal', acao: () => decidir('manter') },
    ],
  });
}

function abrirNuvemIncompleta({ mensagem }) {
  abrirPainel({
    titulo: 'Faltam arquivos no Google Drive',
    corpo: [
      criar('p', { textContent: mensagem }),
      criar('p', {
        className: 'ajuda',
        textContent: 'Se os arquivos foram para a lixeira do Drive, restaure-os e sincronize de novo. '
          + 'Reenviar só acrescenta o que falta e não apaga nada.',
      }),
    ],
    fechar: 'Cancelar',
    botoes: [{
      texto: 'Reenviar deste computador',
      classe: 'principal',
      acao: () => chamar('sincronizar', { reenviar: true }),
    }],
  });
}

const textoDosPendentes = (quantidade) => (
  quantidade === 1 ? '1 gravação para enviar' : `${quantidade} gravações para enviar`
);

/** O que mostrar no rodapé: primeiro o que precisa de uma decisão do usuário. */
function escolherSituacao({ conta, conflitos, sincronizacao, avisoDeBackup }, abrirAjustes) {
  if (sincronizacao?.situacao === 'confirmar') {
    return ['Confirme as exclusões', 'atencao', () => abrirExclusoes(sincronizacao.exclusoes)];
  }
  if (sincronizacao?.erro?.codigo === 'nuvem-incompleta') {
    return ['Faltam arquivos no Drive', 'atencao', () => abrirNuvemIncompleta(sincronizacao.erro)];
  }
  if (conflitos.length) {
    const texto = conflitos.length === 1 ? '1 conflito para revisar' : `${conflitos.length} conflitos para revisar`;
    return [texto, 'atencao', abrirConflitos];
  }
  if (avisoDeBackup) return ['Falha ao criar o backup', 'atencao', abrirAjustes];
  if (!conta) return null;
  if (conta.avisos.length) return ['Há avisos da sincronização', 'atencao', abrirAjustes];
  if (!conta.conectada) return ['Conta desconectada', 'atencao', abrirAjustes];
  if (sincronizacao.erro) {
    const semInternet = sincronizacao.erro.codigo === 'sem-internet';
    return [semInternet ? 'Sem internet' : 'Problema ao sincronizar', semInternet ? '' : 'atencao', abrirAjustes];
  }
  if (sincronizacao.situacao === 'sincronizando') return ['Sincronizando...', '', abrirAjustes];
  if (conta.pendentes) return [textoDosPendentes(conta.pendentes), '', abrirAjustes];
  return [sincronizacao.ultima ? 'Sincronizado' : 'Aguardando sincronização', '', abrirAjustes];
}

export function desenharSituacao(estado, abrirAjustes) {
  const situacao = escolherSituacao(estado, abrirAjustes);
  botaoDeSituacao.hidden = !situacao;
  if (!situacao) return;
  const [texto, classe, acao] = situacao;
  botaoDeSituacao.textContent = texto;
  botaoDeSituacao.className = `situacao ${classe}`;
  botaoDeSituacao.onclick = () => Promise.resolve(acao()).catch((erro) => mostrarAviso(erro.message));
}

/** Monta esta parte dos Ajustes. */
export function desenharConta(area, estado, tentar) {
  const { conta, sincronizacao, conflitos, loginConfigurado } = estado;
  const partes = [criar('h3', { textContent: 'Sincronização com Google Drive' })];
  const texto = (textContent, className = 'ajuda') => partes.push(criar('p', { textContent, className }));
  const botoes = [];
  const botaoConectar = (nome) => {
    if (loginConfigurado) botoes.push(botao(nome, () => tentar(conectar)));
    else botoes.push(botao('Configurar login com Google', configurarLogin));
    // Com a conta conectada, é preciso sair antes de trocar o arquivo.
    if (loginConfigurado && !conta?.conectada) botoes.push(botao('Trocar arquivo do Google', configurarLogin));
  };

  if (!conta) {
    texto('Opcional. Use os mesmos dados no Windows e no Mac com sua conta Google. Sem conta, tudo fica só neste computador.');
    botaoConectar('Entrar com Google');
  } else {
    texto(conta.email, 'conta');
    if (!conta.conectada) {
      texto('Desconectada. Suas alterações são salvas neste computador e serão enviadas quando você entrar de novo.');
    } else if (sincronizacao.erro) {
      texto(sincronizacao.erro.mensagem, 'erro');
    }
    if (conta.conectada && sincronizacao.ultima) {
      texto(`Última sincronização: ${new Date(sincronizacao.ultima).toLocaleString('pt-BR')}`);
    }
    if (conta.pendentes) texto(textoDosPendentes(conta.pendentes));
    if (sincronizacao?.aguardando) texto('Aguardando partes do histórico que outro aparelho ainda não enviou.');

    if (conta.avisos.length) {
      partes.push(criar('ul', { className: 'avisos' }, ...conta.avisos.map((textContent) => criar('li', { textContent }))));
      botoes.push(botao('Limpar avisos', () => tentar(() => chamar('limparAvisos'))));
    }
    if (conflitos.length) botoes.push(botao('Revisar conflitos', () => tentar(abrirConflitos)));
    if (sincronizacao?.exclusoes) {
      botoes.push(botao('Revisar exclusões', () => abrirExclusoes(sincronizacao.exclusoes)));
    }
    if (conta.conectada) {
      if (sincronizacao.erro?.codigo === 'nuvem-incompleta') {
        botoes.push(botao('Resolver arquivos que faltam', () => abrirNuvemIncompleta(sincronizacao.erro)));
      }
      botoes.push(botao('Sincronizar agora', () => tentar(() => chamar('sincronizar'))));
      botaoConectar(sincronizacao.erro?.codigo === 'login-necessario' ? 'Entrar de novo' : 'Trocar de conta');
      botoes.push(botao('Sair', () => sair(conta)));
    } else {
      botaoConectar('Entrar com Google');
      botoes.push(botao('Usar dados sem conta', () => tentar(() => chamar('usarLocal'))));
      botoes.push(botao('Remover deste computador', () => sair(conta)));
    }
  }
  area.replaceChildren(...partes, criar('div', { className: 'botoes' }, ...botoes));
}

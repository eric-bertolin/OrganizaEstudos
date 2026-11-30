// Login, quedas de internet, trocas de conta e falhas no meio da sincronização.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Aplicativo } from '../src/nucleo/aplicativo.js';
import { interpretarCliente } from '../src/nuvem/clienteGoogle.js';
import { entrarComGoogle } from '../src/nuvem/loginGoogle.js';
import { GoogleDrive } from '../src/nuvem/googleDrive.js';
import { arquivo, banco, editar, fileira, item, pasta, pastaTemporaria } from './apoio/ambiente.js';
import { CLIENTE, iniciarGoogleFalso } from './apoio/googleFalso.js';

const semEspera = async () => {};
const inicial = () => banco(pasta('p'), arquivo('a', 'p', [fileira('f1', 1), fileira('f2', 2)]));

async function criarGoogle(t) {
  const google = await iniciarGoogleFalso();
  t.after(() => google.parar());
  return google;
}

/** Cofre falso, que só abre o que foi guardado no mesmo computador. */
function criarCofre(computador) {
  return {
    disponivel: () => true,
    cifrar: (texto) => Buffer.from(`${computador}|${texto}`).toString('base64'),
    decifrar: (texto) => {
      const [dono, ...resto] = Buffer.from(texto, 'base64').toString().split('|');
      if (dono !== computador) throw new Error('de outro computador');
      return resto.join('|');
    },
  };
}

function criarAplicativo(t, google, nome, {
  base = pastaTemporaria(t), conteudo = banco(), clienteEmbutido = CLIENTE,
} = {}) {
  const aplicativo = new Aplicativo({
    base: path.join(base, 'app'),
    pastaDeBackups: path.join(base, 'backups'),
    aparelho: nome,
    cofre: criarCofre(nome),
    esperar: semEspera,
    clienteEmbutido,
    entrar: ({ cliente, sinal }) => entrarComGoogle({
      cliente, enderecos: google.enderecos, sinal, abrirNavegador: (url) => fetch(url).then(() => {}),
    }),
    criarNuvem: ({ cliente, credenciais, sinal }) => new GoogleDrive({
      credenciais, cliente, enderecos: google.enderecos, sinal, esperar: semEspera,
    }),
  });
  aplicativo.pastaDoTeste = base;
  if (aplicativo.abrir().situacao === 'novo') aplicativo.comecar(conteudo);
  return aplicativo;
}

async function conectar(aplicativo, juntar = true) {
  const resposta = await aplicativo.conectar();
  if (resposta.situacao === 'confirmar') aplicativo.confirmarConexao({ juntar });
  await aplicativo.sincronizar();
  return resposta;
}

const situacao = (aplicativo) => aplicativo.estado().sincronizacao.situacao;
const codigoDoErro = (aplicativo) => aplicativo.estado().sincronizacao.erro?.codigo;

async function sincronizarTodos(...aplicativos) {
  for (let rodada = 0; rodada < 2; rodada++) {
    for (const aplicativo of aplicativos) {
      await aplicativo.sincronizar();
      assert.equal(situacao(aplicativo), 'ok', aplicativo.estado().sincronizacao.erro?.mensagem);
    }
  }
}

async function criarPar(t, google) {
  const windows = criarAplicativo(t, google, 'Windows', { conteudo: inicial() });
  await conectar(windows);
  const mac = criarAplicativo(t, google, 'Mac');
  await conectar(mac);
  assert.deepEqual(mac.repositorio.conteudo, windows.repositorio.conteudo);
  return [windows, mac];
}

const renomear = (aplicativo, id, nome) => editar(aplicativo.repositorio, (dados, buscar) => { buscar(id).nome = nome; });

// ---------- Login ----------

test('o login usa PKCE, só a permissão limitada e um retorno local', async (t) => {
  const google = await criarGoogle(t);
  let url;
  const credenciais = await entrarComGoogle({
    cliente: CLIENTE,
    enderecos: google.enderecos,
    abrirNavegador: async (endereco) => {
      url = new URL(endereco);
      // Um pedido com o código errado é ignorado e não interrompe o login.
      const falso = await fetch(`${url.searchParams.get('redirect_uri')}?code=falso&state=errado`);
      assert.equal(falso.status, 404);
      await fetch(endereco);
    },
  });
  assert.ok(credenciais.refresh_token);
  assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.file');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.match(url.searchParams.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.ok(!url.href.includes(CLIENTE.client_secret));
});

const arquivoDoGoogle = (cliente) => JSON.stringify({ installed: { ...cliente, project_id: 'x' } });

test('o arquivo do Google é conferido, e os erros não mostram o conteúdo', () => {
  assert.deepEqual(interpretarCliente(arquivoDoGoogle(CLIENTE)), CLIENTE);
  const semSegredo = { client_id: CLIENTE.client_id };
  assert.deepEqual(interpretarCliente(arquivoDoGoogle(semSegredo)), semSegredo);

  const invalidos = [
    'não é json segredo-de-teste',
    'null',
    '{}',
    JSON.stringify({ web: CLIENTE }),
    arquivoDoGoogle({ ...CLIENTE, client_id: 'COLE_AQUI.apps.googleusercontent.com' }),
    arquivoDoGoogle({ ...CLIENTE, client_id: 'outro.exemplo.com' }),
    arquivoDoGoogle({ ...CLIENTE, client_secret: 5 }),
  ];
  for (const texto of invalidos) {
    assert.throws(() => interpretarCliente(texto), (erro) => (
      erro.codigo === 'arquivo-do-google' && !erro.message.includes(CLIENTE.client_secret)
    ), texto);
  }
});

for (const cliente of [CLIENTE, { client_id: CLIENTE.client_id }]) {
  const tipo = cliente.client_secret ? 'com' : 'sem';
  test(`escolher o arquivo ${tipo} segredo permite entrar, e ele fica guardado com criptografia`, async (t) => {
    const google = await criarGoogle(t);
    google.cliente = cliente;
    const aplicativo = criarAplicativo(t, google, 'Windows', { conteudo: inicial(), clienteEmbutido: null });
    assert.equal(aplicativo.estado().loginConfigurado, false);
    await assert.rejects(aplicativo.conectar(), { codigo: 'nao-configurado' });

    aplicativo.configurarLogin(arquivoDoGoogle(cliente));
    await conectar(aplicativo);
    assert.equal(situacao(aplicativo), 'ok');
    const guardado = fs.readFileSync(path.join(aplicativo.base, 'credenciais', 'cliente.bin'), 'utf8');
    assert.ok(!guardado.includes(cliente.client_id));

    const reaberto = criarAplicativo(t, google, 'Windows', { base: aplicativo.pastaDoTeste, clienteEmbutido: null });
    assert.equal(reaberto.conectado, true);
    await reaberto.sincronizar();
    assert.equal(situacao(reaberto), 'ok');
  });
}

test('trocar o arquivo do Google exige sair, pede novo login e mantém os dados e as pendências', async (t) => {
  const google = await criarGoogle(t);
  const aplicativo = criarAplicativo(t, google, 'Windows', { conteudo: inicial() });
  await conectar(aplicativo);
  renomear(aplicativo, 'p', 'Pendente');
  const outro = { client_id: 'outro.apps.googleusercontent.com', client_secret: 'outro-segredo' };
  assert.throws(() => aplicativo.configurarLogin(arquivoDoGoogle(outro)), { codigo: 'conectado' });

  // Um arquivo inválido não substitui o que já funciona.
  aplicativo.sair();
  assert.throws(() => aplicativo.configurarLogin('{}'), { codigo: 'arquivo-do-google' });
  assert.equal(aplicativo.estado().loginConfigurado, true);

  aplicativo.configurarLogin(arquivoDoGoogle(outro));
  assert.equal(aplicativo.conectado, false);
  assert.equal(aplicativo.estado().conta.pendentes, 1);
  google.cliente = outro;
  await conectar(aplicativo);
  assert.equal(situacao(aplicativo), 'ok');
  assert.equal(aplicativo.estado().conta.pendentes, 0);
  assert.equal(item(aplicativo.repositorio, 'p').nome, 'Pendente');
});

test('uma autorização feita com outra identificação não é usada', async (t) => {
  const google = await criarGoogle(t);
  const aplicativo = criarAplicativo(t, google, 'Windows', { conteudo: inicial() });
  await conectar(aplicativo);
  const outro = { client_id: 'outro.apps.googleusercontent.com' };
  const reaberto = criarAplicativo(t, google, 'Windows', { base: aplicativo.pastaDoTeste, clienteEmbutido: outro });
  assert.equal(reaberto.conectado, false);
  assert.equal(reaberto.repositorio.conteudo.itens.length, 2);
});

test('login sem a permissão do Drive marcada ou cancelado não muda nada', async (t) => {
  const google = await criarGoogle(t);
  const aplicativo = criarAplicativo(t, google, 'Windows', { conteudo: inicial() });
  google.permissaoConcedida = 'openid';
  await assert.rejects(aplicativo.conectar(), { codigo: 'sem-permissao' });

  aplicativo.entrar = ({ sinal }) => entrarComGoogle({
    cliente: CLIENTE, enderecos: google.enderecos, sinal, abrirNavegador: async () => {},
  });
  const espera = aplicativo.conectar();
  setTimeout(() => aplicativo.cancelarConexao(), 50);
  await assert.rejects(espera, { codigo: 'cancelado' });
  assert.equal(aplicativo.estado().conta, null);
  assert.equal(aplicativo.repositorio.conteudo.itens.length, 2);
});

test('primeira conexão mostra o resumo e não envia nada antes da confirmação', async (t) => {
  const google = await criarGoogle(t);
  const aplicativo = criarAplicativo(t, google, 'Windows', { conteudo: inicial() });
  const resposta = await aplicativo.conectar();
  assert.equal(resposta.email, 'a@exemplo.com');
  assert.deepEqual(resposta.local, { pastas: 1, arquivos: 1, fileiras: 2 });
  assert.equal(google.arquivos.length, 0);

  aplicativo.cancelarConexao();
  assert.throws(() => aplicativo.confirmarConexao({ juntar: true }), { codigo: 'cancelado' });
  assert.equal(aplicativo.repositorio.conteudo.itens.length, 2);
});

test('a autorização fica criptografada e fora dos dados e dos backups', async (t) => {
  const google = await criarGoogle(t);
  const aplicativo = criarAplicativo(t, google, 'Windows', { conteudo: inicial() });
  await conectar(aplicativo);
  const [autorizacao] = google.autorizacoes.keys();
  const arquivos = fs.readdirSync(aplicativo.pastaDoTeste, { recursive: true, withFileTypes: true })
    .filter((entrada) => entrada.isFile());
  assert.ok(arquivos.length >= 4);
  for (const { parentPath, name } of arquivos) {
    assert.ok(!fs.readFileSync(path.join(parentPath, name), 'utf8').includes(autorizacao), name);
  }
});

// ---------- Sincronização ----------

test('dois aparelhos sincronizam pelo Drive, com várias páginas de arquivos', async (t) => {
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  for (let i = 0; i < 5; i++) {
    renomear(windows, 'p', `Nome ${i}`);
    await windows.sincronizar();
  }
  renomear(mac, 'a', 'Nome do Mac');
  await sincronizarTodos(mac, windows);
  assert.deepEqual(mac.repositorio.conteudo, windows.repositorio.conteudo);
  assert.equal(item(mac.repositorio, 'p').nome, 'Nome 4');
  assert.equal(item(windows.repositorio, 'a').nome, 'Nome do Mac');
});

test('dois aparelhos sincronizando ao mesmo tempo não sobrescrevem nada', async (t) => {
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  renomear(windows, 'p', 'W');
  renomear(mac, 'p', 'M');
  await Promise.all([windows.sincronizar(), mac.sincronizar()]);
  await sincronizarTodos(windows, mac);
  assert.deepEqual(mac.repositorio.conteudo, windows.repositorio.conteudo);
  assert.equal(windows.estado().conflitos.length, 1);
  assert.equal(mac.estado().conflitos.length, 1);
});

test('edição feita durante a sincronização não se perde', async (t) => {
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  renomear(windows, 'p', 'Antes');
  let editou = false;
  google.falha = ({ momento, caminho }) => {
    if (momento === 'depois' && caminho.startsWith('/envio/sessao/') && !editou) {
      editou = true;
      renomear(windows, 'a', 'Durante');
    }
  };
  await windows.sincronizar();
  assert.ok(editou);
  assert.equal(windows.estado().conta.pendentes, 1);
  await sincronizarTodos(windows, mac);
  assert.equal(item(mac.repositorio, 'a').nome, 'Durante');
});

test('muitas exclusões vindas do Drive esperam a decisão do usuário', async (t) => {
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  editar(windows.repositorio, (dados) => { dados.itens = []; });
  await windows.sincronizar();
  await mac.sincronizar();
  assert.equal(situacao(mac), 'confirmar');
  assert.equal(mac.repositorio.conteudo.itens.length, 2);

  const { codigo } = mac.estado().sincronizacao.exclusoes;
  await mac.sincronizar({ decisao: { codigo, acao: 'manter' } });
  assert.equal(situacao(mac), 'ok');
  await sincronizarTodos(windows, mac);
  assert.equal(windows.repositorio.conteudo.itens.length, 2);
});

test('compactação reduz os arquivos sem perder histórico, e um aparelho novo recebe tudo', async (t) => {
  const google = await criarGoogle(t);
  const [windows] = await criarPar(t, google);
  for (let i = 0; i < 25; i++) {
    renomear(windows, 'p', `Nome ${i}`);
    await windows.sincronizar();
    assert.equal(situacao(windows), 'ok');
  }
  assert.ok(google.visiveis().length < 15);
  const notebook = criarAplicativo(t, google, 'Notebook');
  await conectar(notebook);
  assert.deepEqual(notebook.repositorio.conteudo, windows.repositorio.conteudo);
  assert.equal(notebook.repositorio.sincronizacao.lotes.length, windows.repositorio.sincronizacao.lotes.length);
});

// ---------- Quedas de internet e falhas ----------

test('sem internet, dá para continuar usando e sincronizar depois de reabrir', async (t) => {
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  google.falha = () => 'derrubar';
  renomear(windows, 'p', 'Sem internet');
  await windows.sincronizar();
  assert.equal(codigoDoErro(windows), 'sem-internet');
  assert.equal(windows.estado().conta.pendentes, 1);

  const reaberto = criarAplicativo(t, google, 'Windows', { base: windows.pastaDoTeste });
  assert.equal(item(reaberto.repositorio, 'p').nome, 'Sem internet');
  google.falha = null;
  await sincronizarTodos(reaberto, mac);
  assert.equal(item(mac.repositorio, 'p').nome, 'Sem internet');
});

test('queda em cada etapa, antes ou depois de o Drive responder: nada se perde nem se repete', async (t) => {
  // Descobre quantos pedidos uma sincronização faz, para interromper cada um deles.
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  let interrupcoes = 0;

  for (const momento of ['antes', 'depois']) {
    for (let etapa = 1; etapa <= 12; etapa++) {
      renomear(windows, 'p', `W ${momento} ${etapa}`);
      renomear(mac, 'a', `M ${momento} ${etapa}`);
      await mac.sincronizar();

      const inicio = google.pedidos.length;
      let interrompeu = false;
      // A queda continua até o fim da rodada, então tentar de novo não resolve.
      google.falha = (pedido) => {
        if (interrompeu) return 'derrubar';
        if (pedido.momento !== momento || pedido.n - inicio !== etapa) return null;
        interrompeu = true;
        return 'derrubar';
      };
      await windows.sincronizar();
      google.falha = null;
      if (interrompeu) interrupcoes++;

      await sincronizarTodos(windows, mac);
      assert.equal(item(mac.repositorio, 'p').nome, `W ${momento} ${etapa}`);
      assert.equal(item(windows.repositorio, 'a').nome, `M ${momento} ${etapa}`);
      assert.deepEqual(mac.repositorio.conteudo, windows.repositorio.conteudo);
      assert.equal(windows.estado().conflitos.length, 0);
      assert.equal(windows.estado().conta.pendentes, 0);
    }
  }
  assert.ok(interrupcoes >= 10, `só ${interrupcoes} interrupções aconteceram`);
});

test('se o programa fecha depois do envio e antes de confirmar, a próxima abertura reconhece o envio', async (t) => {
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  renomear(windows, 'p', 'Enviado');
  const antes = google.visiveis().length;
  t.mock.method(windows.repositorio, 'confirmarEnvio', () => { throw new Error('programa encerrado'); });
  await windows.sincronizar();
  assert.equal(google.visiveis().length, antes + 1);

  const reaberto = criarAplicativo(t, google, 'Windows', { base: windows.pastaDoTeste });
  assert.equal(reaberto.estado().conta.pendentes, 1);
  await sincronizarTodos(reaberto, mac);
  assert.equal(google.visiveis().length, antes + 1);
  assert.equal(reaberto.estado().conta.pendentes, 0);
  assert.equal(item(mac.repositorio, 'p').nome, 'Enviado');
});

test('queda durante a compactação não perde histórico', async (t) => {
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  let descartes = 0;
  google.falha = ({ momento, metodo }) => (
    metodo === 'PATCH' && momento === 'antes' && ++descartes === 5 ? 'derrubar' : null
  );
  for (let i = 0; i < 24; i++) {
    renomear(windows, 'p', `Nome ${i}`);
    await windows.sincronizar();
  }
  assert.ok(descartes >= 5);
  google.falha = null;
  await sincronizarTodos(windows, mac);
  assert.equal(item(mac.repositorio, 'p').nome, 'Nome 23');
});

const falhasDoDrive = [
  [{ status: 403, motivo: 'storageQuotaExceeded' }, 'sem-espaco'],
  [{ status: 403, motivo: 'userRateLimitExceeded' }, 'limite'],
  [{ status: 429 }, 'limite'],
  [{ status: 503 }, 'servico-indisponivel'],
  [{ status: 403, motivo: 'domainPolicy' }, 'acesso-negado'],
  [{ status: 403, motivo: 'accessNotConfigured' }, 'api-desativada'],
];
for (const [falha, codigo] of falhasDoDrive) {
  test(`erro ${falha.status} ${falha.motivo ?? ''} do Drive vira "${codigo}" e mantém as alterações na fila`, async (t) => {
    const google = await criarGoogle(t);
    const [windows, mac] = await criarPar(t, google);
    renomear(windows, 'p', 'Pendente');
    google.falha = ({ momento, caminho }) => (momento === 'antes' && caminho === '/envio/files' ? falha : null);
    await windows.sincronizar();
    assert.equal(codigoDoErro(windows), codigo);
    assert.equal(windows.estado().conta.pendentes, 1);
    google.falha = null;
    await sincronizarTodos(windows, mac);
    assert.equal(item(mac.repositorio, 'p').nome, 'Pendente');
  });
}

test('acesso cancelado no Google pede novo login, e reconectar envia o que faltava', async (t) => {
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  google.autorizacoes.clear();
  google.acessos.clear();
  renomear(windows, 'p', 'Depois de reconectar');
  await windows.sincronizar();
  assert.equal(codigoDoErro(windows), 'login-necessario');

  assert.equal((await conectar(windows)).situacao, 'conectado');
  await conectar(mac);
  await sincronizarTodos(windows, mac);
  assert.equal(item(mac.repositorio, 'p').nome, 'Depois de reconectar');
});

// ---------- Nuvem vazia, editada ou de versão mais nova ----------

test('nuvem esvaziada não apaga nada, e o usuário pode reenviar', async (t) => {
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  renomear(mac, 'a', 'Do Mac');
  await sincronizarTodos(mac, windows);
  for (const enviado of google.arquivos) enviado.trashed = true;

  await windows.sincronizar();
  assert.equal(codigoDoErro(windows), 'nuvem-incompleta');
  assert.equal(windows.repositorio.conteudo.itens.length, 2);
  assert.equal(google.visiveis().length, 0);

  await windows.sincronizar({ reenviar: true });
  assert.equal(situacao(windows), 'ok');
  await sincronizarTodos(mac, windows);
  const novo = criarAplicativo(t, google, 'Notebook');
  await conectar(novo);
  assert.deepEqual(novo.repositorio.conteudo, windows.repositorio.conteudo);
});

test('arquivo editado ou cortado no Drive é recusado sem mudar nada', async (t) => {
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  for (const estragar of [(texto) => texto.slice(0, -20), (texto) => texto.replace('Original', 'Adulterado')]) {
    renomear(windows, 'p', 'Original');
    await windows.sincronizar();
    const ultimo = google.visiveis().at(-1);
    const certo = ultimo.texto;
    ultimo.texto = estragar(certo);
    await mac.sincronizar();
    assert.equal(codigoDoErro(mac), 'historico-invalido');
    assert.notEqual(item(mac.repositorio, 'p').nome, 'Adulterado');
    ultimo.texto = certo;
    await sincronizarTodos(mac, windows);
    renomear(windows, 'p', 'Outro');
    await sincronizarTodos(windows, mac);
  }
});

test('aparelho com versão mais nova: este para e pede atualização', async (t) => {
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  renomear(windows, 'p', 'Novo formato');
  await windows.sincronizar();
  const ultimo = google.visiveis().at(-1);
  ultimo.texto = JSON.stringify({ ...JSON.parse(ultimo.texto), formato: 2 });
  await mac.sincronizar();
  assert.equal(codigoDoErro(mac), 'versao-nova');
  assert.equal(item(mac.repositorio, 'p').nome, 'Pasta p');
});

test('outros arquivos na pasta do Drive são ignorados', async (t) => {
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  const [original] = google.visiveis();
  google.arquivos.push({ ...original, id: 'copia', name: `Cópia de ${original.name}`, texto: 'qualquer coisa' });
  await sincronizarTodos(windows, mac);
});

// ---------- Trocas de conta ----------

test('trocar de conta não mistura os dados, e voltar traz tudo de volta', async (t) => {
  const google = await criarGoogle(t);
  const aplicativo = criarAplicativo(t, google, 'Windows', { conteudo: inicial() });
  await conectar(aplicativo);
  google.falha = () => 'derrubar';
  renomear(aplicativo, 'p', 'Pendente da conta A');
  await aplicativo.sincronizar();
  google.falha = null;

  aplicativo.sair();
  assert.equal(aplicativo.estado().conta.conectada, false);
  assert.equal(aplicativo.repositorio.conteudo.itens.length, 2);

  google.contaDoLogin = 'b';
  const resposta = await conectar(aplicativo, true); // mesmo pedindo para juntar
  assert.equal(resposta.local, null);
  assert.equal(resposta.contaAtual, 'a@exemplo.com');
  assert.equal(aplicativo.repositorio.conteudo.itens.length, 0);
  assert.equal(google.visiveis('b').length, 0);

  google.contaDoLogin = 'a';
  await conectar(aplicativo);
  assert.equal(item(aplicativo.repositorio, 'p').nome, 'Pendente da conta A');
  assert.equal(aplicativo.estado().conta.pendentes, 0);
});

test('depois de ir para a conta A, os dados locais não vão para a conta B', async (t) => {
  const google = await criarGoogle(t);
  const aplicativo = criarAplicativo(t, google, 'Windows', { conteudo: inicial() });
  await conectar(aplicativo);
  aplicativo.usarLocal();
  assert.equal(aplicativo.repositorio.conteudo.itens.length, 0);
  // O conteúdo anterior continua em um backup do espaço local.
  assert.ok(aplicativo.repositorio.armazenamento.listarBackups().some(({ resumo }) => resumo.fileiras === 2));
  google.contaDoLogin = 'b';
  await conectar(aplicativo);
  assert.equal(google.visiveis('b').length, 0);
});

test('uma tela desatualizada não salva os dados de uma conta em outra', async (t) => {
  const google = await criarGoogle(t);
  const aplicativo = criarAplicativo(t, google, 'Windows', { conteudo: inicial() });
  const antiga = aplicativo.repositorio.ler();
  await conectar(aplicativo, false);
  assert.throws(() => aplicativo.repositorio.salvar(antiga.dados, antiga.versao), { codigo: 'conflito' });
  assert.equal(aplicativo.repositorio.conteudo.itens.length, 0);
});

test('conectar sem juntar mantém os dados locais guardados', async (t) => {
  const google = await criarGoogle(t);
  const aplicativo = criarAplicativo(t, google, 'Windows', { conteudo: inicial() });
  await conectar(aplicativo, false);
  assert.equal(aplicativo.repositorio.conteudo.itens.length, 0);
  aplicativo.usarLocal();
  assert.equal(aplicativo.repositorio.conteudo.itens.length, 2);
});

test('credencial de outra conta no espaço errado é recusada antes de enviar ou receber', async (t) => {
  const google = await criarGoogle(t);
  const aplicativo = criarAplicativo(t, google, 'Windows', { conteudo: inicial() });
  await conectar(aplicativo);
  renomear(aplicativo, 'p', 'Particular');
  for (const acesso of google.acessos.keys()) google.acessos.set(acesso, 'b');
  await aplicativo.sincronizar();
  assert.equal(codigoDoErro(aplicativo), 'conta-trocada');
  assert.equal(google.visiveis('b').length, 0);
});

test('trocar de conta no meio de uma sincronização não mistura nada', async (t) => {
  const google = await criarGoogle(t);
  const [windows, mac] = await criarPar(t, google);
  renomear(mac, 'a', 'Do Mac');
  await mac.sincronizar();
  renomear(windows, 'p', 'Do Windows');

  let trocou = false;
  google.falha = ({ momento, caminho }) => {
    if (!trocou && momento === 'depois' && caminho.startsWith('/drive/files')) {
      trocou = true;
      windows.usarLocal();
    }
  };
  await windows.sincronizar();
  google.falha = null;
  assert.ok(trocou);
  assert.equal(windows.repositorio.conteudo.itens.length, 0);
  assert.equal(windows.estado().conta, null);

  await conectar(windows);
  await sincronizarTodos(windows, mac);
  assert.equal(item(mac.repositorio, 'p').nome, 'Do Windows');
  assert.equal(item(windows.repositorio, 'a').nome, 'Do Mac');
});

test('sair removendo os dados avisa sobre pendências e apaga banco, backups e acesso', async (t) => {
  const google = await criarGoogle(t);
  const aplicativo = criarAplicativo(t, google, 'Windows', { conteudo: inicial() });
  await conectar(aplicativo);
  const { pastaDeDados, pastaDeBackups } = aplicativo.estado();
  renomear(aplicativo, 'p', 'Pendente');
  assert.throws(() => aplicativo.sair({ apagar: true }), { codigo: 'ha-pendentes' });
  assert.ok(fs.existsSync(pastaDeDados));

  aplicativo.sair({ apagar: true, perderPendentes: true });
  assert.ok(!fs.existsSync(pastaDeDados));
  assert.ok(!fs.existsSync(pastaDeBackups));
  assert.equal(aplicativo.estado().conta, null);
  assert.ok(google.visiveis().length > 0);
  assert.equal(google.autorizacoes.size, 1); // os outros aparelhos continuam conectados

  await conectar(aplicativo);
  assert.equal(item(aplicativo.repositorio, 'p').nome, 'Pasta p');
});

test('se o config.json se perde, o aplicativo pergunta qual banco abrir', async (t) => {
  const google = await criarGoogle(t);
  const aplicativo = criarAplicativo(t, google, 'Windows', { conteudo: inicial() });
  await conectar(aplicativo);
  fs.writeFileSync(path.join(aplicativo.base, 'config.json'), 'x');
  const { situacao: resultado, espacos } = aplicativo.abrir();
  assert.equal(resultado, 'escolher');
  assert.deepEqual(espacos.map(({ nome }) => nome).sort(), ['Somente neste computador', 'a@exemplo.com'].sort());
});

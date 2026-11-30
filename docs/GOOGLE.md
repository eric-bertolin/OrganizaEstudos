# Login com Google

O aplicativo salva os dados direto no **seu Google Drive**. Não é preciso criar servidor nem banco. O Google só exige um cadastro que identifique o aplicativo, feito **uma vez**.

**Só você pode fazer o cadastro**, porque ele usa sua conta e exige aceitar os termos do Google. Os nomes das telas podem mudar.

## 1. Uso próprio: modo Pessoal (recomendado)

Neste modo, só a conta que criou o cadastro pode entrar. Não é preciso passar por verificação nem cadastrar usuários de teste, e o acesso não tem o limite de 7 dias do modo de teste ([documentação do Google](https://support.google.com/cloud/answer/15544987?hl=en)).

1. Abra o [cadastro no modo Pessoal](https://console.cloud.google.com/auth/overview/personal) com **a mesma conta do Drive que você vai usar**.
2. Crie ou escolha um projeto do modo Pessoal.
3. Em **Application type** (tipo de aplicativo), escolha **Desktop app** (app para computador). Não marque a opção de agente de IA.
4. Leia os termos. Se concordar, marque a caixa e clique em **Continue**.
5. Clique em **Download JSON** **antes de fechar a janela**. Depois, não dá para ver o segredo completo de novo.
6. Abra a [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com), confira se **o mesmo projeto** está selecionado e ative-a.
7. No aplicativo, abra **Ajustes > Configurar login com Google > Escolher arquivo JSON**.
8. Clique em **Entrar com Google** e use a mesma conta do cadastro.

O aplicativo guarda uma cópia do arquivo, criptografada para o seu usuário neste computador. **Não é preciso gerar o aplicativo de novo.**

**Guarde o arquivo original em um lugar seguro, fora do projeto**, e escolha **o mesmo arquivo** no outro computador. Um arquivo de outro projeto não encontraria os dados já enviados. Não envie o arquivo para ninguém nem o coloque no Git.

Vale saber:
- **O modo Pessoal é definitivo.** Para abrir o aplicativo a outras pessoas, é preciso criar outro projeto. Exporte seus dados antes de trocar.
- **O cadastro pode ser apagado após 6 meses sem uso.** O Google avisa 30 dias antes, e dá para restaurá-lo em até 30 dias depois da exclusão.
- **Para trocar o arquivo**, saia da conta sem remover os dados e clique em **Trocar arquivo do Google**. Depois, entre de novo.

### Se não funcionar

| O que aparece | O que fazer |
|---|---|
| **Arquivo de um aplicativo da Web** | Crie outro cadastro do tipo **Desktop app** |
| **`client_user_mismatch`** | Entre com a conta que criou o cadastro |
| **Falta ativar a Google Drive API** | Ative-a no mesmo projeto, espere alguns minutos e tente de novo |
| **Permissão do Drive ausente** | Entre de novo e marque a permissão na tela do Google |
| **Identificação recusada** | Confira se o cadastro ainda existe. Se precisar, baixe um novo arquivo |

A documentação do Google que consultamos não confirma que o modo Pessoal aceita a permissão `drive.file`. O login com o Google real **ainda não foi testado**.

## 2. Para outras pessoas usarem

Use um **projeto novo**, que não esteja no modo Pessoal. Use sempre o mesmo projeto no Windows e no Mac.

1. No [Google Cloud Console](https://console.cloud.google.com), crie um projeto e ative a **Google Drive API**.
2. Em **Google Auth Platform**, preencha o nome do aplicativo e os contatos. Escolha **Externo** e mantenha o aplicativo **em teste**.
3. Em **Usuários de teste**, adicione os e-mails de quem vai testar.
4. Em **Acesso a dados**, adicione **apenas** `https://www.googleapis.com/auth/drive.file`.
5. Em **Clientes**, crie um cliente do tipo **App para computador** e guarde o arquivo JSON assim que ele for criado.

Cada pessoa pode escolher esse arquivo nos Ajustes. Se preferir **incluí-lo no aplicativo**, para ninguém precisar escolher:

1. Salve o arquivo como `configuracao/google.json`. Ele deve ter o mesmo formato de `google.exemplo.json`.
2. Execute o comando abaixo. Ele deve mostrar `configuracao/google.json`. **Se não mostrar nada, não faça commit:**

```powershell
git check-ignore configuracao/google.json
```

3. Gere o aplicativo de novo com `gerar-windows.bat`.

Se um arquivo for escolhido nos Ajustes, ele vale no lugar do que foi incluído. Em aplicativos para computador, o Google não trata o `client_secret` como realmente secreto, porque ele pode ser extraído do aplicativo pronto. Se o arquivo for parar no GitHub, crie outro cliente e apague o antigo.

### No GitHub Actions (Mac)

**Para uso próprio, isto não é necessário:** escolha o arquivo nos Ajustes do aplicativo no Mac.

Para incluir o arquivo no aplicativo, abra **Settings > Secrets and variables > Actions** no repositório e crie o segredo `GOOGLE_JSON` com todo o conteúdo do arquivo. Em um repositório público, outras pessoas podem conseguir baixar o aplicativo gerado.

## 3. Limites do modo de teste

Estes limites valem para o modo **Externo em teste**, e não para o modo Pessoal:

- Só os usuários de teste podem entrar, com limite de **100 pessoas**.
- O acesso expira em **7 dias**. As alterações ficam salvas e são enviadas depois de um novo login.
- O Google avisa que o aplicativo não foi verificado. Só continue se reconhecer o nome e o contato.

## 4. Testar com poucas pessoas

**No modo Pessoal**, teste com sua conta, usando um banco de dados fictício. Pule os testes com a conta B e o que espera 7 dias.

**Use contas e dados fictícios.** Não coloque informações importantes até concluir a lista. Para usar dois computadores e testar o login, as contas precisam estar cadastradas como usuários de teste.

Use o aplicativo **pronto** em dois aparelhos, de preferência um Windows e um Mac. Exporte os dados fictícios antes de começar.

**Login e contas**
- [ ] Cancelar o login no aplicativo e no navegador. Nada deve mudar.
- [ ] Desmarcar a permissão do Drive. O aplicativo deve explicar o que falta.
- [ ] Conferir se a tela do Google pede acesso só aos arquivos usados pelo aplicativo.
- [ ] Conectar escolhendo **Juntar e conectar** e, em outro teste, **Não juntar**.
- [ ] Trocar da conta A para a B e voltar. Os dados não podem se misturar.
- [ ] Sair mantendo os dados e, em outro teste, removendo-os do computador.
- [ ] Cancelar o acesso nas configurações da Conta Google e entrar de novo.
- [ ] Esperar mais de 7 dias e entrar de novo, com uma alteração pendente.

**Internet e falhas**
- [ ] Desligar a internet, editar, fechar, abrir e religar a internet.
- [ ] Desligar a internet **durante** a sincronização.
- [ ] Encerrar o aplicativo pelo Gerenciador de Tarefas (no Mac, por **Forçar Encerrar**) durante a sincronização e abri-lo de novo.
- [ ] Suspender o computador durante a sincronização.
- [ ] Mandar um arquivo do histórico para a lixeira do Drive. O aplicativo deve parar sem apagar os dados. Depois, testar a restauração da lixeira e, em outro teste, **Reenviar deste computador**.

**Edições simultâneas, com os dois aparelhos sem internet**
- [ ] Editar campos diferentes da mesma aula. As alterações devem ser combinadas.
- [ ] Editar o mesmo campo. Testar cada uma das versões.
- [ ] Excluir uma aula em um aparelho e editá-la no outro. Testar **Manter** e **Excluir tudo**.
- [ ] Excluir uma pasta em um aparelho e criar uma aula nela no outro.
- [ ] Criar a mesma aula nos dois. As duas devem ser mantidas, com um aviso.
- [ ] Excluir muitos itens em um aparelho. O outro deve pedir confirmação.

**Dados**
- [ ] Restaurar um backup e conferir o outro aparelho.
- [ ] Exportar em um sistema e importar no outro.
- [ ] No fim, comparar os dados dos dois aparelhos.

Anote a versão do aplicativo, o sistema, os passos e a mensagem de cada problema. **Não compartilhe** o arquivo JSON do Google, o conteúdo da pasta `credenciais` nem dados pessoais.

## 5. Antes de abrir ao público

Esta parte não vale para o uso só com a sua conta.

1. Resolva todos os problemas encontrados na lista.
2. Confira no Google as regras atuais para publicar e verificar o aplicativo. Sair do modo de teste também remove a expiração de 7 dias própria desse modo, mas o acesso ainda pode expirar ou ser cancelado por outros motivos.
3. Prepare uma página sobre o aplicativo e uma **política de privacidade**. Explique:
   - quais dados vão para o Drive, incluindo o nome do computador e o histórico de itens excluídos;
   - que os dados não passam por um servidor seu;
   - como sair, cancelar o acesso e apagar os dados.
4. Avalie as obrigações da **LGPD**, se possível com ajuda jurídica.
5. Assine o aplicativo do Windows, se possível. No Mac, use a versão assinada e notarizada.
6. Libere para poucas pessoas primeiro e aumente aos poucos.

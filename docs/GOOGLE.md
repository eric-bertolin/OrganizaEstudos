# Como ativar o login com Google

Sem esta configuração, o aplicativo funciona normalmente, mas sem sincronização. **Só você pode fazer estes passos**, porque eles usam sua conta e exigem aceitar os termos do Google. Os nomes das telas e as regras podem mudar, então confira também a [documentação oficial](https://developers.google.com/identity/protocols/oauth2/native-app).

## 1. Criar a identificação do aplicativo

1. Abra o [Google Cloud Console](https://console.cloud.google.com) e crie um projeto, como **Organiza Estudos**.
2. Em **APIs e serviços > Biblioteca**, ative a **Google Drive API**.
3. Abra **Google Auth Platform** e preencha o nome do aplicativo e os e-mails de contato.
4. Em **Público-alvo**, escolha **Externo** e mantenha o aplicativo **em teste**.
5. Em **Usuários de teste**, adicione os e-mails de quem vai testar. Comece com 2 ou 3 pessoas.
6. Em **Acesso a dados**, adicione **apenas** esta permissão:
   `https://www.googleapis.com/auth/drive.file`
7. Em **Clientes**, crie um cliente do tipo **App para computador**.
8. **Baixe o arquivo JSON assim que criar o cliente.** Talvez não seja possível ver o segredo depois.

Use **o mesmo cliente no Windows e no Mac**. Com projetos diferentes, um aplicativo não encontra os arquivos criados pelo outro.

## 2. Colocar a identificação no aplicativo

1. Renomeie o arquivo baixado para `google.json`.
2. Coloque-o na pasta `configuracao`. O formato está em `google.exemplo.json`.
3. Confirme que o Git está ignorando o arquivo:

```powershell
git check-ignore configuracao/google.json
```

O comando deve mostrar `configuracao/google.json`. **Se não mostrar nada, não faça commit.**

4. Para testar sem usar seus dados reais, execute `npm start`. Para distribuir, gere o aplicativo de novo com `gerar-windows.bat`.

Se o `google.json` for parar no GitHub, crie outro cliente e apague o antigo. Apagar o arquivo em um novo commit não o remove do histórico do Git.

### No GitHub Actions (Mac)

No repositório, abra **Settings > Secrets and variables > Actions** e crie o segredo `GOOGLE_JSON` com **todo o conteúdo** do arquivo. Depois, gere o aplicativo de novo.

O Google considera que o `client_secret` de aplicativos para computador não é realmente secreto, pois pode ser extraído do aplicativo pronto. Em um repositório público, outras pessoas podem conseguir baixar o aplicativo gerado pelo Actions.

## 3. Limites do modo de teste

- Só os usuários de teste cadastrados conseguem entrar. O limite costuma ser de **100 pessoas**.
- O acesso costuma expirar em **7 dias**. Quando isso acontece, as alterações ficam salvas e são enviadas depois que o usuário entra de novo.
- O Google pode avisar que o aplicativo não foi verificado. Os usuários de teste só devem continuar se reconhecerem o nome e o e-mail de contato.

## 4. Testar com poucas pessoas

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

Anote a versão do aplicativo, o sistema, os passos e a mensagem de cada problema. **Não compartilhe** o `google.json`, o conteúdo da pasta `credenciais` nem dados pessoais.

## 5. Antes de abrir ao público

1. Resolva todos os problemas encontrados na lista.
2. Confira no Google as regras atuais para publicar e verificar o aplicativo. Sair do modo de teste também remove a expiração de 7 dias própria desse modo, mas o acesso ainda pode expirar ou ser cancelado por outros motivos.
3. Prepare uma página sobre o aplicativo e uma **política de privacidade**. Explique:
   - quais dados vão para o Drive, incluindo o nome do computador e o histórico de itens excluídos;
   - que os dados não passam por um servidor seu;
   - como sair, cancelar o acesso e apagar os dados.
4. Avalie as obrigações da **LGPD**, se possível com ajuda jurídica.
5. Assine o aplicativo do Windows, se possível. No Mac, use a versão assinada e notarizada.
6. Libere para poucas pessoas primeiro e aumente aos poucos.

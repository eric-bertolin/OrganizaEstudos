# Versão de Mac

| Arquivo | Para que serve |
|---|---|
| `electron-builder.yml` | Versão de **teste**, sem a conta paga da Apple |
| `assinado.yml` | Versão para **distribuir**, assinada e notarizada |
| `icone.png` | Ícone do aplicativo |
| `../.github/workflows/macos.yml` | Gera a versão de teste no GitHub, sem você precisar de um Mac |

As duas configurações geram um aplicativo **universal**, para Apple Silicon e Intel. **Ele ainda não foi gerado nem testado em um Mac real.** Confira também qual é a versão mínima do macOS exigida pelo Electron usado no projeto.

## Gerar pelo GitHub

1. Envie a branch `suporte-macos` ([tutorial](../docs/BRANCH-MAC.md)).
2. Na aba **Actions**, abra a execução mais recente de **Aplicativo para Mac**.
3. Se tudo der certo, baixe **organiza-estudos-mac-teste** no fim da página. O arquivo fica disponível por 14 dias.
4. Extraia o ZIP para encontrar o `.dmg`. Para instalar, abra o `.dmg` e arraste o aplicativo para **Aplicativos**.

Se a geração falhar, abra a etapa marcada em vermelho para ver o erro.

## Gerar em um Mac

Instale o Node.js 22.12 ou mais novo. Para incluir o login com Google, coloque o `google.json` na pasta `configuracao`. No Terminal, abra a pasta do projeto e execute:

```bash
npm ci
npm test
npx electron-builder --mac --config macos/electron-builder.yml --publish never
```

O `.dmg` será criado na pasta `distribuicao`.

## Abrir a versão de teste

A versão de teste tem apenas uma assinatura local. Se for baixada da internet, o macOS deve bloquear a primeira abertura. **Só continue se você confia em quem gerou o arquivo:**

1. Tente abrir o aplicativo e feche o aviso.
2. Abra **Ajustes do Sistema > Privacidade e Segurança**.
3. Procure o aviso sobre o Organiza Estudos e escolha **Abrir Mesmo Assim**.

Os nomes podem variar conforme a versão do macOS. Macs de escola ou empresa podem impedir isso. **Não desative a proteção do Mac.**

O macOS também pode pedir permissão para usar as **Chaves**, onde fica a proteção do acesso ao Google. Como a assinatura local muda a cada versão, o pedido pode aparecer de novo ou pode ser preciso entrar outra vez na conta. As alterações ainda não enviadas continuam salvas.

## O que testar em um Mac

Teste em Apple Silicon e, se possível, em Intel:

- [ ] Instalar e abrir, inclusive em um Mac que nunca usou o aplicativo.
- [ ] Fechar a janela e abri-la de novo pelo Dock.
- [ ] Usar Cmd+Q com um formulário preenchido. O aplicativo deve pedir confirmação.
- [ ] Copiar e colar com Cmd+C e Cmd+V.
- [ ] Salvar, encerrar, abrir de novo, restaurar um backup e substituir o aplicativo por uma versão nova. Os dados devem continuar lá.
- [ ] Exportar no Windows e importar no Mac, e depois o contrário.
- [ ] Abrir links de gravações no navegador padrão.
- [ ] Seguir toda a lista do [guia do Google](../docs/GOOGLE.md#4-testar-com-poucas-pessoas).

## Distribuir ao público

A versão para o público precisa do **Apple Developer Program**, que é pago. Confira o preço e as regras atuais no site da Apple. Em um Mac:

1. Instale o certificado **Developer ID Application** nas Chaves.
2. Forneça o acesso de notarização pelas variáveis de ambiente do `electron-builder`. O [guia oficial](https://www.electron.build) explica as opções atuais.
3. Gere o aplicativo:

```bash
npx electron-builder --mac --config macos/assinado.yml --publish never
```

Essa configuração não gera o aplicativo sem um certificado. Antes de distribuir, confira nas mensagens se a **notarização foi concluída** e teste o `.dmg` baixado da internet em outro Mac.

**Nunca coloque certificados, senhas ou chaves no Git.** O workflow do projeto gera só a versão de teste e não usa dados da sua conta da Apple.

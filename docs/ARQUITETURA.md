# Arquitetura do Organiza Estudos 2.1

## Visão geral

```
┌──────────────────────── Aplicativo (Electron) ─────────────────────────┐
│  INTERFACE (HTML, CSS e JS)          sem acesso a arquivos ou internet  │
│      │  só as operações listadas no preload.cjs                         │
│  PRINCIPAL                           janela, abertura e permissões      │
│      │                                                                  │
│  NÚCLEO                              regras, sem depender do Electron   │
│      ├── Repositório ── Armazenamento ──► dados.json e backups          │
│      │        └──────── Histórico         (alterações e junção)         │
│      └── Sincronizador ── NUVEM ────────► Google Drive do usuário       │
└─────────────────────────────────────────────────────────────────────────┘
```

Windows e Mac usam **o mesmo código**. O que muda é a forma de gerar o aplicativo e alguns detalhes do sistema, como o menu do Mac. Não existe um servidor do projeto: os dados vão direto do computador para o Drive do usuário.

## Organização do código

```
src/
├── interface/            Telas
│   ├── index.html, estilos.css, icone.svg
│   └── js/
│       ├── principal.js      Início e atualização da tela
│       ├── api.js            Pedidos ao processo principal
│       ├── estado.js         Dados exibidos e proteção contra edições simultâneas
│       ├── formulario.js     Comportamento dos diálogos e texto não salvo
│       ├── dialogos.js       Pastas, arquivos, fileiras, exclusão e ajustes
│       ├── dados.js          Backups, exportação e importação
│       ├── conta.js          Conta, conflitos e confirmação de exclusões
│       └── arvore.js, tabela.js, menu.js, util.js
├── principal/            Integração com o Windows e o Mac
│   ├── principal.js          Início, menu do Mac e quando sincronizar
│   ├── abertura.js           Primeiro uso, versão 1 e problemas no banco
│   ├── janela.js             Janela isolada e links externos
│   ├── operacoes.js          Operações que a interface pode pedir
│   └── preload.cjs           Única ligação entre a interface e o programa
├── nucleo/               Regras, testadas sem abrir o aplicativo
│   ├── modelo.js             Formato e validação dos dados
│   ├── disco.js              Gravação segura
│   ├── armazenamento.js      Banco, recuperação e backups
│   ├── historico.js          Alterações, junção e conflitos
│   ├── repositorio.js        Reúne banco, backups e histórico
│   ├── sincronizador.js      Envio, recebimento e verificações
│   ├── aplicativo.js         Contas e separação dos dados
│   └── importacao.js         Exportação e importação
├── nuvem/
│   ├── clienteGoogle.js      Leitura do arquivo JSON do Google
│   ├── loginGoogle.js        Login pelo navegador
│   └── googleDrive.js        Acesso ao Drive
└── icone.ico
testes/                   Testes automáticos e um Google falso
configuracao/             Configuração opcional do Google incluída no aplicativo
electron-builder.yml      Geração do aplicativo (parte comum e Windows)
gerar-windows.bat         Testa e gera o .exe
macos/ e .github/         Arquivos usados só para o Mac (branch suporte-macos)
```

## Como os dados são salvos

1. A interface altera uma **cópia** dos dados e informa em qual versão se baseou.
2. Se os dados mudaram nesse meio-tempo, a alteração é refeita sobre os mais novos. Ao editar um item, só os campos alterados são gravados. Se o mesmo campo também mudou em outro aparelho, aparece um aviso antes de substituí-lo.
3. Todos os dados são validados, e um backup é criado quando necessário. Se o backup obrigatório falhar, a operação **não acontece**. Uma edição comum pode ser salva sem um novo backup, mas o aplicativo avisa.
4. O programa grava um arquivo temporário, confirma a gravação, **lê o arquivo de volta para conferir** e só então troca o `dados.json` de uma vez. A versão 1 podia copiar por cima do arquivo, e uma queda nessa hora podia danificá-lo. Agora isso não acontece.
5. Só depois disso a tela mostra a alteração.

Cada banco aberto tem uma identificação própria. Assim, uma tela desatualizada não consegue salvar os dados de uma conta em outra. Se outro programa alterar o `dados.json` enquanto o aplicativo está aberto, a próxima gravação é recusada em vez de substituí-lo.

**Conteúdo e histórico ficam no mesmo arquivo.** Se ficassem separados, uma queda entre as duas gravações poderia fazer alterações recebidas parecerem exclusões feitas pelo usuário.

## Histórico e junção

O histórico só existe nos dados ligados a uma conta. Cada gravação com alterações nos dados sincronizados cria um ou mais **lotes**, que depois de enviados não mudam mais:

| Campo | Para que serve |
|---|---|
| `dispositivo` e `n` | Identificam o lote: aparelho e número em sequência |
| `vetor` | Até qual lote de cada aparelho já era conhecido |
| `l` | Ordem lógica, sem usar a hora do computador |
| `aparelho` | Nome do computador, mostrado nos conflitos |
| `alteracoes` | Campos alterados e itens criados ou excluídos |

O `vetor` mostra se uma alteração foi feita conhecendo a outra ou se as duas foram **simultâneas**. Com os mesmos lotes, todos os aparelhos chegam ao mesmo resultado, qualquer que seja a ordem de chegada. Um lote espera até que tudo de que ele depende também chegue.

| Situação | Resultado |
|---|---|
| Itens ou campos diferentes | As alterações são combinadas |
| Mesmo campo com valores diferentes | As versões ficam guardadas para o usuário escolher. Até lá, todos os aparelhos mostram a mesma |
| Mesmo campo com o mesmo valor | Não há conflito |
| Gravação e link | Contam como **um só campo**, para nunca haver "Não" com um link |
| Item excluído em um aparelho e editado no outro | O item é mantido, e o usuário decide |
| Pasta excluída em um aparelho, com algo novo dentro dela no outro | A pasta, o que é novo e o restante daquela exclusão são mantidos. Itens que também foram excluídos à parte, sem conflito, continuam excluídos |
| Mesmo número de aula nos dois | As aulas são mantidas com um aviso, sem renumerar |
| Muitas exclusões recebidas | Pelo menos 10 itens, ou pelo menos 3 que sejam metade do total: o aplicativo espera a confirmação do usuário |
| Mudança simultânea da pasta de um item (só por importação ou edição manual) | O resultado é igual em todos os aparelhos, mas **não há pergunta**. Se as mudanças formarem um círculo, um item volta para o nível principal |
| Tema escuro | Não é sincronizado. A numeração automática é |

### Quando a identidade do aparelho se repete

Isso poderia acontecer ao restaurar um backup antigo fora do aplicativo ou copiar a pasta de dados para outro PC. O aplicativo percebe de duas formas:

- **Outro computador:** a identidade tem um selo criptografado ligado ao usuário do computador. Se o selo não abrir, o aparelho recebe outra identidade.
- **Histórico diferente na nuvem:** as alterações locais ainda não enviadas passam para uma nova identidade, e os dois lados são mantidos. Se o trecho diferente já constava como enviado, a sincronização **para** sem alterar os dados.

## Sincronização com a nuvem

Cada aparelho cria arquivos como `alteracoes_<dispositivo>_<primeiro>_<último>.json` e **não altera os dos outros**. Por isso, sincronizações ao mesmo tempo não sobrescrevem nada. O Drive usa marcas internas para encontrar os arquivos, mesmo que a pasta seja renomeada.

Cada sincronização segue estes passos:

1. **Confere a conta.** Se for outra, nada é enviado nem recebido.
2. **Lista os arquivos e procura partes que sumiram.** Ela tenta 3 vezes, porque a lista do Drive pode demorar a ser atualizada. Se ainda faltar algo, a sincronização para. Nuvem vazia **nunca significa "apagar tudo"**.
3. **Baixa e valida o que é novo:** formato, sequência, tipos e soma de verificação. Essa soma encontra danos e edições acidentais, mas **não protege contra alguém mal-intencionado com acesso ao Drive**.
4. **Cria um backup, se os dados forem mudar, e junta tudo em uma única gravação.** Nenhuma edição local entra no meio dessa etapa.
5. **Envia as alterações pendentes e registra cada arquivo enviado.** Se a resposta se perder, a próxima sincronização encontra o arquivo e percebe que ele já chegou.
6. **A partir de 20 arquivos próprios, reúne-os em um maior.** Os antigos só vão para a lixeira depois que o novo é baixado e conferido. **O histórico é mantido inteiro.**

Para usar outro serviço, como o OneDrive, crie uma classe com os métodos `identificar`, `listar`, `baixar`, `enviar` e `descartar`. O login e o texto da interface também precisam ser adaptados, mas as regras de junção continuam iguais.

## Contas

- **Espaços separados:** cada conta usa uma pasta baseada no identificador da conta no Drive, que não muda se o e-mail mudar.
- **Primeira conexão:** mostra um resumo e espera a confirmação. Só os dados **sem conta** podem ser juntados, nunca os de outra conta.
- **Ordem segura:** os dados são gravados na conta antes de o espaço local ser esvaziado, com backup. Isso evita que sejam enviados para outra conta depois.
- **Dados com os mesmos IDs, mas diferentes:** por exemplo, duas cópias do mesmo `dados.json` da versão 1. As diferenças viram conflitos.
- **Sair:** remove o acesso só deste computador. Cancelar a autorização no Google desconectaria também os outros aparelhos.

## Segurança

- **Interface isolada:** não tem Node nem internet, e só pode pedir operações de uma lista fixa. O processo principal confere a origem de cada pedido.
- **Links:** só abrem endereços `http` e `https`, no navegador padrão.
- **Login:** usa OAuth com PKCE e um retorno que só existe neste computador. A senha é digitada no navegador, e o aplicativo nunca a vê.
- **Permissão `drive.file`:** dá acesso só aos arquivos que o aplicativo cria ou que o usuário escolhe abrir com ele, nunca ao Drive inteiro.
- **Acesso ao Google:** fica criptografado pelo `safeStorage` do Electron, que usa a DPAPI no Windows e as Chaves no Mac. No Windows, o resultado fica em um arquivo, e **não no Gerenciador de Credenciais** citado no planejamento. Se a criptografia não estiver disponível, o login é recusado.
- **Arquivo do Google:** é escolhido nos Ajustes e guardado com a mesma criptografia, em `credenciais/cliente.bin`. Cada autorização registra com qual identificação foi criada e não é usada com outra. Para trocar o arquivo, é preciso sair da conta. Os dados e as alterações pendentes são mantidos.
- **Aplicativo pronto:** recursos do Electron que permitiriam executar outro código foram desligados. As opções de teste são ignoradas.

O `client_secret` é opcional. Se for incluído em um aplicativo para computador, pode ser extraído dele, então **não é realmente secreto**. A proteção está no PKCE, no login e na autorização do usuário. Mesmo assim, ele não deve ir para o Git.

## Como o trabalho foi feito

1. **Riscos locais:** gravação segura, backups com data, Restaurar, local fixo, proteção do texto digitado e migração que copia os dados da versão 1.
2. **Exportação e importação:** um formato comum, com resumo, três formas de importar e backup.
3. **Base única:** o Electron substituiu o C#. Os arquivos do Mac ficaram separados.
4. **Histórico e junção:** foram criados e testados **antes** da nuvem.
5. **Google Drive:** login e sincronização foram testados com um Google falso, que roda no próprio PC.
6. **Falhas:** quedas e erros foram causados de propósito em várias etapas.

Os testes e a revisão encontraram quatro problemas, que foram corrigidos:

- Se a pasta de backups não pudesse ser lida, até uma edição comum seria bloqueada.
- Registrar cada sincronização substituiria a versão anterior dos dados por uma cópia quase igual.
- Bancos diferentes podiam ter a mesma versão interna. Depois de trocar de conta, uma tela desatualizada poderia salvar na conta errada. Agora há um teste para isso.
- Uma gravação atrasada poderia recriar um banco removido. Isso foi corrigido na revisão, mas não há um teste só para esse caso.

## O que foi testado

**Testes automáticos (`npm test`): 82, todos aprovados no Windows**

| Área | Exemplos |
|---|---|
| Armazenamento | Falhas ao gravar, arquivo bloqueado, banco e backups danificados, pasta apagada, versão mais nova, backup impossível, importação |
| Junção | Edições e exclusões simultâneas, pastas excluídas com itens novos, lotes fora de ordem, pasta copiada, backup antigo e histórico diferente |
| Sorteio | 40 rodadas com 3 aparelhos e entregas embaralhadas e incompletas. Todos terminaram iguais, e nenhuma edição sumiu sem ser conhecida por quem excluiu o item |
| Quedas | Conexão interrompida em várias etapas, antes e depois da resposta do Drive, inclusive durante a compactação. Programa encerrado antes de registrar o envio |
| Drive | Cheio, limite de uso, indisponível, acesso negado ou cancelado, arquivos apagados, cortados, editados ou de versão mais nova |
| Contas | Arquivo do Google inválido, com ou sem segredo e trocado, login cancelado, permissão desmarcada, troca de conta (inclusive durante a sincronização), acesso de outra conta, saída e remoção dos dados |
| Interface | Preservação de campos e aviso de edição simultânea |

Para saber se os testes percebem falhas, quatro proteções foram desligadas uma por vez em uma cópia: edição ignorada por uma exclusão, reconhecimento do envio, arquivos que faltam e conta errada. **As quatro falhas foram percebidas.**

**Teste no Electron de verdade: 27 verificações, todas aprovadas.** Duas cópias em desenvolvimento usaram o Google falso. Foram testados isolamento, formulários, restauração, login, queda de internet, conflitos, exclusões, segunda abertura, envio ao fechar e reabertura. O teste foi feito com um script temporário, que **não está no projeto**.

**Teste do login na versão 2.1: 12 verificações, todas aprovadas**, em desenvolvimento e com o Google falso. Incluiu a janela do Windows para escolher o arquivo, um arquivo do tipo errado, a criptografia, a Google Drive API desativada, o login e a reabertura. O script também foi temporário.

**Teste do `.exe` pronto da versão 2.0:** primeiro uso, opção Sair, começar vazio, encerramento e migração da versão 1 com dados fictícios. Conteúdo empacotado e travas de segurança também foram conferidos.

### O que ainda não foi testado

- **Google real:** modo Pessoal com `drive.file`, login, permissões, limites, regras e o comportamento real da lista de arquivos.
- **Mac real:** as configurações e o formato do workflow são válidos, mas o aplicativo **ainda não foi gerado nem aberto em um Mac**.
- **Falta de energia de verdade:** as falhas foram simuladas. Nenhum programa consegue proteger totalmente contra um disco com defeito.
- **Outros computadores:** Windows em outros PCs, Windows ARM, proxies e contas de escola ou empresa.
- **Janelas do sistema para exportar, importar e fechar com texto não salvo:** as regras de importação e a proteção ao usar Esc e Cancelar foram testadas, mas não essas janelas. A exportação completa também não.
- **Bancos e históricos muito grandes.**

**Antes de abrir ao público**, siga a lista de testes em [GOOGLE.md](GOOGLE.md).

## Limites conhecidos

- **Dados e backups não são criptografados no computador.** No Drive, não há criptografia de ponta a ponta. Só o acesso ao Google é criptografado localmente.
- **Os backups ficam no mesmo computador.** Para ter mais segurança, exporte os dados para outro lugar.
- **O histórico nunca é apagado.** Textos alterados ou excluídos continuam nele e podem continuar nos backups. O histórico cresce com o uso, e cada gravação regrava todo o `dados.json`.
- **Apagar tudo exige cuidado:** saia removendo os dados em **todos** os aparelhos antes de apagar a pasta `Organiza Estudos` e esvaziar a lixeira do Drive. Um aparelho que ainda tenha os dados poderia reenviá-los. Ao sair, apague também os dados e backups do espaço `local`, além de arquivos exportados, se não quiser mantê-los.
- **O nome do computador fica no histórico do Drive** para identificar as versões em um conflito.
- **O aplicativo precisa estar aberto para sincronizar.** Não há sincronização em segundo plano depois que ele é encerrado.
- **A versão 1 e a versão 2 não compartilham dados.** A migração copia os dados uma única vez.

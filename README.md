# Organiza Estudos

Aplicativo para organizar estudos em pastas e tabelas de aulas. Funciona sem internet e pode sincronizar Windows e Mac pelo Google Drive, se o usuário quiser.

| Documento | Conteúdo |
|---|---|
| Este README | Como usar e gerar o aplicativo |
| [docs/ARQUITETURA.md](docs/ARQUITETURA.md) | Como tudo funciona, decisões, testes e limites |
| [docs/GOOGLE.md](docs/GOOGLE.md) | Como ativar o login com Google e testá-lo com segurança |
| [docs/BRANCH-MAC.md](docs/BRANCH-MAC.md) | Como colocar a versão de Mac em outra branch |
| `macos/TUTORIAL.md` (branch `suporte-macos`) | Como gerar, testar e assinar a versão de Mac |

## Como usar no Windows

1. Copie o `OrganizaEstudos-2.1.0-windows.exe` para uma pasta do computador.
2. Dê **dois cliques** nele. Não precisa instalar nada. A abertura pode levar alguns segundos.
3. Na primeira vez, escolha se quer usar dados da versão 1, escolher um arquivo ou começar vazio.

O aplicativo gerado é para Windows 64 bits. Como ele não tem assinatura digital, o Windows pode mostrar **"O Windows protegeu o computador"**. Se você confia em quem enviou o arquivo, clique em **Mais informações** e depois em **Executar assim mesmo**. Alguns computadores podem bloqueá-lo sem dar essa opção. Não desative a proteção do Windows.

### Se você usava a versão 1

1. Feche a versão 1, espere 10 segundos e **copie a pasta `dados` para outro lugar**.
2. Coloque o novo `.exe` **ao lado da pasta `dados`** e abra-o.
3. Escolha **Usar dados da versão 1** e confira o resumo. Os dados são copiados, e os originais não mudam.
4. Confira tudo e **pare de usar a versão 1**. As duas não compartilham dados: o que for salvo em uma não aparece na outra.

## Onde ficam os dados

Os locais são fixos e não dependem de onde o aplicativo está. Eles também aparecem em **Ajustes > Seus dados**.

| | Windows | Mac |
|---|---|---|
| Dados | `%APPDATA%\OrganizaEstudos\dados` | `~/Library/Application Support/OrganizaEstudos/dados` |
| Backups | `%USERPROFILE%\OrganizaEstudos-Backups` | `~/OrganizaEstudos-Backups` |

- Cada conta Google tem sua própria pasta. Os dados sem conta ficam em `local`.
- Se o aplicativo não puder gravar, ele mostra um erro e **não troca de pasta sozinho**.
- Se o banco sumir ou estiver danificado, o aplicativo restaura a cópia válida mais recente e avisa. Se não houver nenhuma, pergunta o que fazer. Arquivos com problema não são apagados.

## Backups, exportação e importação

Tudo fica em **Ajustes > Seus dados**.

- **Backups:** são criados ao salvar, se o último tiver mais de 15 minutos, e sempre antes de excluir, importar, restaurar, juntar dados ou receber mudanças de outro aparelho. O aplicativo guarda os 60 mais recentes. Dos mais antigos, guarda o último de cada dia, até somar 60 dias com backup.
- **Restaurar:** antes de restaurar, o aplicativo guarda os dados atuais. Com uma conta conectada, a mudança também chega aos outros aparelhos.
- **Exportar:** cria um arquivo que funciona no Windows e no Mac. Ele não inclui conta, histórico nem acesso ao Google.
- **Importar:** mostra um resumo e permite juntar ou substituir os dados, sempre com backup.

**Exporte seus dados de vez em quando e guarde o arquivo em outro lugar**, como um pendrive. Os backups automáticos ficam no mesmo computador e podem se perder junto com ele. **Sincronização não é backup**, porque uma exclusão também chega aos outros aparelhos.

## Sincronização com Google Drive (opcional)

Os dados vão direto para o seu Google Drive, sem servidor próprio. Na primeira vez, é preciso fazer um cadastro no Google, no modo Pessoal ([passo a passo](docs/GOOGLE.md#1-uso-próprio-modo-pessoal-recomendado)).

1. Em **Ajustes**, clique em **Configurar login com Google** e siga os passos para escolher o arquivo JSON. Se o botão **Entrar com Google** já aparecer, pule esta etapa.
2. Clique em **Entrar com Google** e continue no navegador.
3. Confira o resumo. **Nada é enviado antes da sua confirmação.**
4. No outro aparelho, escolha o mesmo arquivo e entre com a mesma conta.

O aplicativo sincroniza ao abrir, alguns segundos depois de salvar, a cada 2 minutos e quando você volta à janela. Ao fechar, espera até 4 segundos para enviar o que falta. O que não for enviado continua salvo e fica para a próxima abertura.

| Mensagem no rodapé | O que significa |
|---|---|
| **Conflito para revisar** | O mesmo item mudou em dois aparelhos. As versões foram guardadas para você escolher |
| **Confirme as exclusões** | Outro aparelho excluiu muitos itens. Nada é excluído aqui antes da sua decisão |
| **Faltam arquivos no Drive** | Os dados daqui foram mantidos. Você pode restaurar a lixeira do Drive ou reenviar o que falta |
| **Sem internet** | Você pode continuar usando. O envio acontece depois |

**Ao sair da conta**, os dados continuam no computador por padrão. Em um computador compartilhado, marque a opção para remover os dados e os backups da conta. Sair não apaga o que está no Drive nem desconecta os outros aparelhos.

## Regras das tabelas

| Coluna | Regra |
|---|---|
| Data | obrigatória |
| Aula | número inteiro obrigatório, de 1 a 999999 |
| Presença | Presente ou Falta |
| Conteúdo abordado | opcional |
| Gravação | obrigatória em pastas com gravações |
| Link da gravação | opcional e disponível só quando Gravação é "Sim" |

- Uma pasta marcada como **sem gravações** esconde essas colunas em todas as subpastas. Links já salvos ficam guardados.
- A **numeração automática** usa o maior número de aula + 1. Se dois aparelhos criarem o mesmo número sem internet, as duas aulas são mantidas e aparece um aviso.

## Como desenvolver

É preciso ter o [Node.js](https://nodejs.org) 22.12 ou mais novo. Para gerar o aplicativo do Windows, dê dois cliques em `gerar-windows.bat`. Ele instala as dependências, executa os testes e cria o `.exe` na pasta `distribuicao`.

Também dá para executar cada etapa no PowerShell:

| Comando | Para que serve |
|---|---|
| `npm ci` | Baixa as dependências para a pasta do projeto |
| `npm test` | Executa os testes, sem usar dados nem contas reais |
| `npm start` | Abre o aplicativo em desenvolvimento, com os dados em uma pasta **separada** da real |
| `npm run windows` | Gera o `.exe` |

O `.exe` gerado passa de 100 MB, o limite do GitHub para arquivos comuns, e por isso a pasta `distribuicao` fica fora do Git. Para distribuí-lo, anexe o arquivo a uma **Release** do GitHub.

O `OrganizaEstudos.exe` na raiz do projeto é a **versão 1** e foi mantido só até você concluir a migração. O código dela está no commit `8ac94f7`.

Mantenha o Electron atualizado, porque ele inclui o navegador usado pelo aplicativo. Depois de atualizar, execute os testes e gere uma nova versão.

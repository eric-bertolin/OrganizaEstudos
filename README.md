# Organiza Estudos

Aplicativo simples para organizar estudos em pastas e tabelas de aulas. Roda no Windows sem instalar nada e funciona sem internet.

## Como usar

1. Copie o `OrganizaEstudos.exe` para uma pasta do computador, como **Documentos\Organiza Estudos**. Se ele veio em um ZIP, clique com o botão direito no arquivo e escolha **Extrair tudo** antes de abrir.
2. Dê **dois cliques** em `OrganizaEstudos.exe`.
3. Para sair, feche a janela. O programa se encerra sozinho alguns segundos depois.

**Requisitos:** Windows 10 ou 11 com o .NET Framework 4, que já vem com o sistema. O aplicativo abre em uma janela própria do Edge ou do Chrome. Se nenhum dos dois estiver instalado, abre uma aba no navegador padrão.

### Se o Windows mostrar um aviso

O executável não tem assinatura digital, que é paga. Por isso, em um arquivo baixado da internet, o Windows pode mostrar **"O Windows protegeu o computador"**. Se você confia em quem enviou o arquivo, clique em **Mais informações** e depois em **Executar assim mesmo**.

Computadores da escola ou da empresa, ou com o **Controle de Aplicativo Inteligente** ativado, podem bloquear o programa sem oferecer essa opção. Nesse caso, fale com o responsável pelo computador. Não desative a proteção do Windows para usar o aplicativo.

## O que o aplicativo faz

- **Pastas:** têm nome e cor e podem conter subpastas e arquivos. O **+** do topo cria uma pasta. O **+** ao lado de uma pasta cria uma subpasta ou um arquivo dentro dela. O botão **⋮** permite editar ou excluir.
- **Arquivos:** cada um é uma tabela que começa vazia. Use **Adicionar fileira** para preencher as informações. Depois, cada fileira pode ser editada ou excluída.
- **Gravações:** ao criar uma pasta, você responde se ela contém arquivos com gravações.
  - Com **Não**, as colunas e os campos de gravação somem dos arquivos da pasta e de todas as subpastas. As subpastas não podem mudar essa escolha.
  - A resposta pode ser alterada em **⋮ > Editar**. Links já salvos ficam guardados e voltam a aparecer se você escolher **Sim**.
- **Ajustes** (canto inferior esquerdo):
  - **Tema escuro**
  - **Número da aula preenche sozinho:** usa o maior número de aula da tabela mais 1. Na primeira fileira, o número começa em 1 e pode ser mudado. Excluir uma fileira não altera o número das outras.

### Colunas

| Coluna | Tipo | Regra |
|---|---|---|
| Data | data | obrigatória |
| Aula | número inteiro | obrigatória, de 1 a 999999 |
| Presença | Presente ou Falta | obrigatória |
| Conteúdo abordado | texto | opcional |
| Gravação | S ou N | obrigatória em pastas com gravações |
| Link da gravação | link `http` ou `https` | opcional, disponível só quando Gravação é S |

A largura das colunas se ajusta ao texto, e textos longos quebram de linha dentro da própria coluna. Em janelas estreitas, a tabela rola para o lado.

## Onde ficam os dados

Tudo fica neste computador, na pasta `dados`, criada ao lado do `.exe`:

| Arquivo | Para que serve |
|---|---|
| `dados.json` | Banco de dados |
| `dados.backup.json` | Versão anterior à última alteração |
| `dados.corrompido-*.json` | Só aparece se o banco ficar ilegível. É uma cópia do arquivo com problema |
| `em-uso.lock` | Impede que dois programas usem os mesmos dados ao mesmo tempo |

Se o Windows não permitir gravar ao lado do `.exe`, como em **Arquivos de Programas**, os dados ficam em `%LOCALAPPDATA%\OrganizaEstudos`.

- **Levar para outro computador:** feche o aplicativo, espere 10 segundos e copie o `.exe` **junto com a pasta `dados`**.
- **Começar vazio em outro computador:** copie **só o `.exe`**.
- **Fazer uma cópia de segurança:** com o aplicativo fechado, copie a pasta `dados` para outro lugar. O `dados.backup.json` guarda apenas uma versão e não substitui essa cópia.
- **Atualizar o aplicativo:** com ele fechado, substitua apenas o `.exe`.

Os dados não são criptografados. Quem tiver acesso à pasta poderá lê-los.

### Exemplo do `dados.json`

```json
{
  "versao": 1,
  "configuracoes": { "temaEscuro": false, "aulaAutomatica": true },
  "itens": [
    { "id": "p1", "tipo": "pasta", "paiId": null, "nome": "Matemática", "cor": "#2f7fd1", "temGravacoes": true },
    {
      "id": "a1", "tipo": "arquivo", "paiId": "p1", "nome": "Cálculo I",
      "fileiras": [
        {
          "id": "f1", "data": "2026-03-09", "aula": 1, "presenca": true,
          "conteudo": "Limites", "gravacao": true, "linkGravacao": "https://exemplo.com/aula1"
        }
      ]
    }
  ]
}
```

- `paiId` indica a pasta em que o item está (`null` = nível principal).
- `temGravacoes` fica `null` em pastas criadas dentro de uma pasta marcada com "Não".
- `gravacao` fica `null` em fileiras criadas em pastas sem gravações.

## Organização do código

```
OrganizaEstudos/
├── OrganizaEstudos.exe        Aplicativo pronto (o único arquivo necessário para usar)
├── compilar.bat               Gera o .exe de novo com dois cliques
├── README.md
└── src/
    ├── icone.ico              Ícone do .exe
    ├── servidor/              Programa em C#
    │   ├── Programa.cs            Início, pasta de dados e controle de cópias abertas
    │   ├── Servidor.cs            Servidor local: entrega a interface, lê e grava os dados
    │   ├── BancoDeDados.cs        Leitura, gravação segura e recuperação do JSON
    │   ├── ControleDeJanelas.cs   Encerra o programa quando a última janela é fechada
    │   └── Navegador.cs           Abre a janela no Edge, Chrome ou navegador padrão
    └── interface/             Telas (HTML, CSS e JavaScript puros)
        ├── index.html             Estrutura da página e formulários
        ├── estilos.css            Aparência e temas claro e escuro
        ├── icone.svg              Ícone da janela
        └── js/
            ├── principal.js       Início: liga os dados à tela
            ├── estado.js          Dados em memória e regras (herança, numeração)
            ├── api.js             Comunicação com o servidor local
            ├── arvore.js          Aba lateral de pastas e arquivos
            ├── tabela.js          Tabela e definição das colunas
            ├── dialogos.js        Formulários, validações e ajustes
            ├── menu.js            Menus dos botões + e ⋮
            └── util.js            Funções de apoio
```

### Como funciona

1. O `.exe` inicia um pequeno servidor em `localhost`, acessível só no próprio computador, e abre a interface em uma janela. A interface fica embutida no `.exe`.
2. A cada alteração, a interface envia todos os dados ao servidor. A tela só é atualizada depois que eles são gravados no disco.
3. Os dados vão primeiro para um arquivo temporário, que então substitui o `dados.json`. A versão anterior vira o backup.
4. Se outra janela tiver salvado algo antes, a interface lê os dados novos e refaz a alteração sobre eles.
5. A API exige um cabeçalho próprio, o que impede que sites abertos no navegador leiam ou alterem os dados.

## Como alterar o código

1. Edite os arquivos em `src`.
2. Feche o aplicativo e espere 10 segundos.
3. Dê dois cliques em `compilar.bat`. Ele usa o compilador C# que já vem no Windows, sem instalar nada.
4. Abra o novo `OrganizaEstudos.exe`.

Ao criar um arquivo em `src/interface`, inclua uma linha `/resource` para ele no `compilar.bat`. Arquivos `.cs` em `src/servidor` são incluídos automaticamente, mas o compilador do Windows só aceita a sintaxe até o **C# 5**.

Para testar sem mexer nos seus dados, abra o PowerShell na pasta do projeto, execute o comando abaixo e acesse <http://localhost:5188>:

```powershell
.\OrganizaEstudos.exe --dados "$env:TEMP\teste-estudos" --porta 5188 --sem-janela
```

Nesse modo, o programa não se encerra sozinho. Para fechá-lo:

```powershell
Stop-Process -Name OrganizaEstudos
```

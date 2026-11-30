# Como colocar a versão de Mac em outra branch

O código do aplicativo é o mesmo no Windows e no Mac. Só estes arquivos são exclusivos do Mac:

- `macos/`: configurações, ícone e tutorial
- `.github/`: geração automática no GitHub

A **`main`** terá a base comum e a geração para Windows. A **`suporte-macos`** terá tudo isso **e mais** os arquivos do Mac.

Abra o PowerShell na pasta do projeto, execute os comandos **na ordem** e pare se algum mostrar erro. Antes, feche o aplicativo e copie a pasta `dados` para outro lugar. Ela não vai para o Git.

## 1. Marcar a versão 1

Esta tag facilita encontrar a versão antiga:

```powershell
git tag v1.0.0 8ac94f7
```

```powershell
git push origin v1.0.0
```

## 2. Enviar a base comum para a `main`

Confirme que você está na `main`:

```powershell
git switch main
```

Prepare tudo, **menos** os arquivos do Mac:

```powershell
git add --all -- . ':(exclude)macos' ':(exclude).github'
```

Confira a lista:

```powershell
git status --short
```

- Os arquivos da base comum devem ter uma letra (`A`, `M` ou `D`) na **primeira coluna**. `R` também é normal e indica um arquivo renomeado.
- `macos/` e `.github/` devem aparecer com `??`.
- `dados/`, `node_modules/`, `distribuicao/` e `configuracao/google.json` **não podem aparecer**.

Se tudo estiver certo, faça o commit e envie:

```powershell
git commit -m "Versao 2: base comum, backups e sincronizacao"
```

```powershell
git push origin main
```

## 3. Enviar a versão de Mac para outra branch

Crie a branch. Os arquivos do Mac, que ainda não têm commit, vão junto:

```powershell
git switch -c suporte-macos
```

```powershell
git add -- macos .github
```

Confira se só `macos/` e `.github/` estão na lista:

```powershell
git status --short
```

```powershell
git commit -m "Adiciona geracao do aplicativo para macOS"
```

Ao enviar esta branch, o GitHub **começa a testar e gerar o aplicativo para Mac**. Confira antes os limites e custos do GitHub Actions, principalmente se o repositório for privado. Se quiser incluir o login com Google, crie antes o segredo `GOOGLE_JSON` ([instruções](GOOGLE.md#no-github-actions-mac)).

```powershell
git push -u origin suporte-macos
```

Acompanhe o resultado na aba **Actions** do GitHub. Para baixar o aplicativo e testá-lo, siga o `macos/TUTORIAL.md`.

## 4. Trabalhar com as duas branches

Para voltar à `main`:

```powershell
git switch main
```

As pastas `macos` e `.github` **somem do computador enquanto você está na `main`**. Isso é normal: elas estão salvas na outra branch e voltam com `git switch suporte-macos`.

**Faça as correções da base comum sempre na `main`.** Depois do commit, leve-as para o Mac:

```powershell
git switch suporte-macos
```

```powershell
git merge main
```

```powershell
git push
```

Se o Git mostrar um **conflito**, nada foi perdido. Edite os arquivos indicados e conclua com `git add` e `git commit`. Para desistir e voltar ao estado anterior, use `git merge --abort`.

A pasta `dados` e o `google.json` não fazem parte do Git e continuam no lugar ao trocar de branch. **Não use `git clean -fdx` nem `git clean -fdX`**, pois esses comandos apagariam os dois.

## 5. Quando a versão de Mac estiver testada

Não é preciso manter as branches separadas para sempre. Depois de testar em um Mac, abra um **pull request** da `suporte-macos` para a `main`. A `main` passará a gerar os dois aplicativos, e você não precisará repetir correções.

Nessa hora, troque `branches: [suporte-macos]` por `branches: [main]` no arquivo `.github/workflows/macos.yml`.

using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace OrganizaEstudos
{
    /// <summary>O arquivo mudou desde a última leitura feita por quem está tentando gravar.</summary>
    class ConflitoException : Exception { }

    /// <summary>O texto recebido não é um banco de dados válido.</summary>
    class DadosInvalidosException : Exception { }

    /// <summary>
    /// Banco de dados em um único arquivo JSON.
    /// Cada gravação vai primeiro para um arquivo temporário, e a versão anterior
    /// vira "dados.backup.json". Assim uma queda de energia não corrompe os dados.
    /// </summary>
    class BancoDeDados
    {
        const string Inicial =
            "{\n" +
            "  \"versao\": 1,\n" +
            "  \"configuracoes\": {\n" +
            "    \"temaEscuro\": false,\n" +
            "    \"aulaAutomatica\": false\n" +
            "  },\n" +
            "  \"itens\": []\n" +
            "}\n";

        static readonly UTF8Encoding Utf8SemBom = new UTF8Encoding(false);

        readonly object trava = new object();
        readonly string arquivo;
        readonly string backup;
        readonly string temporario;

        /// <summary>Mensagem para o usuário quando foi preciso recuperar os dados ao abrir.</summary>
        public string Aviso { get; private set; }

        public BancoDeDados(string pasta)
        {
            arquivo = Path.Combine(pasta, "dados.json");
            backup = Path.Combine(pasta, "dados.backup.json");
            temporario = Path.Combine(pasta, "dados.tmp");
            Preparar(pasta);
        }

        public string Ler(out string versao)
        {
            lock (trava)
            {
                string json = File.ReadAllText(arquivo, Encoding.UTF8);
                versao = CalcularVersao(json);
                return json;
            }
        }

        /// <summary>Grava os dados e devolve a nova versão.</summary>
        public string Gravar(string json, string versaoEsperada)
        {
            if (Interpretar(json) == null) throw new DadosInvalidosException();

            lock (trava)
            {
                string versaoAtual;
                Ler(out versaoAtual);
                if (versaoAtual != versaoEsperada) throw new ConflitoException();

                EscreverComSeguranca(json);
                return CalcularVersao(json);
            }
        }

        public bool TemaEscuro()
        {
            string versao;
            Dictionary<string, object> dados = Interpretar(Ler(out versao));
            if (dados == null) return false;
            object valor;
            var configuracoes = (Dictionary<string, object>)dados["configuracoes"];
            return configuracoes.TryGetValue("temaEscuro", out valor) && valor is bool && (bool)valor;
        }

        void Preparar(string pasta)
        {
            bool existe = File.Exists(arquivo);
            if (existe && Interpretar(File.ReadAllText(arquivo, Encoding.UTF8)) != null) return;

            string guardado = null;
            if (existe)
            {
                // Nunca apaga um arquivo ilegível: ele é renomeado para permitir recuperação manual.
                guardado = "dados.corrompido-" + DateTime.Now.ToString("yyyyMMdd-HHmmss-fff") + ".json";
                File.Move(arquivo, Path.Combine(pasta, guardado));
            }

            bool restaurou = File.Exists(backup)
                && Interpretar(File.ReadAllText(backup, Encoding.UTF8)) != null;

            if (restaurou) File.Copy(backup, arquivo);
            else File.WriteAllText(arquivo, Inicial, Utf8SemBom);

            if (existe || restaurou)
            {
                Aviso = (existe
                        ? "O arquivo de dados estava ilegível e foi guardado como \"" + guardado + "\".\n\n"
                        : "O arquivo de dados não foi encontrado.\n\n")
                    + (restaurou
                        ? "A última cópia de segurança foi restaurada. Confira se a alteração mais recente está lá."
                        : "Não havia cópia de segurança válida, então o aplicativo vai começar vazio.");
            }
        }

        void EscreverComSeguranca(string json)
        {
            using (var fluxo = new FileStream(temporario, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                byte[] bytes = Utf8SemBom.GetBytes(json);
                fluxo.Write(bytes, 0, bytes.Length);
                fluxo.Flush(true); // garante que os dados chegaram ao disco
            }

            try
            {
                File.Replace(temporario, arquivo, backup);
            }
            catch (Exception erro)
            {
                if (!(erro is IOException || erro is PlatformNotSupportedException
                    || erro is UnauthorizedAccessException)) throw;

                // Alguns pendrives e pastas de rede não aceitam a troca direta.
                if (File.Exists(arquivo)) File.Copy(arquivo, backup, true);
                File.Copy(temporario, arquivo, true);
                File.Delete(temporario);
            }
        }

        /// <summary>Devolve o conteúdo se for um banco válido; caso contrário, null.</summary>
        static Dictionary<string, object> Interpretar(string json)
        {
            try
            {
                var leitor = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
                var dados = leitor.DeserializeObject(json) as Dictionary<string, object>;
                object itens, configuracoes;
                if (dados != null
                    && dados.TryGetValue("itens", out itens) && itens is object[]
                    && dados.TryGetValue("configuracoes", out configuracoes)
                    && configuracoes is Dictionary<string, object>) return dados;
            }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
            return null;
        }

        static string CalcularVersao(string json)
        {
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(Utf8SemBom.GetBytes(json))).Replace("-", "");
        }
    }
}

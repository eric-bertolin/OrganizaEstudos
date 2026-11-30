using System;
using System.IO;
using System.Net;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Organiza Estudos")]
[assembly: AssemblyProduct("Organiza Estudos")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace OrganizaEstudos
{
    /// <summary>
    /// Ponto de partida. Opções para desenvolvimento:
    ///   --dados PASTA   usa outra pasta para o banco de dados
    ///   --porta N       usa uma porta fixa
    ///   --sem-janela    não abre o navegador e só termina quando o processo for encerrado
    /// </summary>
    static class Programa
    {
        const string Titulo = "Organiza Estudos";

        [STAThread]
        static int Main(string[] args)
        {
            try
            {
                return Executar(args);
            }
            catch (Exception erro)
            {
                MostrarErro("Não foi possível abrir o aplicativo.\n\nDetalhes: " + erro.Message);
                return 1;
            }
        }

        static int Executar(string[] args)
        {
            string pastaInformada = LerOpcao(args, "--dados");
            int porta = int.Parse(LerOpcao(args, "--porta") ?? "0");
            bool semJanela = Array.IndexOf(args, "--sem-janela") >= 0;

            string pastaDoPrograma = AppDomain.CurrentDomain.BaseDirectory;
            if (pastaInformada == null && EstaEmPastaTemporaria(pastaDoPrograma))
            {
                MostrarErro("Parece que o aplicativo foi aberto de dentro de um arquivo ZIP. "
                    + "Desse jeito, o que você salvar pode ser perdido.\n\n"
                    + "Clique com o botão direito no arquivo ZIP, escolha \"Extrair tudo\" "
                    + "e abra o aplicativo pela pasta extraída.");
                return 1;
            }

            string pasta = pastaInformada ?? EscolherPastaDeDados(pastaDoPrograma);
            Directory.CreateDirectory(pasta);
            string arquivoDeTrava = Path.Combine(pasta, "em-uso.lock");

            // Só uma cópia do programa pode usar a mesma pasta de dados.
            // Se já houver uma aberta, apenas mostramos uma nova janela dela.
            DateTime limite = DateTime.UtcNow.AddSeconds(10);
            FileStream trava;
            while ((trava = TentarTravar(arquivoDeTrava)) == null)
            {
                string endereco = PedirNovaJanela(arquivoDeTrava);
                if (endereco != null)
                {
                    if (!semJanela) Navegador.Abrir(endereco);
                    return 0;
                }
                if (DateTime.UtcNow > limite)
                {
                    MostrarErro("A pasta de dados já está sendo usada por outro usuário ou computador.\n\n" + pasta);
                    return 1;
                }
                Thread.Sleep(300);
            }

            using (trava)
            {
                var banco = new BancoDeDados(pasta);
                if (banco.Aviso != null)
                    MessageBox.Show(banco.Aviso, Titulo, MessageBoxButtons.OK, MessageBoxIcon.Warning);

                var janelas = new ControleDeJanelas();
                var servidor = new Servidor(banco, janelas);
                servidor.Iniciar(porta);

                // Informa a porta às próximas execuções.
                byte[] textoDaPorta = Encoding.ASCII.GetBytes(servidor.Porta.ToString());
                trava.SetLength(0);
                trava.Write(textoDaPorta, 0, textoDaPorta.Length);
                trava.Flush();

                if (semJanela) Thread.Sleep(Timeout.Infinite);

                janelas.Aguardar();
                Navegador.Abrir(Endereco(servidor.Porta));
                while (!janelas.PodeEncerrar()) Thread.Sleep(500);
                servidor.Parar();
            }
            return 0;
        }

        static string Endereco(int porta)
        {
            return "http://localhost:" + porta + "/";
        }

        static FileStream TentarTravar(string arquivo)
        {
            try
            {
                return new FileStream(arquivo, FileMode.OpenOrCreate, FileAccess.Write, FileShare.Read);
            }
            catch (IOException)
            {
                return null;
            }
        }

        /// <summary>Pede à cópia já aberta que espere outra janela; devolve null se ela não responder.</summary>
        static string PedirNovaJanela(string arquivoDeTrava)
        {
            try
            {
                string texto;
                using (var fluxo = new FileStream(arquivoDeTrava, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                using (var leitor = new StreamReader(fluxo)) texto = leitor.ReadToEnd();

                int porta;
                if (!int.TryParse(texto, out porta)) return null;

                string endereco = Endereco(porta);
                var pedido = (HttpWebRequest)WebRequest.Create(endereco + "api/janela/aguardar");
                pedido.Method = "POST";
                pedido.ContentLength = 0;
                pedido.Proxy = null;
                pedido.Timeout = 2000;
                pedido.Headers[Servidor.Cabecalho] = "1";
                using (pedido.GetResponse()) return endereco;
            }
            catch (IOException) { return null; }
            catch (WebException) { return null; }
        }

        static bool EstaEmPastaTemporaria(string pasta)
        {
            return Path.GetFullPath(pasta).StartsWith(
                Path.GetFullPath(Path.GetTempPath()), StringComparison.OrdinalIgnoreCase);
        }

        /// <summary>
        /// Usa a pasta "dados" ao lado do .exe. Se ali não for permitido gravar
        /// (por exemplo, em "Arquivos de Programas"), usa a pasta pessoal do usuário.
        /// </summary>
        static string EscolherPastaDeDados(string pastaDoPrograma)
        {
            string aoLado = Path.Combine(pastaDoPrograma, "dados");
            try
            {
                Directory.CreateDirectory(aoLado);
                string teste = Path.Combine(aoLado, Path.GetRandomFileName());
                using (new FileStream(teste, FileMode.CreateNew, FileAccess.Write,
                    FileShare.None, 1, FileOptions.DeleteOnClose)) { }
                return aoLado;
            }
            catch (UnauthorizedAccessException)
            {
                return Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "OrganizaEstudos");
            }
        }

        static string LerOpcao(string[] args, string nome)
        {
            int posicao = Array.IndexOf(args, nome);
            return posicao >= 0 && posicao + 1 < args.Length ? args[posicao + 1] : null;
        }

        static void MostrarErro(string mensagem)
        {
            MessageBox.Show(mensagem, Titulo, MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}

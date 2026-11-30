using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;

namespace OrganizaEstudos
{
    /// <summary>
    /// Servidor web que só atende este computador (localhost).
    /// Entrega a interface, que está embutida no .exe, e lê/grava o banco de dados.
    /// </summary>
    class Servidor
    {
        // Exigido em toda a API. Um site qualquer aberto no navegador não consegue
        // enviar este cabeçalho para cá, então não consegue ler nem alterar os dados.
        public const string Cabecalho = "X-Organiza-Estudos";

        const int TamanhoMaximo = 50 * 1024 * 1024;

        static readonly Dictionary<string, string> Tipos = new Dictionary<string, string>
        {
            { ".html", "text/html; charset=utf-8" },
            { ".css", "text/css; charset=utf-8" },
            { ".js", "text/javascript; charset=utf-8" },
            { ".svg", "image/svg+xml" }
        };

        readonly BancoDeDados banco;
        readonly ControleDeJanelas janelas;
        HttpListener ouvinte;

        public int Porta { get; private set; }

        public Servidor(BancoDeDados banco, ControleDeJanelas janelas)
        {
            this.banco = banco;
            this.janelas = janelas;
        }

        /// <summary>Inicia na porta informada ou, se for 0, em uma porta livre.</summary>
        public void Iniciar(int portaDesejada)
        {
            for (int tentativa = 1; ; tentativa++)
            {
                Porta = portaDesejada != 0 ? portaDesejada : EncontrarPortaLivre();
                ouvinte = new HttpListener();
                // "localhost" dispensa permissão de administrador e regra de firewall.
                ouvinte.Prefixes.Add("http://localhost:" + Porta + "/");
                try
                {
                    ouvinte.Start();
                    break;
                }
                catch (HttpListenerException)
                {
                    if (portaDesejada != 0 || tentativa == 10) throw;
                }
            }

            new Thread(Escutar) { IsBackground = true }.Start();
        }

        public void Parar()
        {
            ouvinte.Close();
        }

        static int EncontrarPortaLivre()
        {
            var teste = new TcpListener(IPAddress.Loopback, 0);
            teste.Start();
            try { return ((IPEndPoint)teste.LocalEndpoint).Port; }
            finally { teste.Stop(); }
        }

        void Escutar()
        {
            while (ouvinte.IsListening)
            {
                try
                {
                    HttpListenerContext contexto = ouvinte.GetContext();
                    ThreadPool.QueueUserWorkItem(_ => Atender(contexto));
                }
                catch (HttpListenerException) { }
                catch (ObjectDisposedException) { return; }
                catch (InvalidOperationException) { return; }
            }
        }

        void Atender(HttpListenerContext contexto)
        {
            try
            {
                try
                {
                    contexto.Response.Headers["Cache-Control"] = "no-store";
                    contexto.Response.Headers["X-Content-Type-Options"] = "nosniff";

                    if (contexto.Request.Url.AbsolutePath.StartsWith("/api/")) AtenderApi(contexto);
                    else AtenderArquivo(contexto);
                }
                catch (ConflitoException)
                {
                    Responder(contexto, 409, "Os dados foram alterados em outra janela.");
                }
                catch (DadosInvalidosException)
                {
                    Responder(contexto, 400, "Os dados enviados são inválidos.");
                }
                catch (IOException erro)
                {
                    Responder(contexto, 500, "Não foi possível acessar o arquivo de dados: " + erro.Message);
                }
                catch (UnauthorizedAccessException erro)
                {
                    Responder(contexto, 500, "Sem permissão para acessar o arquivo de dados: " + erro.Message);
                }
            }
            catch (Exception)
            {
                // O navegador fechou a conexão no meio da resposta: não há a quem responder.
                contexto.Response.Abort();
            }
        }

        void AtenderApi(HttpListenerContext contexto)
        {
            HttpListenerRequest pedido = contexto.Request;
            if (pedido.Headers[Cabecalho] != "1")
            {
                Responder(contexto, 403, "Acesso negado.");
                return;
            }

            switch (pedido.HttpMethod + " " + pedido.Url.AbsolutePath)
            {
                case "GET /api/dados":
                    string versao;
                    string json = banco.Ler(out versao);
                    contexto.Response.Headers["X-Versao"] = versao;
                    Responder(contexto, 200, json, "application/json; charset=utf-8");
                    break;

                case "PUT /api/dados":
                    if (pedido.ContentLength64 < 0 || pedido.ContentLength64 > TamanhoMaximo)
                    {
                        Responder(contexto, 413, "O arquivo de dados passou do limite de 50 MB.");
                        break;
                    }
                    contexto.Response.Headers["X-Versao"] =
                        banco.Gravar(LerCorpo(pedido), pedido.Headers["X-Versao"]);
                    Responder(contexto, 200, "");
                    break;

                case "POST /api/janela/abrir":
                    janelas.Abrir(pedido.Headers["X-Janela"] ?? "");
                    Responder(contexto, 200, "");
                    break;

                case "POST /api/janela/fechar":
                    janelas.Fechar(pedido.Headers["X-Janela"] ?? "");
                    Responder(contexto, 200, "");
                    break;

                case "POST /api/janela/aguardar":
                    janelas.Aguardar();
                    Responder(contexto, 200, "");
                    break;

                default:
                    Responder(contexto, 404, "Não encontrado.");
                    break;
            }
        }

        void AtenderArquivo(HttpListenerContext contexto)
        {
            string nome = contexto.Request.Url.AbsolutePath.TrimStart('/');
            if (nome == "") nome = "index.html";

            string tipo;
            // Só existem os arquivos embutidos no .exe; nada do disco é exposto.
            Stream recurso = Assembly.GetExecutingAssembly().GetManifestResourceStream("interface/" + nome);
            if (recurso == null || !Tipos.TryGetValue(Path.GetExtension(nome), out tipo))
            {
                Responder(contexto, 404, "Não encontrado.");
                return;
            }

            string texto;
            using (var leitor = new StreamReader(recurso, Encoding.UTF8)) texto = leitor.ReadToEnd();

            if (nome == "index.html")
            {
                // Já entrega a página no tema certo, sem "piscar" a tela clara.
                if (banco.TemaEscuro()) texto = texto.Replace("data-tema=\"claro\"", "data-tema=\"escuro\"");
                contexto.Response.Headers["Content-Security-Policy"] =
                    "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
            }

            Responder(contexto, 200, texto, tipo);
        }

        static string LerCorpo(HttpListenerRequest pedido)
        {
            using (var leitor = new StreamReader(pedido.InputStream, Encoding.UTF8)) return leitor.ReadToEnd();
        }

        static void Responder(HttpListenerContext contexto, int status, string texto,
            string tipo = "text/plain; charset=utf-8")
        {
            byte[] bytes = Encoding.UTF8.GetBytes(texto);
            contexto.Response.StatusCode = status;
            contexto.Response.ContentType = tipo;
            contexto.Response.ContentLength64 = bytes.Length;
            contexto.Response.OutputStream.Write(bytes, 0, bytes.Length);
            contexto.Response.Close();
        }
    }
}

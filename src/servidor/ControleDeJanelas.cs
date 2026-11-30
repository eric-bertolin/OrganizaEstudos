using System;
using System.Collections.Generic;

namespace OrganizaEstudos
{
    /// <summary>
    /// Acompanha as janelas abertas para que o programa se encerre sozinho
    /// quando o usuário fecha a última delas.
    /// </summary>
    class ControleDeJanelas
    {
        // Tempo máximo para o navegador abrir cada janela pedida.
        static readonly TimeSpan EsperaParaAbrir = TimeSpan.FromMinutes(2);
        // Tolerância ao fechar: recarregar a página (F5) fecha e reabre a janela.
        static readonly TimeSpan EsperaAoFechar = TimeSpan.FromSeconds(5);

        readonly object trava = new object();
        readonly HashSet<string> abertas = new HashSet<string>();
        // Um prazo para cada janela pedida que ainda não apareceu.
        readonly Queue<DateTime> aguardando = new Queue<DateTime>();
        DateTime toleranciaAte = DateTime.MinValue;

        /// <summary>Avisa que uma nova janela está prestes a abrir.</summary>
        public void Aguardar()
        {
            lock (trava) aguardando.Enqueue(DateTime.UtcNow + EsperaParaAbrir);
        }

        public void Abrir(string id)
        {
            lock (trava)
            {
                // Cada janela só encerra a própria espera, não a das outras.
                if (abertas.Add(id) && aguardando.Count > 0) aguardando.Dequeue();
            }
        }

        public void Fechar(string id)
        {
            lock (trava)
            {
                abertas.Remove(id);
                toleranciaAte = DateTime.UtcNow + EsperaAoFechar;
            }
        }

        public bool PodeEncerrar()
        {
            lock (trava)
            {
                DateTime agora = DateTime.UtcNow;
                while (aguardando.Count > 0 && aguardando.Peek() < agora) aguardando.Dequeue();
                return abertas.Count == 0 && aguardando.Count == 0 && agora > toleranciaAte;
            }
        }
    }
}

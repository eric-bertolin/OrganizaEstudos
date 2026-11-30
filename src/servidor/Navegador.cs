using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using Microsoft.Win32;

namespace OrganizaEstudos
{
    /// <summary>Abre a interface em uma janela própria, sem abas nem barra de endereço.</summary>
    static class Navegador
    {
        const string ChaveNavegadorPadrao =
            @"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\http\UserChoice";
        const string ChaveProgramas = @"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\";

        public static void Abrir(string endereco)
        {
            // Se o Chrome for o padrão, usa ele: os links das gravações abrem
            // no navegador em que o usuário já está conectado às suas contas.
            string[] programas = ChromeEhPadrao()
                ? new[] { "chrome.exe", "msedge.exe" }
                : new[] { "msedge.exe", "chrome.exe" };

            foreach (string programa in programas)
            {
                string caminho = Localizar(programa);
                if (caminho == null) continue;
                try
                {
                    Process.Start(caminho, "--app=" + endereco + " --window-size=1280,800");
                    return;
                }
                catch (Win32Exception) { }
            }

            // Sem Edge nem Chrome: abre uma aba comum no navegador padrão.
            Process.Start(new ProcessStartInfo(endereco) { UseShellExecute = true });
        }

        static bool ChromeEhPadrao()
        {
            using (RegistryKey chave = Registry.CurrentUser.OpenSubKey(ChaveNavegadorPadrao))
            {
                string padrao = chave == null ? null : chave.GetValue("ProgId") as string;
                return padrao != null && padrao.StartsWith("ChromeHTML", StringComparison.OrdinalIgnoreCase);
            }
        }

        static string Localizar(string programa)
        {
            foreach (RegistryKey raiz in new[] { Registry.CurrentUser, Registry.LocalMachine })
            {
                using (RegistryKey chave = raiz.OpenSubKey(ChaveProgramas + programa))
                {
                    string caminho = chave == null ? null : chave.GetValue("") as string;
                    if (caminho == null) continue;
                    caminho = caminho.Trim('"');
                    if (File.Exists(caminho)) return caminho;
                }
            }
            return null;
        }
    }
}

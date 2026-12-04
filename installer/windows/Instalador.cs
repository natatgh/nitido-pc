// One file that installs for the current user: unpacks the package it carries and runs its installer.
// Compiled with the C# compiler that ships with Windows (language version 5).
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

static class Instalador
{
    const string Title = "Instalar o Nítido PC";

    [STAThread]
    static int Main(string[] args)
    {
        bool silent = Array.IndexOf(args, "/silencioso") >= 0;
        Application.EnableVisualStyles();
        if (!silent && MessageBox.Show(
                "Instalar o Nítido PC só para o seu usuário?\n\nNão pede administrador. Se ele estiver aberto, será fechado antes.",
                Title, MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK)
            return 2;

        string work = Path.Combine(Path.GetTempPath(), "NitidoPC-instalar-" + Guid.NewGuid().ToString("N"));
        try
        {
            Unpack(work);
            string output;
            int code = RunInstaller(work, out output);
            if (code != 0) throw new InvalidOperationException(output.Trim());
            if (!silent) Finish();
            return 0;
        }
        catch (Exception error)
        {
            if (silent) Console.Error.WriteLine(error.Message);
            else MessageBox.Show(error.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        finally
        {
            try { if (Directory.Exists(work)) Directory.Delete(work, true); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    static void Unpack(string work)
    {
        Directory.CreateDirectory(work);
        using (Stream payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("pacote.zip"))
        using (var archive = new ZipArchive(payload, ZipArchiveMode.Read))
            archive.ExtractToDirectory(work);
    }

    static string Root(string work)
    {
        var folders = Directory.GetDirectories(work);
        if (folders.Length != 1) throw new InvalidOperationException("O instalador está incompleto. Baixe de novo.");
        return folders[0];
    }

    static int RunInstaller(string work, out string output)
    {
        string root = Root(work);
        var start = new ProcessStartInfo(Path.Combine(root, "runtime", "node.exe"),
            "\"" + Path.Combine(root, "app", "src", "setup.js") + "\"");
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        start.RedirectStandardError = true;
        start.StandardErrorEncoding = Encoding.UTF8;
        start.WorkingDirectory = work;
        using (var process = Process.Start(start))
        {
            output = process.StandardError.ReadToEnd();
            process.WaitForExit();
            return process.ExitCode;
        }
    }

    static void Finish()
    {
        string target = Environment.GetEnvironmentVariable("NITIDO_DESTINO");
        if (string.IsNullOrEmpty(target))
            target = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "NitidoPC");
        if (MessageBox.Show("Instalado. O atalho \"Nitido PC\" está no menu Iniciar.\n\nAbrir agora?", Title,
                MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
            Process.Start(Path.Combine(target, "NitidoPC.exe"));
    }
}

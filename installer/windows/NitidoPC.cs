// Starts the panel without a console window and keeps one copy running, in its own window.
// Compiled with the C# compiler that ships with Windows (language version 5).
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class NitidoPC
{
    public const string Title = "Nítido PC";

    public static readonly string Folder = AppDomain.CurrentDomain.BaseDirectory;

    [DllImport("user32.dll")]
    static extern bool AllowSetForegroundWindow(int process);

    /// <summary>Used by the install test, which must not show anything on the screen.</summary>
    public static bool Unattended
    {
        get { return Environment.GetEnvironmentVariable("NITIDO_SEM_NAVEGADOR") == "1"; }
    }

    [STAThread]
    static int Main(string[] args)
    {
        bool silent = Array.IndexOf(args, "/silencioso") >= 0;
        string name = "Local\\NitidoPC-" + Fingerprint(Folder.ToLowerInvariant());
        if (Array.IndexOf(args, "/encerrar") >= 0) return CloseRunning(name);
        if (Array.IndexOf(args, "/desinstalar") >= 0) return Uninstall(silent);

        // The events exist before the lock, so a request made right now is not lost.
        using (var open = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-abrir"))
        using (var quit = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-sair"))
        {
            bool again;
            int code;
            bool first;
            using (var only = new Mutex(true, name, out first))
            {
                if (!first)
                {
                    // The running copy may bring its window to the front.
                    AllowSetForegroundWindow(-1);
                    open.Set();
                    return 0;
                }
                try { code = Run(open, quit, out again); }
                finally { only.ReleaseMutex(); }
            }
            // Opened again while the previous window was still finishing its work.
            if (again) Process.Start(Application.ExecutablePath);
            return code;
        }
    }

    static string Fingerprint(string text)
    {
        using (var hash = SHA256.Create())
            return BitConverter.ToString(hash.ComputeHash(Encoding.UTF8.GetBytes(text)), 0, 8).Replace("-", "");
    }

    /// <summary>Asks the copy running from this folder to close and waits for it.</summary>
    static int CloseRunning(string name)
    {
        Mutex running;
        if (!Mutex.TryOpenExisting(name, out running)) return 0;
        using (running)
        using (var quit = new EventWaitHandle(false, EventResetMode.AutoReset, name + "-sair"))
        {
            quit.Set();
            try
            {
                if (!running.WaitOne(Painel.ClosingTime + 10000)) return 1;
            }
            catch (AbandonedMutexException) { }
            running.ReleaseMutex();
            return 0;
        }
    }

    static int Uninstall(bool silent)
    {
        string script = Path.Combine(Folder, "Desinstalar.cmd");
        if (!File.Exists(script)) return 1;
        if (!silent && MessageBox.Show(
                "Remover o Nítido PC deste usuário?\n\nAjustes do Windows feitos pelo app continuam valendo. " +
                "O histórico da Lixeira é mantido.",
                Title, MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes)
            return 2;
        var start = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe"), "/d /c \"\"" + script + "\"\"");
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        start.WorkingDirectory = Path.GetTempPath();
        start.EnvironmentVariables["NITIDO_SEM_PAUSA"] = "1";
        // This program leaves at once: the script waits for the file to be free before removing it.
        Process.Start(start);
        return 0;
    }

    static int Run(EventWaitHandle open, EventWaitHandle quit, out bool again)
    {
        again = false;
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Painel panel;
        try
        {
            panel = Painel.Start(Folder);
        }
        catch (Exception error)
        {
            Fail(error.Message);
            return 1;
        }

        bool quitAsked = false;
        if (!Janela.Available() || !Janela.Run(panel, open, quit, out quitAsked))
            quitAsked = Bandeja.Show(panel, open, quit);
        panel.Stop();
        again = !quitAsked && !quit.WaitOne(0) && open.WaitOne(0);
        return 0;
    }

    public static void Fail(string detail)
    {
        if (Unattended)
        {
            Console.Error.WriteLine(detail);
            return;
        }
        MessageBox.Show("Não foi possível manter o Nítido PC aberto.\n\n" + detail, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
    }
}

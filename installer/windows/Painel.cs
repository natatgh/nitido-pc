// The local panel: the bundled Node.js running the app, tied to this program by its pipes.
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

sealed class Painel
{
    // A running move or restore is given this long to finish before the app is closed.
    public const int ClosingTime = 120000;

    readonly Process process;
    readonly StringBuilder errors = new StringBuilder();
    volatile bool busy;
    volatile bool stopping;

    /// <summary>The address, with the key of this run, only travels through the pipe.</summary>
    public string Url { get; private set; }

    /// <summary>The panel is changing something right now.</summary>
    public bool Busy { get { return busy; } }

    public string Errors
    {
        get { lock (errors) return errors.ToString(); }
    }

    /// <summary>Raised when the panel ends without being asked to.</summary>
    public event Action Died;

    Painel(Process process)
    {
        this.process = process;
    }

    public static Painel Start(string folder)
    {
        string node = Path.Combine(folder, "runtime", "node.exe");
        string entry = Path.Combine(folder, "app", "src", "start.js");
        if (!File.Exists(node) || !File.Exists(entry))
            throw new FileNotFoundException("Faltam arquivos do programa. Instale de novo.");
        var start = new ProcessStartInfo(node, "\"" + entry + "\" --no-open");
        start.UseShellExecute = false;
        start.CreateNoWindow = true;
        start.RedirectStandardInput = true;
        start.RedirectStandardOutput = true;
        start.RedirectStandardError = true;
        start.StandardOutputEncoding = Encoding.UTF8;
        start.StandardErrorEncoding = Encoding.UTF8;
        start.WorkingDirectory = folder;
        // The panel closes by itself if this program goes away: its input is closed.
        start.EnvironmentVariables["NITIDO_ATADO"] = "1";
        var panel = new Painel(Process.Start(start));
        panel.Listen();
        return panel;
    }

    void Listen()
    {
        process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs line)
        {
            lock (errors) if (line.Data != null && errors.Length < 2000) errors.AppendLine(line.Data);
        };
        process.BeginErrorReadLine();
        string text;
        while (Url == null && (text = process.StandardOutput.ReadLine()) != null)
        {
            var found = Regex.Match(text, @"http://127\.0\.0\.1:\d+/#chave=[0-9a-f]+");
            if (found.Success) Url = found.Value;
        }
        if (Url == null)
        {
            process.WaitForExit(5000);
            throw new InvalidOperationException(Errors);
        }
        var reader = new Thread((ThreadStart)delegate
        {
            string line;
            while ((line = process.StandardOutput.ReadLine()) != null)
                if (line.StartsWith("nitido:ocupado ", StringComparison.Ordinal)) busy = line.EndsWith("1", StringComparison.Ordinal);
            // The output closes when the process ends.
            var died = Died;
            if (!stopping && died != null) died();
        });
        reader.IsBackground = true;
        reader.Start();
    }

    public void Stop()
    {
        stopping = true;
        try
        {
            process.StandardInput.Close();
            if (!process.WaitForExit(ClosingTime)) process.Kill();
        }
        catch (InvalidOperationException) { }
        catch (IOException) { }
    }
}

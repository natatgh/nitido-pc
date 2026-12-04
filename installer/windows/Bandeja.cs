// For a Windows without the WebView2 component: the panel opens in the browser, with an icon
// near the clock to come back to it or close it.
using System;
using System.Diagnostics;
using System.Threading;
using System.Windows.Forms;

static class Bandeja
{
    /// <summary>Stays until closed. True when another copy asked it to close.</summary>
    public static bool Show(Painel panel, EventWaitHandle open, EventWaitHandle quit)
    {
        using (var screen = new Control())
        using (var tray = new NotifyIcon())
        {
            var created = screen.Handle;
            var context = new ApplicationContext();
            Action leave = delegate { context.ExitThread(); };
            Action show = delegate { OpenBrowser(panel.Url); };
            Action died = delegate
            {
                screen.BeginInvoke((MethodInvoker)delegate
                {
                    NitidoPC.Fail("O painel fechou sozinho. " + panel.Errors);
                    leave();
                });
            };
            panel.Died += died;

            var menu = new ContextMenuStrip();
            menu.Items.Add("Abrir o painel", null, delegate { show(); });
            menu.Items.Add("Encerrar", null, delegate { leave(); });
            tray.Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            tray.Text = NitidoPC.Title;
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += delegate { show(); };
            tray.Visible = !NitidoPC.Unattended;
            tray.ShowBalloonTip(8000, NitidoPC.Title,
                "Sem o componente WebView2 do Windows, o painel abre no navegador. Para voltar ou encerrar, use este ícone.",
                ToolTipIcon.Info);

            bool quitAsked;
            using (var requests = new Pedidos(open, quit, screen, show, leave))
            {
                show();
                Application.Run(context);
                quitAsked = requests.QuitAsked;
            }
            panel.Died -= died;
            tray.Visible = false;
            return quitAsked;
        }
    }

    static void OpenBrowser(string url)
    {
        if (NitidoPC.Unattended) return;
        try
        {
            var start = new ProcessStartInfo(url);
            start.UseShellExecute = true;
            Process.Start(start);
        }
        catch (Exception)
        {
            NitidoPC.Fail("Não foi possível abrir o navegador. Defina um navegador padrão no Windows.");
        }
    }
}

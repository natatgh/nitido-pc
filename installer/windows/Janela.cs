// The window of the program: the panel drawn by the WebView2 component of Windows. There is no
// Windows title bar: the console of the interface is the window, with its own buttons.
using System;
using System.Drawing;
using System.IO;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

sealed class Janela : Form
{
    // The black outline of the console. These pixels belong to the window and resize it.
    const int Outline = 4;
    // Rounding of the corners and the length of each corner that resizes both ways.
    const int Corner = 22, CornerGrip = 24;
    const int Restore = 9;
    const int StyleIndex = -16, ThickFrame = 0x40000;
    // Keep position, size, order and focus; only recompute the frame.
    const int FrameChanged = 0x37;
    const int SizeLimits = 0x24, CalculateFrame = 0x83, HitTest = 0x84, PaintFrame = 0x85, ActivateFrame = 0x86;
    // Asks the desktop compositor to draw nothing of its own around the window.
    const int FrameDrawing = 2, NoFrameDrawing = 1;

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    [StructLayout(LayoutKind.Sequential)]
    struct Limits { public Point Reserved, MaxSize, MaxPosition, MinTrack, MaxTrack; }

    [DllImport("user32.dll")]
    static extern int GetWindowLong(IntPtr window, int index);

    [DllImport("user32.dll")]
    static extern int SetWindowLong(IntPtr window, int index, int value);

    [DllImport("user32.dll")]
    static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, int flags);

    [DllImport("gdi32.dll")]
    static extern IntPtr CreateRoundRectRgn(int left, int top, int right, int bottom, int width, int height);

    [DllImport("gdi32.dll")]
    static extern bool DeleteObject(IntPtr handle);

    [DllImport("user32.dll")]
    static extern uint GetDpiForWindow(IntPtr window);

    [DllImport("user32.dll")]
    static extern bool IsZoomed(IntPtr window);

    [DllImport("user32.dll")]
    static extern bool ShowWindow(IntPtr window, int command);

    [DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr window);

    [DllImport("user32.dll")]
    static extern bool IsIconic(IntPtr window);

    // A component that starts but never draws the panel would leave an empty window.
    const int LoadingTime = 40000;

    readonly Painel panel;
    readonly System.Windows.Forms.Timer loading = new System.Windows.Forms.Timer();
    readonly WebView2 view = new WebView2();
    readonly string origin;
    bool forced;
    bool reloaded;
    bool unusable;

    /// <summary>True when Windows has the component the window needs.</summary>
    public static bool Available()
    {
        try { return Probe(); }
        catch (Exception) { return false; }
    }

    // Apart, so that a missing library is caught by the caller.
    [MethodImpl(MethodImplOptions.NoInlining)]
    static bool Probe()
    {
        return !string.IsNullOrEmpty(CoreWebView2Environment.GetAvailableBrowserVersionString());
    }

    /// <summary>Shows the window until it is closed. False when the component could not start.</summary>
    public static bool Run(Painel panel, EventWaitHandle open, EventWaitHandle quit, out bool quitAsked)
    {
        using (var window = new Janela(panel))
        {
            var created = window.Handle;
            Action died = delegate
            {
                try
                {
                    window.BeginInvoke((MethodInvoker)delegate
                    {
                        NitidoPC.Fail("O painel fechou sozinho. " + panel.Errors);
                        window.Quit();
                    });
                }
                catch (InvalidOperationException) { }
            };
            panel.Died += died;
            using (var requests = new Pedidos(open, quit, window, window.BringForward, window.Quit))
            {
                Application.Run(window);
                quitAsked = requests.QuitAsked;
            }
            panel.Died -= died;
            return !window.unusable;
        }
    }

    Janela(Painel panel)
    {
        this.panel = panel;
        origin = new Uri(panel.Url).GetLeftPart(UriPartial.Authority);
        Text = NitidoPC.Title;
        Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = Color.Black;
        FormBorderStyle = FormBorderStyle.None;
        Place();
        view.Dock = DockStyle.Fill;
        view.DefaultBackgroundColor = Color.Black;
        view.AllowExternalDrop = false;
        Controls.Add(view);
    }

    void Place()
    {
        float scale;
        using (var screen = Graphics.FromHwnd(IntPtr.Zero)) scale = screen.DpiX / 96f;
        var area = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min((int)(1280 * scale), area.Width * 94 / 100), Math.Min((int)(880 * scale), area.Height * 94 / 100));
        MinimumSize = new Size(Math.Min((int)(420 * scale), area.Width), Math.Min((int)(520 * scale), area.Height));
        if (!NitidoPC.Unattended)
        {
            StartPosition = FormStartPosition.CenterScreen;
            return;
        }
        // The install test opens the real window where nobody sees it.
        StartPosition = FormStartPosition.Manual;
        Location = new Point(-32000, -32000);
        ShowInTaskbar = false;
    }

    protected override bool ShowWithoutActivation
    {
        get { return NitidoPC.Unattended; }
    }

    // Without a title bar, but still a window Windows can resize and snap. The style is added
    // after creation: declared before it, Windows Forms counts a frame and the window grows
    // every time it is restored.
    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        SetWindowLong(Handle, StyleIndex, GetWindowLong(Handle, StyleIndex) | ThickFrame);
        // The style would bring back a light strip of the Windows frame over the top outline.
        int drawing = NoFrameDrawing;
        DwmSetWindowAttribute(Handle, FrameDrawing, ref drawing, sizeof(int));
        SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, FrameChanged);
    }

    int Scaled(int pixels)
    {
        return (int)(pixels * GetDpiForWindow(Handle) / 96);
    }

    protected override void WndProc(ref Message message)
    {
        // The whole window is ours: no frame is drawn around the console.
        if (message.Msg == CalculateFrame && message.WParam != IntPtr.Zero)
        {
            message.Result = IntPtr.Zero;
            return;
        }
        if (message.Msg == PaintFrame)
        {
            message.Result = IntPtr.Zero;
            return;
        }
        // Told not to repaint the frame when the window gains or loses focus.
        if (message.Msg == ActivateFrame) message.LParam = (IntPtr)(-1);
        base.WndProc(ref message);
        if (message.Msg == SizeLimits) StopAtTaskbar(message.LParam);
        else if (message.Msg == HitTest && !IsZoomed(Handle)) message.Result = (IntPtr)Grip(message.LParam, (int)message.Result);
    }

    // Without a title bar Windows would maximize over the taskbar.
    void StopAtTaskbar(IntPtr proposed)
    {
        var screen = Screen.FromHandle(Handle);
        var free = screen.WorkingArea;
        // A hidden taskbar still needs one pixel to be called back.
        int height = free.Equals(screen.Bounds) ? free.Height - 1 : free.Height;
        var limits = (Limits)Marshal.PtrToStructure(proposed, typeof(Limits));
        limits.MaxPosition = new Point(free.Left - screen.Bounds.Left, free.Top - screen.Bounds.Top);
        limits.MaxSize = new Point(free.Width, height);
        Marshal.StructureToPtr(limits, proposed, false);
    }

    // Which edge or corner of the outline the pointer is on.
    int Grip(IntPtr position, int otherwise)
    {
        long packed = position.ToInt64();
        var at = PointToClient(new Point((short)(packed & 0xffff), (short)((packed >> 16) & 0xffff)));
        int edge = Scaled(Outline), corner = Scaled(CornerGrip);
        bool left = at.X < edge, right = at.X >= ClientSize.Width - edge;
        bool top = at.Y < edge, bottom = at.Y >= ClientSize.Height - edge;
        if (!left && !right && !top && !bottom) return otherwise;
        bool west = at.X < corner, east = at.X >= ClientSize.Width - corner;
        bool north = at.Y < corner, south = at.Y >= ClientSize.Height - corner;
        if (north && west) return 13;
        if (north && east) return 14;
        if (south && west) return 16;
        if (south && east) return 17;
        if (left) return 10;
        if (right) return 11;
        return top ? 12 : 15;
    }

    // The outline and the rounded corners of the console, which maximized fills the screen.
    void Shape()
    {
        bool full = WindowState == FormWindowState.Maximized;
        Padding = new Padding(full ? 0 : Scaled(Outline));
        var previous = Region;
        if (full) Region = null;
        else
        {
            int round = Scaled(Corner) * 2;
            IntPtr shape = CreateRoundRectRgn(0, 0, Width + 1, Height + 1, round, round);
            Region = System.Drawing.Region.FromHrgn(shape);
            DeleteObject(shape);
        }
        if (previous != null) previous.Dispose();
    }

    protected override void OnSizeChanged(EventArgs e)
    {
        base.OnSizeChanged(e);
        if (!IsHandleCreated || WindowState == FormWindowState.Minimized) return;
        Shape();
        TellState();
    }

    void TellState()
    {
        if (view.IsDisposed || view.CoreWebView2 == null) return;
        view.CoreWebView2.PostWebMessageAsString(WindowState == FormWindowState.Maximized ? "janela:maximizada" : "janela:normal");
    }

    // The three buttons of the console; nothing else is accepted from the page.
    void Obey(string asked)
    {
        if (asked == "janela:minimizar") WindowState = FormWindowState.Minimized;
        else if (asked == "janela:maximizar")
            WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
        else if (asked == "janela:fechar") BeginInvoke((MethodInvoker)Close);
        else if (asked == "janela:estado") TellState();
    }

    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        Shape();
        loading.Interval = LoadingTime;
        loading.Tick += delegate { GiveUp("A janela não carregou o painel a tempo."); };
        loading.Start();
        try
        {
            var options = new CoreWebView2EnvironmentOptions();
            options.Language = "pt-BR";
            var environment = await CoreWebView2Environment.CreateAsync(null, DataFolder(), options);
            await view.EnsureCoreWebView2Async(environment);
            if (IsDisposed) return;
            Restrict(view.CoreWebView2);
            view.CoreWebView2.Navigate(panel.Url);
        }
        catch (Exception error)
        {
            GiveUp(error.ToString());
        }
    }

    // The browser and the icon near the clock take over.
    void GiveUp(string reason)
    {
        loading.Stop();
        if (IsDisposed || forced) return;
        if (NitidoPC.Unattended) Console.Error.WriteLine(reason);
        unusable = true;
        Quit();
    }

    static string DataFolder()
    {
        string other = Environment.GetEnvironmentVariable("NITIDO_DADOS_JANELA");
        if (!string.IsNullOrEmpty(other)) return other;
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NitidoPC", "janela");
    }

    // The window shows the panel of this run and nothing else.
    void Restrict(CoreWebView2 page)
    {
        var settings = page.Settings;
        settings.AreDevToolsEnabled = false;
        settings.AreDefaultContextMenusEnabled = false;
        settings.AreBrowserAcceleratorKeysEnabled = false;
        settings.AreHostObjectsAllowed = false;
        // The page only sends what its three window buttons ask for.
        settings.IsWebMessageEnabled = true;
        // Lets the top plate of the console move the window, as a title bar would.
        settings.IsNonClientRegionSupportEnabled = true;
        settings.IsStatusBarEnabled = false;
        settings.IsGeneralAutofillEnabled = false;
        settings.IsPasswordAutosaveEnabled = false;
        settings.IsSwipeNavigationEnabled = false;
        page.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs move)
        {
            if (!move.Uri.StartsWith(origin + "/", StringComparison.Ordinal)) move.Cancel = true;
        };
        page.WebMessageReceived += delegate(object sender, CoreWebView2WebMessageReceivedEventArgs message)
        {
            if (message.Source.StartsWith(origin + "/", StringComparison.Ordinal)) Obey(message.TryGetWebMessageAsString());
        };
        page.NavigationCompleted += delegate(object sender, CoreWebView2NavigationCompletedEventArgs arrived)
        {
            if (arrived.IsSuccess) loading.Stop();
        };
        page.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs wanted) { wanted.Handled = true; };
        page.PermissionRequested += delegate(object sender, CoreWebView2PermissionRequestedEventArgs wanted)
        {
            wanted.State = CoreWebView2PermissionState.Deny;
        };
        page.LaunchingExternalUriScheme += delegate(object sender, CoreWebView2LaunchingExternalUriSchemeEventArgs wanted) { wanted.Cancel = true; };
        // Only files the panel itself builds, such as the report, can be saved.
        page.DownloadStarting += delegate(object sender, CoreWebView2DownloadStartingEventArgs download)
        {
            if (!download.DownloadOperation.Uri.StartsWith("blob:" + origin + "/", StringComparison.Ordinal)) download.Cancel = true;
        };
        page.ProcessFailed += delegate(object sender, CoreWebView2ProcessFailedEventArgs failure)
        {
            if (failure.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited && !reloaded)
            {
                reloaded = true;
                page.Navigate(panel.Url);
            }
            else if (failure.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited ||
                     failure.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited)
            {
                BeginInvoke((MethodInvoker)delegate
                {
                    NitidoPC.Fail("A tela do programa parou de responder. Abra de novo.");
                    Quit();
                });
            }
        };
    }

    void BringForward()
    {
        if (NitidoPC.Unattended) return;
        if (IsIconic(Handle)) ShowWindow(Handle, Restore);
        Activate();
        SetForegroundWindow(Handle);
    }

    /// <summary>Closes without asking: requested by the installer, or nothing left to show.</summary>
    void Quit()
    {
        forced = true;
        Close();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        if (forced || e.CloseReason != CloseReason.UserClosing || !panel.Busy || NitidoPC.Unattended) return;
        e.Cancel = MessageBox.Show(this,
            "Há uma tarefa em andamento.\n\nFechar mesmo assim? O que já começou pode continuar sem aparecer na tela.",
            NitidoPC.Title, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes;
    }
}

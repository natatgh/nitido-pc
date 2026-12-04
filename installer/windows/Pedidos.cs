// Requests from other copies of the program: show yourself, or close.
using System;
using System.Threading;
using System.Windows.Forms;

sealed class Pedidos : IDisposable
{
    readonly ManualResetEvent done = new ManualResetEvent(false);
    readonly Thread listener;

    public bool QuitAsked { get; private set; }

    public Pedidos(EventWaitHandle open, EventWaitHandle quit, Control screen, Action show, Action close)
    {
        listener = new Thread((ThreadStart)delegate
        {
            while (true)
            {
                int asked = WaitHandle.WaitAny(new WaitHandle[] { done, quit, open });
                if (asked == 0) return;
                if (asked == 1) QuitAsked = true;
                try { screen.BeginInvoke((MethodInvoker)delegate { if (asked == 1) close(); else show(); }); }
                catch (InvalidOperationException) { return; }
                if (asked == 1) return;
            }
        });
        listener.IsBackground = true;
        listener.Start();
    }

    // Stops listening, so that a request made while closing stays pending.
    public void Dispose()
    {
        done.Set();
        listener.Join(2000);
    }
}

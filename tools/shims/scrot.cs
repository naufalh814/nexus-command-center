using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Windows.Forms;

/// <summary>
/// Windows shim for scrot — captures the screen and saves PNG.
/// Compatible with background sessions and interactive desktop sessions.
/// </summary>
class ScrotShim
{
    [DllImport("user32.dll", SetLastError = true)]
    static extern IntPtr OpenInputDesktop(uint dwFlags, bool fInherit, uint dwDesiredAccess);

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool SetThreadDesktop(IntPtr hDesktop);

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool CloseDesktop(IntPtr hDesktop);

    [DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();

    static int Main(string[] args)
    {
        if (args.Length < 1)
        {
            Console.Error.WriteLine("Usage: scrot <output.png>");
            return 1;
        }

        string outFile = args[0];

        try
        {
            try { SetProcessDPIAware(); } catch { }

            IntPtr hDesk = OpenInputDesktop(0, false, 0x01FF);
            if (hDesk != IntPtr.Zero)
            {
                SetThreadDesktop(hDesk);
            }

            Rectangle bounds = SystemInformation.VirtualScreen;
            if (bounds.Width <= 0 || bounds.Height <= 0)
            {
                bounds = Screen.PrimaryScreen.Bounds;
            }

            using (Bitmap bmp = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format32bppArgb))
            {
                using (Graphics g = Graphics.FromImage(bmp))
                {
                    g.CopyFromScreen(bounds.Location, Point.Empty, bounds.Size, CopyPixelOperation.SourceCopy);
                }
                bmp.Save(outFile, ImageFormat.Png);
            }

            if (hDesk != IntPtr.Zero)
            {
                CloseDesktop(hDesk);
            }

            return 0;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("Screenshot failed: " + ex.Message);
            return 1;
        }
    }
}

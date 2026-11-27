using System;
using System.Runtime.InteropServices;
using System.Collections.Generic;

/// <summary>
/// Windows shim for xdotool — translates "xdotool key <X11-keyname>"
/// into Win32 keybd_event calls so the NEXUS PC remote_key API works
/// on Windows without modification.
/// </summary>
class XdotoolShim
{
    [DllImport("user32.dll", SetLastError = true)]
    static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    [DllImport("user32.dll", SetLastError = true)]
    static extern IntPtr OpenInputDesktop(uint dwFlags, bool fInherit, uint dwDesiredAccess);

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool SetThreadDesktop(IntPtr hDesktop);

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool CloseDesktop(IntPtr hDesktop);

    const uint KEYEVENTF_KEYDOWN = 0x0000;
    const uint KEYEVENTF_KEYUP   = 0x0002;
    const uint KEYEVENTF_EXTENDEDKEY = 0x0001;

    static readonly Dictionary<string, byte> KeyMap =
        new Dictionary<string, byte>(StringComparer.OrdinalIgnoreCase)
    {
        // Arrow / navigation
        { "Left",    0x25 }, { "Right",   0x27 },
        { "Up",      0x26 }, { "Down",    0x28 },
        { "Return",  0x0D }, { "space",   0x20 },
        { "Tab",     0x09 }, { "Escape",  0x1B },
        { "BackSpace", 0x08 },

        // Function keys
        { "F1", 0x70 }, { "F2", 0x71 }, { "F3", 0x72 }, { "F4", 0x73 },
        { "F5", 0x74 }, { "F6", 0x75 }, { "F7", 0x76 }, { "F8", 0x77 },
        { "F9", 0x78 }, { "F10", 0x79 }, { "F11", 0x7A }, { "F12", 0x7B },

        // Letter keys (for PowerPoint blank-screen etc.)
        { "b", 0x42 }, { "w", 0x57 },

        // XF86 media keys -> Windows VK_MEDIA_*
        { "XF86AudioPlay",          0xB3 },   // VK_MEDIA_PLAY_PAUSE
        { "XF86AudioPause",         0xB3 },
        { "XF86AudioStop",          0xB2 },   // VK_MEDIA_STOP
        { "XF86AudioNext",          0xB0 },   // VK_MEDIA_NEXT_TRACK
        { "XF86AudioPrev",          0xB1 },   // VK_MEDIA_PREV_TRACK
        { "XF86AudioMute",          0xAD },   // VK_VOLUME_MUTE
        { "XF86AudioRaiseVolume",   0xAF },   // VK_VOLUME_UP
        { "XF86AudioLowerVolume",   0xAE },   // VK_VOLUME_DOWN
    };

    static int Main(string[] args)
    {
        if (args.Length < 2 || !args[0].Equals("key", StringComparison.OrdinalIgnoreCase))
        {
            Console.Error.WriteLine("Usage: xdotool key <keyname>");
            return 1;
        }

        string keyName = args[1];
        byte vk;
        if (!KeyMap.TryGetValue(keyName, out vk))
        {
            Console.Error.WriteLine("Unknown key: " + keyName);
            return 1;
        }

        IntPtr hDesk = IntPtr.Zero;
        try
        {
            hDesk = OpenInputDesktop(0, false, 0x01FF);
            if (hDesk != IntPtr.Zero)
            {
                SetThreadDesktop(hDesk);
            }
        }
        catch { }

        uint flagsDown = KEYEVENTF_KEYDOWN;
        uint flagsUp   = KEYEVENTF_KEYUP;

        if ((vk >= 0x21 && vk <= 0x28) || (vk >= 0xAD && vk <= 0xB3))
        {
            flagsDown |= KEYEVENTF_EXTENDEDKEY;
            flagsUp   |= KEYEVENTF_EXTENDEDKEY;
        }

        keybd_event(vk, 0, flagsDown, UIntPtr.Zero);
        System.Threading.Thread.Sleep(50);
        keybd_event(vk, 0, flagsUp, UIntPtr.Zero);

        if (hDesk != IntPtr.Zero)
        {
            try { CloseDesktop(hDesk); } catch { }
        }

        return 0;
    }
}

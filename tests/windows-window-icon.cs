// Native icon lookup for the x64 Windows release smoke test. Returned handles are borrowed.
using System;
using System.Runtime.InteropServices;
public static class YmmWindowIcon {
    [DllImport("user32.dll", EntryPoint="SendMessageTimeoutW")]
    static extern IntPtr Send(IntPtr w, uint msg, IntPtr wp, IntPtr lp, uint flags, uint ms, out IntPtr result);
    [DllImport("user32.dll", EntryPoint="GetClassLongPtrW")]
    static extern IntPtr ClassLong(IntPtr w, int index);
    public static IntPtr Get(IntPtr window) {
        foreach (int kind in new [] { 2, 0, 1 }) {
            IntPtr icon;
            if (Send(window, 0x7f, (IntPtr)kind, IntPtr.Zero, 2, 1000, out icon) != IntPtr.Zero && icon != IntPtr.Zero) return icon;
        }
        var small = ClassLong(window, -34);
        return small != IntPtr.Zero ? small : ClassLong(window, -14);
    }
}

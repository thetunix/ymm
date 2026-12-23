// Window geometry of the explicitly specified disposable YMM process, never the active desktop.
using System;
using System.Runtime.InteropServices;
using System.Diagnostics;
public static class YmmWindowGeometry {
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int l,t,r,b; }
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr w,IntPtr after,int x,int y,int width,int height,uint flags);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr w,out RECT rect);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w,out RECT rect);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr w);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int n);
    public static string Resize(int pid,int requested,int requestedHeight) {
        SetThreadDpiAwarenessContext(new IntPtr(-4));
        using(var p = Process.GetProcessById(pid)) {
          if(p.ProcessName!="ymm-rust") throw new Exception("Wrong process");
          var w=p.MainWindowHandle; if(w==IntPtr.Zero) throw new Exception("No test window");
          int sw=GetSystemMetrics(0),sh=GetSystemMetrics(1);
          int width=Math.Min(sw,requested),height=Math.Min(sh,requestedHeight);
          if(!SetWindowPos(w,IntPtr.Zero,Math.Max(0,(sw-width)/2),Math.Max(0,(sh-height)/2),width,height,0x14))
              throw new Exception("Resize failed");
          RECT c,b; if(!GetClientRect(w,out c)||!GetWindowRect(w,out b)) throw new Exception("Cannot read size");
          return "["+sw+","+sh+","+(b.r-b.l)+","+(b.b-b.t)+","+(c.r-c.l)+","+(c.b-c.t)+","+GetDpiForWindow(w)+"]";
        }
    }
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr w,IntPtr hdc,uint flags);
    public static string Capture(int pid, string file, int x, int navY, int heroY) {
        SetThreadDpiAwarenessContext(new IntPtr(-4));
        using(var p = Process.GetProcessById(pid)) {
          if(p.ProcessName!="ymm-rust") throw new Exception("Wrong process");
          var w=p.MainWindowHandle; RECT rc;
          if(w==IntPtr.Zero||!GetClientRect(w,out rc)||rc.r<300||rc.b<150) throw new Exception("Cannot capture test window");
          using(var b=new System.Drawing.Bitmap(rc.r,rc.b)) {
            using(var g=System.Drawing.Graphics.FromImage(b)){var d=g.GetHdc();try{if(!PrintWindow(w,d,3))throw new Exception("Window capture unsupported");}finally{g.ReleaseHdc(d);}}
            int lo=255,hi=0,sat=0;
            for(int iy=7;iy<b.Height;iy+=23)for(int ix=7;ix<b.Width;ix+=23){var c=b.GetPixel(ix,iy);int n=(c.R+c.G+c.B)/3;lo=Math.Min(lo,n);hi=Math.Max(hi,n);if(Math.Max(c.R,Math.Max(c.G,c.B))-Math.Min(c.R,Math.Min(c.G,c.B))>22)sat++;}
            if(hi-lo<40 || sat<3) return "[-1,-1,"+(hi-lo)+","+sat+"]"; // compositor did not return this window's real pixels
            int[] dlt={-1,-1},ys={navY,heroY};
            for(int i=0;i<2;i++){int y=ys[i];if(x>0 && x<b.Width && y>4 && y+4<b.Height){var a=b.GetPixel(x,y-4);var z=b.GetPixel(x,y+3);dlt[i]=Math.Max(Math.Abs(a.R-z.R),Math.Max(Math.Abs(a.G-z.G),Math.Abs(a.B-z.B)));}}
            b.Save(file,System.Drawing.Imaging.ImageFormat.Png);
            return "["+dlt[0]+","+dlt[1]+","+(hi-lo)+","+sat+"]";
          }
        }
    }
}

package com.ymm.music;

import android.app.Activity;
import android.graphics.*;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.*;
import android.webkit.WebView;
import android.widget.FrameLayout;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

/** The WebView is the safe viewport. Its fixed buttons, dialogs, popovers and JS layout
 * all see the same physical extent. Gesture navigation gets the unchanged full viewport. */
final class ButtonNavigationFrame extends FrameLayout {
    interface InsetsListener { void changed(WindowInsetsCompat remaining); }
    InsetsListener onInsets;
    private WindowInsetsCompat latest;
    private Insets reserved = Insets.NONE;
    private final Activity activity;
    private final WebView web;
    private final Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final int[] location = new int[2];
    private final Rect band = new Rect();
    // Only a tiny, in-memory, low-pass edge sample, never the screen or a stored screenshot.
    private final Bitmap[] colors = new Bitmap[3];
    private static final int LOW_PASS = 20;
    private static final long SAMPLE_INTERVAL_MS = 850;
    private long lastSample;
    private int generation;
    private final Runnable sample = this::sampleBands;
    ButtonNavigationFrame(Activity activity, WebView web) {
        super(activity);
        this.activity=activity;
        this.web=web;
        setWillNotDraw(false);
        addView(web,new LayoutParams(LayoutParams.MATCH_PARENT,LayoutParams.MATCH_PARENT));
        // Preserve the original shell's JS-owned inset handling on the child as well.
        // In gesture mode WebView must not start applying native padding/env in addition.
        ViewCompat.setOnApplyWindowInsetsListener(web,(v,remaining)->remaining);
        ViewCompat.setOnApplyWindowInsetsListener(this,(v,insets)->{
            boolean keyboardClosed=latest!=null && latest.isVisible(WindowInsetsCompat.Type.ime())
                    && !insets.isVisible(WindowInsetsCompat.Type.ime());
            latest=insets;
            Insets next=buttonArea(insets);
            if (!next.equals(reserved)) {
                reserved=next; generation++; lastSample=0;
                for (int i=0;i<colors.length;i++) colors[i]=null;
                LayoutParams layout=(LayoutParams)web.getLayoutParams();
                layout.setMargins(next.left,0,next.right,next.bottom);
                web.setLayoutParams(layout);
                invalidate();
                refresh();
            }
            if(keyboardClosed)refresh();
            WindowInsetsCompat remaining=remainingInsets();
            if(onInsets!=null)onInsets.changed(remaining);
            // Do not hand WebView the already-reserved nav padding a second time.
            return remaining;
        });
    }

    static Insets buttonArea(WindowInsetsCompat w) {
        Insets nav=w.getInsets(WindowInsetsCompat.Type.navigationBars());
        Insets taps=w.getInsets(WindowInsetsCompat.Type.tappableElement());
        // Ignore the tappable status bar, display cutout, IME and gesture-only nav handles.
        return Insets.of(Math.min(nav.left,taps.left),0,Math.min(nav.right,taps.right),
                Math.min(nav.bottom,taps.bottom));
    }

    WindowInsetsCompat remainingInsets() {
        WindowInsetsCompat source=latest!=null?latest:ViewCompat.getRootWindowInsets(this);
        if(source==null)return null;
        return source.inset(reserved.left,0,reserved.right,reserved.bottom);
    }

    boolean hasButtonArea() { return !reserved.equals(Insets.NONE); }

    @Override protected void onAttachedToWindow(){
        super.onAttachedToWindow(); ViewCompat.requestApplyInsets(this);
    }
    @Override protected void onDetachedFromWindow(){
        generation++; removeCallbacks(sample); super.onDetachedFromWindow();
    }
    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused); if (focused) refresh();
    }
    @Override protected void onSizeChanged(int w,int h,int oldW,int oldH) {
        super.onSizeChanged(w,h,oldW,oldH); generation++; refresh();
    }

    // One trailing sample after a real layout/appearance change, never a polling or frame loop.
    void refresh() {
        removeCallbacks(sample);
        if (!hasButtonArea() || !isAttachedToWindow() || !hasWindowFocus() ||
                latest==null || latest.isVisible(WindowInsetsCompat.Type.ime())) return;
        postDelayed(sample,Math.max(180,lastSample+SAMPLE_INTERVAL_MS-SystemClock.uptimeMillis()));
    }

    private void sampleBands() {
        lastSample=SystemClock.uptimeMillis();
        if (!isAttachedToWindow() || !hasWindowFocus() || reserved.equals(Insets.NONE)
                || latest==null || latest.isVisible(WindowInsetsCompat.Type.ime())
                || web.getWidth()<2 || web.getHeight()<2) return;
        web.getLocationInWindow(location);
        int x=location[0],y=location[1],w=web.getWidth(),h=web.getHeight();
        for(int edge=0;edge<3;edge++) {
            int amount=edge==0?reserved.left:edge==1?reserved.right:reserved.bottom;
            if(amount==0)continue;
            // Sample only APP pixels just inside the safe boundary, not the system bar.
            int depth=Math.min(amount,Math.min(w,h));
            Rect src=edge==0?new Rect(x,y,x+depth,y+h):edge==1?
                    new Rect(x+w-depth,y,x+w,y+h):new Rect(x,y+h-depth,x+w,y+h);
            boolean vertical=edge!=2;
            Bitmap tiny=Bitmap.createBitmap(vertical?1:LOW_PASS,vertical?LOW_PASS:1,Bitmap.Config.ARGB_8888);
            int epoch=generation, index=edge;
            try {
                PixelCopy.request(activity.getWindow(),src,tiny,result->{
                    if(result!=PixelCopy.SUCCESS||epoch!=generation||!isAttachedToWindow())return;
                    // Smooth away individual glyphs before interpolation. Never display a sharp reflection.
                    int[] samples=new int[LOW_PASS];
                    for(int i=0;i<LOW_PASS;i++)samples[i]=tiny.getPixel(vertical?0:i,vertical?i:0);
                    for(int i=0;i<LOW_PASS;i++){
                        int r=0,g=0,b=0;
                        for(int k=-2;k<=2;k++){int c=samples[Math.max(0,Math.min(i+k,LOW_PASS-1))];
                            r+=Color.red(c);g+=Color.green(c);b+=Color.blue(c);}
                        tiny.setPixel(vertical?0:i,vertical?i:0,Color.rgb(r/5,g/5,b/5));
                    }
                    colors[index]=tiny; invalidate();
                },ui);
            } catch(IllegalArgumentException ignored) { /* detached/starting window: use scrim */ }
        }
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int w=getWidth(),h=getHeight();
        for(int i=0;i<3;i++) {
            if(i==0)band.set(0,0,reserved.left,h);
            else if(i==1)band.set(w-reserved.right,0,w,h);
            else band.set(0,h-reserved.bottom,w,h);
            if(band.isEmpty())continue;
            paint.setColor(0xff17171a);
            canvas.drawRect(band,paint);
            if(colors[i]!=null){paint.setColor(Color.WHITE);canvas.drawBitmap(colors[i],null,band,paint);}
            paint.setColor(0x860b0c10);canvas.drawRect(band,paint);
        }
    }
}

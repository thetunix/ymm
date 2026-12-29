package com.ymm.music;

import static org.junit.Assert.*;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.drawable.AdaptiveIconDrawable;
import android.graphics.drawable.Drawable;
import android.os.Build;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class LauncherBrandTest {
    @Test public void installedLauncherMatchesIosAndWindows() {
        Context app = InstrumentationRegistry.getInstrumentation().getTargetContext();
        PackageManager pm = app.getPackageManager();
        ResolveInfo target = pm.resolveActivity(new Intent(Intent.ACTION_MAIN)
                .addCategory(Intent.CATEGORY_LAUNCHER).setPackage(app.getPackageName()), 0);
        assertNotNull("Launcher activity", target);
        assertEquals("YMM Music", pm.getApplicationLabel(app.getApplicationInfo()).toString());
        assertEquals("YMM Music", target.loadLabel(pm).toString());
        Drawable icon = target.loadIcon(pm);
        assertTrue("Adaptive artwork", icon instanceof AdaptiveIconDrawable);
        AdaptiveIconDrawable adaptive = (AdaptiveIconDrawable)icon;
        if (Build.VERSION.SDK_INT >= 33) assertNotNull("Themed icon", adaptive.getMonochrome());

        // Test what PackageManager returns, including Android's adaptive-layer scaling.
        final int size = 240;
        Bitmap image = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        icon.setBounds(0, 0, size, size);
        icon.draw(new Canvas(image));
        int[] x = {258,424,590,756}, h = {260,460,600,380};
        for (int i=0; i<x.length; i++) {
            int col = Math.round(x[i]*size/1024f), n = 0;
            for (int y=0; y<size; y++) {
                int px=image.getPixel(col,y);
                if (Color.alpha(px)>245 && Color.red(px)>235 && Color.green(px)>180 && Color.blue(px)<60) n++;
            }
            assertEquals("Bar " + i + " relative height", h[i]*size/1024f, n, 3f);
        }
        assertEquals("Background in central gap", Color.rgb(11,11,13), image.getPixel(size/2+2, size/2));
    }
}

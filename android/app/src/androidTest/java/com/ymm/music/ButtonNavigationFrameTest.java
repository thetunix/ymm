package com.ymm.music;

import android.os.SystemClock;
import android.graphics.Bitmap;
import android.content.Context;
import android.view.*;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.*;
import static org.junit.Assert.*;

/** No account, audio or remote content. Exercise actual packaged player markup, styles and
 * its real settings handlers inside the application's own native WebView and Activity. */
@RunWith(AndroidJUnit4.class)
@androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
public class ButtonNavigationFrameTest {
    @org.junit.Rule public androidx.test.rule.GrantPermissionRule notifications=
            androidx.test.rule.GrantPermissionRule.grant(android.Manifest.permission.POST_NOTIFICATIONS);

    @Test public void buttonAndGestureInsetsAreSeparatePerEdge() {
        for(int[] test:new int[][]{{0,0,48,0,0,48,0,0,48},{0,0,24,0,0,0,0,0,0},
                {48,0,0,48,0,0,48,0,0},{0,48,0,0,48,0,0,48,0},{0,0,0,0,48,0,0,0,0}}){
            WindowInsetsCompat w=new WindowInsetsCompat.Builder()
                    .setInsets(WindowInsetsCompat.Type.navigationBars(),Insets.of(test[0],0,test[1],test[2]))
                    .setInsets(WindowInsetsCompat.Type.tappableElement(),Insets.of(test[3],64,test[4],test[5]))
                    .build();
            assertEquals(Insets.of(test[6],0,test[7],test[8]),ButtonNavigationFrame.buttonArea(w));
        }
    }

    private static String asset(String path)throws IOException{
        try(InputStream s=InstrumentationRegistry.getInstrumentation().getTargetContext().getAssets().open("www/"+path);
            BufferedReader r=new BufferedReader(new InputStreamReader(s,"UTF-8"))){
            StringBuilder out=new StringBuilder();String line;
            while((line=r.readLine())!=null)out.append(line).append('\n');return out.toString();
        }
    }
    private static String inlineAppStyles(String html)throws IOException {
        Matcher links=Pattern.compile("<link\\s+rel=\"stylesheet\"[^>]*href=\"/([^?\"]+)(?:\\?[^\"]*)?\"([^>]*)>").matcher(html);
        StringBuffer out=new StringBuffer();
        while(links.find())links.appendReplacement(out,Matcher.quoteReplacement(
                "<style"+links.group(2)+">"+asset(links.group(1))+"</style>"));
        links.appendTail(out);return out.toString();
    }
    private static String js(ActivityScenario<MainActivity> scenario,String code)throws Exception{
        CountDownLatch done=new CountDownLatch(1);
        AtomicReference<String> result=new AtomicReference<>();
        scenario.onActivity(a->a.web.evaluateJavascript(code,v->{result.set(v);done.countDown();}));
        assertTrue("JS callback",done.await(5,TimeUnit.SECONDS));return result.get();
    }
    private static void waitFor(ActivityScenario<MainActivity> s,String expression)throws Exception{
        for(int i=0;i<80;i++){if("true".equals(js(s,expression)))return;Thread.sleep(100);}
        fail("No match: "+expression);
    }

    private static void evidence(String name)throws Exception {
        Context c=InstrumentationRegistry.getInstrumentation().getTargetContext();
        File dir=new File(c.getExternalFilesDir(null),"nav-qa");
        assertTrue(dir.isDirectory()||dir.mkdirs());
        String mode=InstrumentationRegistry.getArguments().getString("navMode","default");
        Bitmap bitmap=InstrumentationRegistry.getInstrumentation().getUiAutomation().takeScreenshot();
        assertNotNull(bitmap);
        try(FileOutputStream file=new FileOutputStream(new File(dir,mode+"-"+InstrumentationRegistry.getArguments().getString("orientation","default")+"-"+name+".png"))){
            assertTrue(bitmap.compress(Bitmap.CompressFormat.PNG,100,file));
        }finally{bitmap.recycle();}
    }

    @Test public void nativeTapOpensPackagedLyricsSettings()throws Exception{
        String raw=asset("app.html").replaceAll("(?is)<script\\b[^>]*>.*?</script>","")
                .replace("<body>","<body class=\"full-open\">").replace("id=\"full\"","id=\"full\" class=\"on lyon\"");
        String app=asset("js/app.js");
        Matcher handlers=Pattern.compile("(?m)^function setLpOpen[^\\n]*\\nfunction toggleLp[^\\n]*").matcher(app);
        assertTrue("packaged lyrics handlers",handlers.find());
        final String html=inlineAppStyles(raw).replace("</body>","<script>const $=id=>document.getElementById(id);"+handlers.group()
                +";document.querySelector('#full').classList.add('on','lyon');"
                +"document.querySelector('#full').style.setProperty('--player-color','#546a83');"
                +"document.querySelector('#fullbg').style.background='linear-gradient(145deg,#8c7336,#3d5267)';"
                +"document.querySelector('#lyscroll').innerHTML='<div class=\"ly-line cur\">Тест навигации</div>';</script></body>");
        try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
            scenario.onActivity(a->{a.web.stopLoading();a.web.getSettings().setBlockNetworkLoads(true);
                a.web.loadDataWithBaseURL(MainActivity.ORIGIN+"/",html,"text/html","UTF-8",null);});
            waitFor(scenario,"typeof toggleLp==='function' && getComputedStyle(document.getElementById('full')).position==='fixed' && getComputedStyle(document.querySelector('#lpbtn')).display!=='none' && document.readyState==='complete'");
            // Convert actual DOM center to screen coordinates using the app viewport's pixel density.
            String values=js(scenario,"(()=>{const r=document.getElementById('lpbtn').getBoundingClientRect();return [r.left,r.top,r.right,r.bottom,innerWidth].join(',')})()");
            String[] v=values.replace("\"","").split(",");
            float[] rect={Float.parseFloat(v[0]),Float.parseFloat(v[1]),Float.parseFloat(v[2]),Float.parseFloat(v[3])};
            float[] hit=new float[2];
            String mode=InstrumentationRegistry.getArguments().getString("navMode","");
            String orientation=InstrumentationRegistry.getArguments().getString("orientation","");
            scenario.onActivity(a->{
                WebView web=a.web;ButtonNavigationFrame frame=(ButtonNavigationFrame)web.getParent();
                if("landscape".equals(orientation))assertTrue("test is actually landscape",frame.getWidth()>frame.getHeight());
                if("portrait".equals(orientation))assertTrue("test is actually portrait",frame.getWidth()<frame.getHeight());
                Insets area=ButtonNavigationFrame.buttonArea(ViewCompat.getRootWindowInsets(frame));
                assertEquals(frame.getWidth()-area.left-area.right,web.getWidth());
                assertEquals(frame.getHeight()-area.bottom,web.getHeight());
                assertEquals(area.left,web.getLeft());assertEquals(0,web.getTop());
                if("threebutton".equals(mode))assertFalse("real system button area missing",area.equals(Insets.NONE));
                if("gestural".equals(mode))assertEquals("gesture UI must remain edge-to-edge",Insets.NONE,area);
                float scale=web.getWidth()/Float.parseFloat(v[4]);int[] pos=new int[2];web.getLocationOnScreen(pos);
                assertTrue("whole button above reserved band",rect[3]*scale<=web.getHeight()+1);
                assertTrue("whole button inside horizontal safe area",rect[0]>=0&&rect[2]*scale<=web.getWidth()+1);
                hit[0]=pos[0]+(rect[0]+rect[2])*.5f*scale;hit[1]=pos[1]+(rect[1]+rect[3])*.5f*scale;
            });
            evidence("lyrics");
            long now=SystemClock.uptimeMillis();
            for(int action:new int[]{MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP}){
                MotionEvent event=MotionEvent.obtain(now,SystemClock.uptimeMillis(),action,hit[0],hit[1],0);
                event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
                InstrumentationRegistry.getInstrumentation().sendPointerSync(event);event.recycle();
            }
            waitFor(scenario,"document.getElementById('lp').classList.contains('on') && document.getElementById('lpbtn').getAttribute('aria-expanded')==='true'");
            evidence("picker");
        }
    }
}

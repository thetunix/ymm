package com.ymm.music;

import android.os.SystemClock;
import android.os.Handler;
import android.os.Looper;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.app.UiAutomation;
import android.net.Uri;
import android.util.Log;
import android.graphics.Bitmap;
import android.content.Context;
import android.view.*;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.MimeTypeMap;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.atomic.AtomicBoolean;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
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
    private static final String TAG="YMMNavQA";
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static void mark(String stage) { Log.i(TAG, stage); }

    // ActivityScenario/onActivity waits for global UI idleness. The app owns a
    // running WebView and player service, so wait only for the exact operation.
    // Log and bound both Android instrumentation and UI-thread work, including
    // launch, compositor screenshot, pointer injection and Activity cleanup.
    private static <T> T bounded(String stage,long millis,Callable<T> work)throws Exception {
        mark(stage+" begin");
        FutureTask<T> future=new FutureTask<>(work);
        Thread worker=new Thread(future,"YMMNavQA-"+stage);
        worker.setDaemon(true);worker.start();
        try { T result=future.get(millis,TimeUnit.MILLISECONDS);mark(stage+" ok");return result; }
        catch(TimeoutException e){future.cancel(true);mark(stage+" timeout");throw new AssertionError(stage+" timed out",e);}
        catch(ExecutionException e){throw failure(e);}
    }
    private static Exception failure(ExecutionException e) {
        Throwable cause=e.getCause();
        if(cause instanceof Error)throw (Error)cause;
        return cause instanceof Exception?(Exception)cause:new Exception(cause);
    }
    private static <T> T onMain(String stage,Callable<T> work)throws Exception {
        FutureTask<T> task=new FutureTask<>(work);
        assertTrue("main handler accepted "+stage, MAIN.post(task));
        try{return task.get(8,TimeUnit.SECONDS);}
        catch(TimeoutException e){task.cancel(false);mark(stage+" timeout");throw new AssertionError(stage+" main-thread timeout",e);}
        catch(ExecutionException e){throw failure(e);}
    }
    private static MainActivity launch()throws Exception {
        return bounded("launch",30000,()->{
            Context c=InstrumentationRegistry.getInstrumentation().getTargetContext();
            Intent intent=new Intent(c,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TASK);
            return (MainActivity)InstrumentationRegistry.getInstrumentation().startActivitySync(intent);
        });
    }
    private static boolean oriented(MainActivity a,boolean landscape,long wait)throws Exception {
        long deadline=SystemClock.elapsedRealtime()+wait;
        do {
            if(onMain("rotation dimensions",()->{
                View frame=(View)a.web.getParent();
                return landscape?frame.getWidth()>frame.getHeight():frame.getHeight()>frame.getWidth();
            }))return true;
            Thread.sleep(100);
        }while(SystemClock.elapsedRealtime()<deadline);
        return false;
    }
    private static void requestOrientation(MainActivity a,String orientation, AtomicBoolean restoreDisplay)throws Exception {
        if(orientation.isEmpty())return;
        assertTrue("known orientation",orientation.equals("portrait")||orientation.equals("landscape"));
        boolean landscape="landscape".equals(orientation);
        // user_rotation alone can remain portrait when the Activity launches.
        // Request the actual Activity configuration, allow the layout to settle,
        // and only if needed freeze the emulator's real display rotation.
        onMain("request "+orientation,()->{
            a.setRequestedOrientation(landscape?ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE:ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
            return null;
        });
        if(!oriented(a,landscape,5000)){
            restoreDisplay.set(true);
            boolean rotated=bounded("emulator rotation",5000,()->InstrumentationRegistry.getInstrumentation().getUiAutomation()
                    .setRotation(landscape?UiAutomation.ROTATION_FREEZE_90:UiAutomation.ROTATION_FREEZE_0));
            mark("emulator rotation requested="+rotated);
        }
        assertTrue("native activity reached "+orientation,oriented(a,landscape,12000));
    }
    private static WebResourceResponse error(int code,String reason) {
        return new WebResourceResponse("text/plain","UTF-8",code,reason,Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    private static final String FIXTURE="/__navqa.html";
    // Serve the genuine packaged styles and assets piecemeal. Embedding the
    // entire stylesheet bundle in loadDataWithBaseURL sends one huge page
    // through the Java/WebView bridge and can block the instrumentation.
    // All non-local requests fail; no player/account/external media is loaded.
    private static WebViewClient fixtureClient(String html) {
        Context c=InstrumentationRegistry.getInstrumentation().getTargetContext();
        byte[] body=html.getBytes(StandardCharsets.UTF_8);
        return new WebViewClient(){
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest request){
                Uri uri=request.getUrl();String path=uri.getPath();
                if(!"https".equals(uri.getScheme())||!"appassets.androidplatform.net".equals(uri.getHost())
                        ||uri.getPort()!=-1||path==null||path.contains("..")||path.contains("\\"))
                    return error(403,"Forbidden");
                if(FIXTURE.equals(path))return new WebResourceResponse("text/html","UTF-8",new ByteArrayInputStream(body));
                // No application JavaScript executes except the two packaged
                // lyric handlers extracted into the synthetic fixture below.
                if(path.startsWith("/js/")||!path.matches("^/(?:css|fonts|img)/[A-Za-z0-9_./-]+$"))return error(403,"Forbidden");
                try{
                    String ext=path.substring(path.lastIndexOf('.')+1);
                    String contentType=MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                    if(contentType==null)contentType="css".equals(ext)?"text/css":"application/octet-stream";
                    return new WebResourceResponse(contentType,"UTF-8",c.getAssets().open("www"+path));
                }catch(IOException e){return error(404,"Not Found");}
            }
        };
    }
    private static String js(MainActivity a,String code)throws Exception{
        CountDownLatch done=new CountDownLatch(1);
        AtomicReference<String> result=new AtomicReference<>();
        onMain("evaluateJS",()->{a.web.evaluateJavascript(code,v->{result.set(v);done.countDown();});return null;});
        assertTrue("JS callback",done.await(5,TimeUnit.SECONDS));return result.get();
    }
    private static void waitFor(MainActivity a,String expression)throws Exception{
        long deadline=SystemClock.elapsedRealtime()+20000;
        while(SystemClock.elapsedRealtime()<deadline){
            if("true".equals(js(a,expression)))return;
            Thread.sleep(100);
        }
        fail("No match: "+expression);
    }

    private static void evidence(String name)throws Exception {
        Context c=InstrumentationRegistry.getInstrumentation().getTargetContext();
        File dir=new File(c.getExternalFilesDir(null),"nav-qa");
        assertTrue(dir.isDirectory()||dir.mkdirs());
        String mode=InstrumentationRegistry.getArguments().getString("navMode","default");
        Bitmap bitmap=bounded("screenshot-"+name,10000,()->InstrumentationRegistry.getInstrumentation().getUiAutomation().takeScreenshot());
        assertNotNull(bitmap);
        try(FileOutputStream file=new FileOutputStream(new File(dir,mode+"-"+InstrumentationRegistry.getArguments().getString("orientation","default")+"-"+name+".png"))){
            assertTrue(bitmap.compress(Bitmap.CompressFormat.PNG,100,file));
        }finally{bitmap.recycle();}
    }

    @Test(timeout=150000) public void nativeTapOpensPackagedLyricsSettings()throws Throwable{
        String raw=asset("app.html").replaceAll("(?is)<script\\b[^>]*>.*?</script>","")
                .replace("<body>","<body class=\"full-open\">").replace("id=\"full\"","id=\"full\" class=\"on lyon\"");
        String app=asset("js/app.js");
        Matcher handlers=Pattern.compile("(?m)^function setLpOpen[^\\n]*\\nfunction toggleLp[^\\n]*").matcher(app);
        assertTrue("packaged lyrics handlers",handlers.find());
        final String html=raw.replace("</body>","<script>const $=id=>document.getElementById(id);"+handlers.group()
                +";document.querySelector('#full').classList.add('on','lyon');"
                +"document.querySelector('#full').style.setProperty('--player-color','#546a83');"
                +"document.querySelector('#fullbg').style.background='linear-gradient(145deg,#8c7336,#3d5267)';"
                +"document.querySelector('#lyscroll').innerHTML='<div class=\"ly-line cur\">Тест навигации</div>';</script></body>");
        String orientation=InstrumentationRegistry.getArguments().getString("orientation","");
        MainActivity activity=launch();
        Throwable original=null;
        AtomicBoolean restoreDisplay=new AtomicBoolean();
        try{
            requestOrientation(activity,orientation,restoreDisplay);
            mark("fixture load begin");
            onMain("fixture load",()->{
                activity.web.stopLoading();
                activity.web.setWebViewClient(fixtureClient(html));
                activity.web.getSettings().setBlockNetworkLoads(false);
                activity.web.loadUrl(MainActivity.ORIGIN+FIXTURE);
                return null;
            });
            mark("wait for fixture");
            waitFor(activity,"typeof toggleLp==='function' && getComputedStyle(document.getElementById('full')).position==='fixed' && getComputedStyle(document.querySelector('#lpbtn')).display!=='none' && document.readyState==='complete'");
            // Convert actual DOM center to screen coordinates using the app viewport's pixel density.
            String values=js(activity,"(()=>{const r=document.getElementById('lpbtn').getBoundingClientRect();return [r.left,r.top,r.right,r.bottom,innerWidth].join(',')})()");
            String[] v=values.replace("\"","").split(",");
            float[] rect={Float.parseFloat(v[0]),Float.parseFloat(v[1]),Float.parseFloat(v[2]),Float.parseFloat(v[3])};
            float[] hit=new float[2];
            String mode=InstrumentationRegistry.getArguments().getString("navMode","");
            long focusDeadline=SystemClock.elapsedRealtime()+10000;
            while(!onMain("focus",()->activity.web.hasWindowFocus())&&SystemClock.elapsedRealtime()<focusDeadline)Thread.sleep(100);
            mark("geometry begin");
            onMain("geometry",()->{
                WebView web=activity.web;
                assertTrue("native WebView is focused",web.hasWindowFocus());
                ButtonNavigationFrame frame=(ButtonNavigationFrame)web.getParent();
                if("landscape".equals(orientation))assertTrue("test is actually landscape",frame.getWidth()>frame.getHeight());
                if("portrait".equals(orientation))assertTrue("test is actually portrait",frame.getWidth()<frame.getHeight());
                WindowInsetsCompat rootInsets=ViewCompat.getRootWindowInsets(frame);
                assertNotNull("real root window insets",rootInsets);
                Insets area=ButtonNavigationFrame.buttonArea(rootInsets);
                assertEquals(frame.getWidth()-area.left-area.right,web.getWidth());
                assertEquals(frame.getHeight()-area.bottom,web.getHeight());
                assertEquals(area.left,web.getLeft());assertEquals(0,web.getTop());
                if("threebutton".equals(mode))assertFalse("real system button area missing",area.equals(Insets.NONE));
                if("gestural".equals(mode))assertEquals("gesture UI must remain edge-to-edge",Insets.NONE,area);
                float scale=web.getWidth()/Float.parseFloat(v[4]);int[] pos=new int[2];web.getLocationOnScreen(pos);
                assertTrue("whole button above reserved band",rect[3]*scale<=web.getHeight()+1);
                assertTrue("whole button inside horizontal safe area",rect[0]>=0&&rect[2]*scale<=web.getWidth()+1);
                hit[0]=pos[0]+(rect[0]+rect[2])*.5f*scale;hit[1]=pos[1]+(rect[1]+rect[3])*.5f*scale;
                return null;
            });
            mark("native pre-tap screenshot");
            evidence("lyrics");
            long now=SystemClock.uptimeMillis();
            for(int action:new int[]{MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP}){
                bounded("native-pointer-"+action,10000,()->{
                    MotionEvent event=MotionEvent.obtain(now,SystemClock.uptimeMillis(),action,hit[0],hit[1],0);
                    event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
                    try{InstrumentationRegistry.getInstrumentation().sendPointerSync(event);}finally{event.recycle();}
                    return null;
                });
            }
            mark("wait for native tap result");
            waitFor(activity,"document.getElementById('lp').classList.contains('on') && document.getElementById('lpbtn').getAttribute('aria-expanded')==='true'");
            evidence("picker");mark("PASS native lyrics settings tap");
        }catch(Throwable failure){original=failure;throw failure;}
        finally{
            try{
                onMain("finish",()->{activity.finish();return null;});
                long finishDeadline=SystemClock.elapsedRealtime()+8000;
                while(!onMain("finished",activity::isDestroyed)&&SystemClock.elapsedRealtime()<finishDeadline)Thread.sleep(100);
                assertTrue("fixture activity destroyed",onMain("finished",activity::isDestroyed));
            }
            catch(Throwable close){if(original!=null)original.addSuppressed(close);else throw close;}
            finally{
                if(restoreDisplay.get())try{
                    bounded("restore display rotation",5000,()->{
                        InstrumentationRegistry.getInstrumentation().getUiAutomation().setRotation(UiAutomation.ROTATION_UNFREEZE);
                        return null;
                    });
                }catch(Throwable restore){if(original!=null)original.addSuppressed(restore);else throw restore;}
            }
        }
    }
}

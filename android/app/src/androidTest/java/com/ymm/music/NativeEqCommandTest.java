package com.ymm.music;
import org.junit.Test;
import static org.junit.Assert.*;
@org.junit.runner.RunWith(androidx.test.ext.junit.runners.AndroidJUnit4.class)
@androidx.media3.common.util.UnstableApi
public class NativeEqCommandTest {
 @org.junit.Rule public androidx.test.rule.GrantPermissionRule notifications=androidx.test.rule.GrantPermissionRule.grant(android.Manifest.permission.POST_NOTIFICATIONS);
 @Test public void actualNativeCommandPreservesVolumeAndSupportsBypass()throws Exception{
  // Exercise the same native command as the WebView, with no loaded source or playback.
  try(androidx.test.core.app.ActivityScenario<MainActivity> scenario=androidx.test.core.app.ActivityScenario.launch(MainActivity.class)){
   for(int i=0;i<40&&PlaybackService.instance==null;i++)Thread.sleep(100);
   assertNotNull(PlaybackService.instance);
   java.util.concurrent.atomic.AtomicReference<Throwable> failed=new java.util.concurrent.atomic.AtomicReference<>();
   androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().runOnMainSync(()->{
    try{
     PlaybackService service=PlaybackService.instance;
     service.command("volume",new org.json.JSONObject().put("volume",0.37));
     service.command("eq",new org.json.JSONObject("{\"enabled\":true,\"bands\":[0,0,0,0,0,0]}"));
     assertEquals("flat",service.equalizerStatus().getString("state"));
     assertTrue(service.equalizerStatus().getBoolean("limiter"));
     assertEquals(.37,service.player.getVolume(),.001);
     int items=service.player.getMediaItemCount();
     service.command("eq",new org.json.JSONObject("{\"enabled\":true,\"bands\":[4,2,0,-1,2,3]}"));
     String state=service.equalizerStatus().getString("state");
     // Vendor effect availability is device-specific.
     assertTrue(java.util.Arrays.asList("active","limited","flat","pending","unavailable").contains(state));
     assertEquals(.37,service.player.getVolume(),.001);
     service.command("eq",new org.json.JSONObject("{\"enabled\":true,\"bands\":[6,0,0,0,0,0],\"limiter\":false}"));
     assertFalse(service.equalizerStatus().getBoolean("limiter"));
     if(service.equalizerStatus().has("normalizedDb"))assertEquals(0,service.equalizerStatus().getDouble("normalizedDb"),0);
     assertEquals(.37,service.player.getVolume(),.001);
     service.command("eq",new org.json.JSONObject("{\"enabled\":false,\"bands\":[4,2,0,-1,2,3]}"));
     assertEquals("inactive",service.equalizerStatus().getString("state"));
     assertEquals(.37,service.player.getVolume(),.001);
     assertEquals(items,service.player.getMediaItemCount());
    }catch(Throwable error){failed.set(error);}
   });
   if(failed.get()!=null)throw new AssertionError(failed.get());
  }
 }
}

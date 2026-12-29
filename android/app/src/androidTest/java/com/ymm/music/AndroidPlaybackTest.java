package com.ymm.music;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.net.Uri;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.lifecycle.Lifecycle;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;
import java.io.*;
import java.nio.*;
import java.util.*;
import java.util.concurrent.atomic.*;
@RunWith(AndroidJUnit4.class)
@androidx.media3.common.util.UnstableApi
public class AndroidPlaybackTest {
 @org.junit.Rule public androidx.test.rule.GrantPermissionRule notifications=androidx.test.rule.GrantPermissionRule.grant(android.Manifest.permission.POST_NOTIFICATIONS);
 private static void main(Runnable r){InstrumentationRegistry.getInstrumentation().runOnMainSync(r);}
 private static File wave(Context c,String name,int seconds)throws Exception{
  int samples=24000*seconds;ByteBuffer b=ByteBuffer.allocate(44+samples*2).order(ByteOrder.LITTLE_ENDIAN);
  b.put("RIFF".getBytes()).putInt(36+samples*2).put("WAVEfmt ".getBytes()).putInt(16).putShort((short)1).putShort((short)1).putInt(24000).putInt(48000).putShort((short)2).putShort((short)16).put("data".getBytes()).putInt(samples*2);
  for(int i=0;i<samples;i++)b.putShort((short)(Math.sin(i*2*Math.PI*220/24000)*3000));File file=new File(c.getCacheDir(),name);try(FileOutputStream out=new FileOutputStream(file)){out.write(b.array());}return file;
 }
 @Test public void encryptedTokenRoundTrip()throws Exception{Context c=InstrumentationRegistry.getInstrumentation().getTargetContext();TokenStore t=new TokenStore(c);t.set("fixture-token");assertEquals("fixture-token",t.get());assertFalse(c.getSharedPreferences("auth",0).getString("token","").contains("fixture-token"));t.clear();assertEquals("",t.get());}
 @Test public void bundledLoginAndNativeBridgeStart()throws Exception{
  new TokenStore(InstrumentationRegistry.getInstrumentation().getTargetContext()).clear();
  try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
   AtomicReference<String> url=new AtomicReference<>("");for(int i=0;i<40;i++){scenario.onActivity(a->url.set(a.web.getUrl()));if(url.get()!=null&&url.get().contains("login"))break;Thread.sleep(250);}assertNotNull(url.get());assertTrue("Empty-token app should open bundled login, got "+url.get(),url.get().contains("login"));
  }
 }
 @Test public void repeatCommandPreservesPausedQueueAndPosition()throws Exception{
  Context c=InstrumentationRegistry.getInstrumentation().getTargetContext();
  File fixture=wave(c,"repeat-local.wav",3);
  try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
   for(int i=0;i<40&&PlaybackService.instance==null;i++)Thread.sleep(100);
   assertNotNull(PlaybackService.instance);
   main(()->{PlaybackService s=PlaybackService.instance;
    try{
     s.player.pause();
     s.player.setMediaItem(new MediaItem.Builder().setMediaId("repeat-fixture").setUri(Uri.fromFile(fixture)).build(),1200);
     int[] modes={androidx.media3.common.Player.REPEAT_MODE_ALL,androidx.media3.common.Player.REPEAT_MODE_ONE,androidx.media3.common.Player.REPEAT_MODE_OFF};
     for(int i=0;i<3;i++){
      s.command("repeat",new org.json.JSONObject().put("repeat",(i+1)%3));
      assertEquals(modes[i],s.player.getRepeatMode());
      assertFalse(s.player.getPlayWhenReady());
      assertEquals(1200,s.player.getCurrentPosition());
      assertEquals("repeat-fixture",s.player.getCurrentMediaItem().mediaId);
     }
    }catch(Exception e){throw new AssertionError(e);}
    finally{s.player.stop();s.player.clearMediaItems();}
   });
  }
 }
 @Test public void nextTrackPlaysWhileActivityIsBackgrounded()throws Exception{
  Context c=InstrumentationRegistry.getInstrumentation().getTargetContext();File first=wave(c,"first.wav",1),second=wave(c,"second.wav",8);
  try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
   for(int i=0;i<40&&PlaybackService.instance==null;i++)Thread.sleep(100);assertNotNull(PlaybackService.instance);
   main(()->{PlaybackService s=PlaybackService.instance;s.player.setMediaItems(Arrays.asList(new MediaItem.Builder().setMediaId("first").setUri(Uri.fromFile(first)).build(),new MediaItem.Builder().setMediaId("second").setUri(Uri.fromFile(second)).setMediaMetadata(new MediaMetadata.Builder().setTitle("Second track").build()).build()));s.player.prepare();s.player.play();});
   scenario.moveToState(Lifecycle.State.CREATED);
   AtomicBoolean advanced=new AtomicBoolean(false);for(int i=0;i<50;i++){Thread.sleep(100);main(()->{PlaybackService s=PlaybackService.instance;advanced.set(s!=null&&s.player.getCurrentMediaItemIndex()==1&&s.player.isPlaying()&&s.player.getCurrentPosition()>200);});if(advanced.get())break;}
   try {
    assertTrue("Native queue must advance without a foreground WebView",advanced.get());
    NotificationManager notifications=c.getSystemService(NotificationManager.class);
    boolean published=false;
    for(int i=0;i<30&&!published;i++){
     published=Arrays.stream(notifications.getActiveNotifications()).anyMatch(entry->{
      Notification notification=entry.getNotification();
      return notification.extras.containsKey(Notification.EXTRA_MEDIA_SESSION)
        && "Second track".contentEquals(notification.extras.getCharSequence(Notification.EXTRA_TITLE,""));
     });
     if(!published)Thread.sleep(100);
    }
    assertTrue("Current track and MediaSession must be published to Android",published);
   }finally{main(()->PlaybackService.instance.player.stop());}
  }
 }
}

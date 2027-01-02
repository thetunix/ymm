package com.ymm.music;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.ComponentName;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import java.util.concurrent.TimeUnit;
import org.json.*;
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
 @Test public void systemTransportPauseWinsOverDelayedQueueRebuild()throws Exception{
  Context c=InstrumentationRegistry.getInstrumentation().getTargetContext();
  File fixture=new File(c.getFilesDir(),"audio-watch-fixture.wav");
  // A silent, local WAV: no network or user media involved.
  int samples=24000*30;ByteBuffer b=ByteBuffer.allocate(44+samples*2).order(ByteOrder.LITTLE_ENDIAN);
  b.put("RIFF".getBytes()).putInt(36+samples*2).put("WAVEfmt ".getBytes()).putInt(16).putShort((short)1).putShort((short)1).putInt(24000).putInt(48000).putShort((short)2).putShort((short)16).put("data".getBytes()).putInt(samples*2);
  try(FileOutputStream out=new FileOutputStream(fixture)){out.write(b.array());}
  try(ActivityScenario<MainActivity> scenario=ActivityScenario.launch(MainActivity.class)){
   for(int i=0;i<40&&PlaybackService.instance==null;i++)Thread.sleep(100);
   assertNotNull(PlaybackService.instance);
   PlaybackService service=PlaybackService.instance;
   // Build on the controller's application looper, but wait off the main thread.
   AtomicReference<com.google.common.util.concurrent.ListenableFuture<MediaController>> future=new AtomicReference<>();
   main(()->future.set(new MediaController.Builder(c,new SessionToken(c,new ComponentName(c,PlaybackService.class))).buildAsync()));
   MediaController controller=future.get().get(15,TimeUnit.SECONDS);
   try {
    JSONObject request=new JSONObject().put("tracks",new JSONArray().put(new JSONObject().put("id","123").put("localUri",Uri.fromFile(fixture).toString()).put("title","Silent watch fixture")))
      .put("key","watch-original").put("index",0).put("generation",1).put("wanted",true);
    AtomicLong staleRevision=new AtomicLong();
    main(()->{try{
      staleRevision.set(service.transportRevision());
      request.put("transportRevision",staleRevision.get());
      service.command("play",request);
      assertTrue(service.player.getPlayWhenReady());
    }catch(Exception error){throw new AssertionError(error);}});
    scenario.moveToState(Lifecycle.State.CREATED);
    main(controller::pause);
    AtomicBoolean paused=new AtomicBoolean();
    for(int i=0;i<60&&!paused.get();i++){
      Thread.sleep(100);
      main(()->paused.set(!service.player.getPlayWhenReady()&&service.transportRevision()>staleRevision.get()));
    }
    assertTrue("A real MediaController pause reaches the native transport",paused.get());
    main(()->{try{
      request.put("generation",2).put("key","watch-delayed");
      service.command("play",request);
      assertFalse("Delayed WebView queue cannot resume after system pause",service.player.getPlayWhenReady());
      request.put("generation",3).put("transportRevision",service.transportRevision());
      service.command("play",request);
      assertTrue("A new explicit Play is still accepted",service.player.getPlayWhenReady());
    }catch(Exception error){throw new AssertionError(error);}});
    // A replacement change temporarily clears the native media items. Even
    // this idempotent system Pause must win over the already-planned rebuild.
    main(()->{try{
      staleRevision.set(service.transportRevision());
      service.command("invalidate",new JSONObject().put("generation",4));
      assertEquals(0,service.player.getMediaItemCount());
      assertFalse(service.player.getPlayWhenReady());
    }catch(Exception error){throw new AssertionError(error);}});
    paused.set(false);main(controller::pause);
    for(int i=0;i<60&&!paused.get();i++){
      Thread.sleep(100);
      main(()->paused.set(!service.player.getPlayWhenReady()&&service.transportRevision()>staleRevision.get()));
    }
    assertTrue("An idempotent controller pause on the empty queue advances transport revision",paused.get());
    main(()->{try{
      request.put("generation",5).put("key","watch-rebuilt").put("transportRevision",staleRevision.get()).put("repeat",2);
      service.command("play",request);
      assertFalse("Empty-queue pause must survive the stale queue rebuild",service.player.getPlayWhenReady());
      assertEquals(androidx.media3.common.Player.REPEAT_MODE_ONE,service.player.getRepeatMode());
      request.put("generation",6).put("transportRevision",service.transportRevision()).put("repeat",0);
      service.command("play",request);
      assertTrue("Fresh explicit Play after the rebuild remains accepted",service.player.getPlayWhenReady());
    }catch(Exception error){throw new AssertionError(error);}});
   }finally{main(()->{controller.release();service.player.stop();service.player.clearMediaItems();});}
  }finally{fixture.delete();}
 }

}

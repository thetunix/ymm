package com.ymm.music;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.*;
import android.media.audiofx.Equalizer;
import androidx.media3.common.*;
import androidx.media3.datasource.*;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.session.*;
import org.json.*;
import java.util.*;
@androidx.media3.common.util.UnstableApi
public final class PlaybackService extends MediaSessionService {
 static PlaybackService instance;
 ExoPlayer player;
 private MediaSession session;
 private YandexApi api;
 private ListeningHistory history;
 private Equalizer equalizer;
 private JSONObject eq=new JSONObject();
 private String fingerprint="";
 private long generation=0;
 private final Handler handler=new Handler(Looper.getMainLooper());
 private final Runnable ticker=new Runnable(){public void run(){history.sample(player);broadcast();handler.postDelayed(this,1000);}};
 private static android.net.Uri alternativeAudio(String value,String id){
  if(value==null||id==null||!id.matches("u?[0-9]{1,20}"))return null;
  String repo="(?:Hazzz895/FckCensorData|fcensor-data/FkCensorData_(?:0[1-9]|[1-9][0-9])|artikl95-source/FckCensorData|d1343243423234/FckCensorData|kotzillac/FckCensorData|S4YN3X/FkCensorData|seuyh/FckCensorDataAdditional|thetunix/FkCensorDataYMM)";
  // YMM gives inherited uploads a u-prefixed local identity; the shard
  // stores the same catalog ID without that prefix. No arbitrary URLs.
  boolean inherited=id.matches("u600000001[0-9]{6}")&&value.matches(
    "https://raw[.]githubusercontent[.]com/fcensor-data/FkCensorData_(?:0[1-9]|[1-9][0-9])/(?:refs/heads/)?main/tracks/"+id.substring(1));
  if(!inherited){
   if(!value.matches("https://raw[.]githubusercontent[.]com/"+repo+"/(?:refs/heads/)?main/tracks/"+id))return null;
   if(id.startsWith("u")&&!value.startsWith("https://raw.githubusercontent.com/thetunix/FkCensorDataYMM/"))return null;
  }
  java.net.HttpURLConnection connection=null;
  try{
   connection=(java.net.HttpURLConnection)new java.net.URL(value).openConnection();
   connection.setInstanceFollowRedirects(false);
   connection.setRequestMethod("HEAD");
   connection.setConnectTimeout(2500);connection.setReadTimeout(2500);
   if(connection.getResponseCode()==200)return android.net.Uri.parse(value);
  }catch(java.io.IOException ignored){}finally{if(connection!=null)connection.disconnect();}
  return null;
 }
 @Override public void onCreate(){super.onCreate();instance=this;api=new YandexApi(this);history=new ListeningHistory(this,api);
  ResolvingDataSource.Factory sources=new ResolvingDataSource.Factory(new DefaultDataSource.Factory(this,new DefaultHttpDataSource.Factory().setUserAgent("YMM/0.6.9").setAllowCrossProtocolRedirects(false)),spec->{if("ymm".equals(spec.uri.getScheme())){try{
   android.net.Uri alternative=alternativeAudio(spec.uri.getQueryParameter("alternative"),spec.uri.getLastPathSegment());
   if(alternative!=null)return spec.withUri(alternative);
   if(spec.uri.getLastPathSegment().startsWith("u"))throw new java.io.IOException("Общее аудио недоступно");
   return spec.withUri(android.net.Uri.parse(api.stream(spec.uri.getLastPathSegment()).getString("url")));}catch(Exception e){throw new java.io.IOException(e);}}return spec;});
  player=new ExoPlayer.Builder(this).setMediaSourceFactory(new DefaultMediaSourceFactory(sources)).build();player.setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(),true);player.setHandleAudioBecomingNoisy(true);player.setWakeMode(C.WAKE_MODE_NETWORK);
  Intent openApp = new Intent(this, MainActivity.class)
      .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
  PendingIntent sessionActivity = PendingIntent.getActivity(this, 0, openApp,
      PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  session=new MediaSession.Builder(this,player).setSessionActivity(sessionActivity).setCallback(new MediaSession.Callback(){
   @Override public MediaSession.ConnectionResult onConnect(MediaSession mediaSession,MediaSession.ControllerInfo info){
    if(!info.isTrusted()&&!getPackageName().equals(info.getPackageName()))return MediaSession.ConnectionResult.reject();
    return MediaSession.Callback.super.onConnect(mediaSession,info);
   }
  }).build();
  // Playback commands arrive directly from the WebView bridge, without a bound controller.
  // Register the session here so Media3 observes playback and promotes the service.
  addSession(session);
  player.addListener(new Player.Listener(){
   @Override public void onEvents(Player p,Player.Events events){history.sample(p);broadcast();}
   @Override public void onMediaItemTransition(MediaItem item,int reason){history.transition();}
   @Override public void onPositionDiscontinuity(Player.PositionInfo oldPosition,Player.PositionInfo newPosition,int reason){history.resetPosition();}
   @Override public void onAudioSessionIdChanged(int id){try{if(equalizer!=null)equalizer.release();equalizer=new Equalizer(0,id);applyEq();}catch(Exception ignored){equalizer=null;}}
   @Override public void onPlayerError(PlaybackException error){try{MainActivity.emit("player-error",new JSONObject().put("generation",generation).put("key",fingerprint),error.getMessage());}catch(JSONException ignored){}}
  });handler.post(ticker);
 }
 @Override public MediaSession onGetSession(MediaSession.ControllerInfo info){return session;}
 void command(String command,JSONObject data)throws Exception{
  switch(command){
   case "play":
    JSONArray tracks=data.getJSONArray("tracks");int index=Math.max(0,Math.min(tracks.length()-1,data.optInt("index")));String key=data.optString("key");generation=data.optLong("generation");
    if(!fingerprint.equals(key)||player.getMediaItemCount()!=tracks.length()){
     Bundle context=new Bundle();String playlistId=data.optString("playlistId");
     if(playlistId.matches("[0-9]{1,20}:[0-9]{1,20}"))context.putString("ymm.playlistId",playlistId);
     String historyGroup=data.optString("historyGroup");
     if(historyGroup.matches("[0-9]{17}-[0-9]{10}"))context.putString("ymm.historyGroup",historyGroup);
     List<MediaItem> items=new ArrayList<>();for(int i=0;i<tracks.length();i++){JSONObject t=tracks.getJSONObject(i);String id=t.getString("id"),uri=t.optString("localUri");if(!uri.isEmpty()){java.io.File own=new java.io.File(android.net.Uri.parse(uri).getPath()).getCanonicalFile();if(!"file".equals(android.net.Uri.parse(uri).getScheme())||!own.getPath().startsWith(getFilesDir().getCanonicalPath()+"/audio-"))throw new IllegalArgumentException("Недопустимый локальный файл");}
      if(uri.isEmpty()){if(!id.matches("u?[0-9]{1,20}"))throw new IllegalArgumentException("Локальный файл ещё не подготовлен");uri="ymm://track/"+id;String alternative=t.optString("alternative");
       if(!alternative.isEmpty())uri=android.net.Uri.parse(uri).buildUpon().appendQueryParameter("alternative",alternative).build().toString();}
      MediaMetadata.Builder metadata=new MediaMetadata.Builder().setExtras(context).setTitle(t.optString("title")).setArtist(t.optString("artist")).setAlbumTitle(t.optString("album"));String cover=t.optString("cover");if(cover.startsWith("https://"))metadata.setArtworkUri(android.net.Uri.parse(cover));
      items.add(new MediaItem.Builder().setMediaId(id).setUri(uri).setMediaMetadata(metadata.build()).build());}
     player.setMediaItems(items,index,Math.max(0,data.optLong("position")));fingerprint=key;player.prepare();
    }else if(player.getCurrentMediaItemIndex()!=index)player.seekTo(index,0);
    else if(player.getPlaybackState()==Player.STATE_ENDED)player.seekTo(index,0);
    if(player.getPlaybackState()==Player.STATE_IDLE)player.prepare();
    player.setRepeatMode(data.optInt("repeat")==2?Player.REPEAT_MODE_ONE:data.optInt("repeat")==1?Player.REPEAT_MODE_ALL:Player.REPEAT_MODE_OFF);player.setPlayWhenReady(data.optBoolean("wanted",true));break;
   case "invalidate":
    generation=data.optLong("generation");fingerprint="";player.pause();player.stop();player.clearMediaItems();break;
   case "pause":player.pause();break;
   case "seek":player.seekTo(Math.max(0,data.optLong("position")));break;
   case "volume":player.setVolume((float)data.optDouble("volume",1));break;
   case "rate":player.setPlaybackSpeed((float)data.optDouble("rate",1));break;
   case "eq":eq=data;applyEq();break;
  }broadcast();
 }
 private void applyEq(){if(equalizer==null)return;try{boolean enabled=eq.optBoolean("enabled");equalizer.setEnabled(enabled);JSONArray bands=eq.optJSONArray("bands");double[] hz={60,170,350,1000,3500,10000};short[] range=equalizer.getBandLevelRange();for(short b=0;b<equalizer.getNumberOfBands();b++){double freq=equalizer.getCenterFreq(b)/1000.0;int best=0;for(int i=1;i<hz.length;i++)if(Math.abs(Math.log(freq/hz[i]))<Math.abs(Math.log(freq/hz[best])))best=i;int gain=(int)((bands==null?0:bands.optDouble(best))*100);equalizer.setBandLevel(b,(short)Math.max(range[0],Math.min(range[1],gain)));}}catch(Exception ignored){}}
 void broadcast(){if(player==null)return;try{long duration=player.getDuration();JSONObject state=new JSONObject().put("generation",generation).put("key",fingerprint).put("index",player.getCurrentMediaItemIndex()).put("id",player.getCurrentMediaItem()==null?"":player.getCurrentMediaItem().mediaId).put("position",player.getCurrentPosition()/1000.0).put("duration",duration>0?duration/1000.0:0).put("playing",player.isPlaying()).put("wanted",player.getPlayWhenReady()).put("ready",player.getPlaybackState()==Player.STATE_READY).put("ended",player.getPlaybackState()==Player.STATE_ENDED);MainActivity.emit("player-state",state,"");}catch(Exception ignored){}}
 @Override public void onDestroy(){handler.removeCallbacksAndMessages(null);if(equalizer!=null)equalizer.release();history.sample(player);history.close();removeSession(session);session.release();player.release();instance=null;super.onDestroy();}
}

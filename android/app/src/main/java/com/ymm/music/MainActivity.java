package com.ymm.music;
import android.Manifest;
import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.webkit.*;
import android.media.*;
import android.graphics.Color;
import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.webkit.*;
import org.json.*;
import java.io.*;
import java.lang.ref.WeakReference;
import java.util.*;
import java.util.concurrent.*;
@androidx.media3.common.util.UnstableApi
public final class MainActivity extends ComponentActivity {
 static final String ORIGIN="https://appassets.androidplatform.net";
 private static WeakReference<MainActivity> current=new WeakReference<>(null);
 WebView web;
 private final ExecutorService workers=Executors.newFixedThreadPool(4);
 private TokenStore tokens;
 private YandexApi api;
 private ValueCallback<Uri[]> fileCallback;
 private MusicDeepLink pendingDeepLink;
 private boolean deepLinkReady=false;
 private void acceptDeepLink(Intent intent){
  if(intent==null||!Intent.ACTION_VIEW.equals(intent.getAction()))return;
  MusicDeepLink link=MusicDeepLink.parse(intent.getDataString());
  if(link!=null){pendingDeepLink=link;deliverDeepLink();}
 }
 private void deliverDeepLink(){
  if(!deepLinkReady||pendingDeepLink==null||web==null)return;
  Uri url=Uri.parse(web.getUrl()==null?"":web.getUrl());
  if(!own(url)||url.getPort()!=-1||url.getUserInfo()!=null||!Arrays.asList("/app.html","/index.html","/").contains(url.getPath()))return;
  try{
   JSONObject payload=new JSONObject().put("trackId",pendingDeepLink.trackId).put("albumId",pendingDeepLink.albumId);
   web.evaluateJavascript("window.dispatchEvent(new CustomEvent('ymm-deep-link',{detail:"+payload+"}))",null);
  }catch(JSONException ignored){}
 }
 @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);acceptDeepLink(intent);}
 @Override protected void onSaveInstanceState(Bundle state){
  super.onSaveInstanceState(state);
  if(pendingDeepLink!=null)state.putString("ymmPendingDeepLink","ymm://track/"+pendingDeepLink.trackId+(pendingDeepLink.albumId.isEmpty()?"":"?album="+pendingDeepLink.albumId));
 }
 @Override public void onCreate(Bundle state){super.onCreate(state);current=new WeakReference<>(this);tokens=new TokenStore(this);api=new YandexApi(this);
  if(state==null)acceptDeepLink(getIntent());else pendingDeepLink=MusicDeepLink.parse(state.getString("ymmPendingDeepLink"));
  web=new WebView(this);web.setBackgroundColor(Color.rgb(17,17,23));ButtonNavigationFrame frame=new ButtonNavigationFrame(this, web);setContentView(frame);
  ((YmmApplication)getApplication()).configure(this,web,frame);
  WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);settings.setMediaPlaybackRequiresUserGesture(false);settings.setAllowFileAccess(false);settings.setAllowContentAccess(true);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setSupportMultipleWindows(false);
  WebViewAssetLoader loader=new WebViewAssetLoader.Builder().addPathHandler("/",path->{
   try{if(path.contains("..")||path.contains("\\"))return null;String name=path.isEmpty()?"app.html":path.equals("login")?"login.html":path;String ext=name.substring(name.lastIndexOf('.')+1);String mime=android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);if(mime==null)mime=ext.equals("js")?"application/javascript":ext.equals("json")?"application/json":"application/octet-stream";
    WebResourceResponse response=new WebResourceResponse(mime,"UTF-8",getAssets().open("www/"+name));response.setResponseHeaders(Collections.singletonMap("Content-Security-Policy","frame-src 'none'; object-src 'none'; base-uri 'self'"));return response;
   }catch(Exception e){return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));}
  }).build();
  web.setWebViewClient(new WebViewClient(){
   @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest request){return loader.shouldInterceptRequest(request.getUrl());}
   @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){Uri u=request.getUrl();if(own(u))return false;if(request.hasGesture()&&("https".equals(u.getScheme())||"http".equals(u.getScheme())))try{startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(Exception ignored){}return true;}
   @Override public void onPageStarted(WebView v,String url,android.graphics.Bitmap icon){deepLinkReady=false;}
   @Override public void onPageFinished(WebView v,String url){if(own(Uri.parse(url))){routes();if(PlaybackService.instance!=null){PlaybackService.instance.broadcast();PlaybackService.instance.resendEqStatus();}}}
  });
  if(!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)){new AlertDialog.Builder(this).setMessage("Обновите Android System WebView через Google Play и откройте YMM снова.").setPositiveButton("Закрыть",(d,w)->finish()).show();return;}
  WebViewCompat.addWebMessageListener(web,"ymmNativeAndroid",Collections.singleton(ORIGIN),(view,message,source,isMain,replyProxy)->{if(!isMain||!ORIGIN.equals(source.toString().replaceAll("/$","")))return;try{JSONObject payload=new JSONObject(message.getData());handle(payload);}catch(Exception ignored){}});
  web.setWebChromeClient(new WebChromeClient(){@Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> callback,FileChooserParams params){if(fileCallback!=null)fileCallback.onReceiveValue(null);fileCallback=callback;try{startActivityForResult(params.createIntent(),7);}catch(Exception e){fileCallback=null;callback.onReceiveValue(null);}return true;}});
  web.setDownloadListener((url,ua,disposition,mime,length)->{if(YandexApi.media(url)){try{DownloadManager.Request request=new DownloadManager.Request(Uri.parse(url));request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS,URLUtil.guessFileName(url,disposition,mime));((DownloadManager)getSystemService(DOWNLOAD_SERVICE)).enqueue(request);}catch(Exception e){android.widget.Toast.makeText(this,e.getMessage(),android.widget.Toast.LENGTH_SHORT).show();}}else if(url.startsWith("blob:")){web.evaluateJavascript("window.ymmAndroid.exportBlob("+JSONObject.quote(url)+")",null);}});
  startService(new Intent(this,PlaybackService.class));
  if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED)requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},1);
  getOnBackPressedDispatcher().addCallback(this,new OnBackPressedCallback(true){public void handleOnBackPressed(){WebView active=web;
   if(active==null)return;
   active.evaluateJavascript("!!(window.ymmAndroid && window.ymmAndroid.handleBack())",value->{
    if(web==active&&!isFinishing()&&!isDestroyed()&&!"true".equals(value)){if(active.canGoBack())active.goBack();else moveTaskToBack(true);}
   });}});
  web.loadUrl(ORIGIN+"/app.html");
 }
 private static boolean own(Uri u){return "https".equals(u.getScheme())&&"appassets.androidplatform.net".equals(u.getHost());}
 private static boolean validShareClipboardUrl(String text){
  return text.length()<=256&&text.matches("https://(?:ymm-share\\.vercel\\.app/t/u?[1-9][0-9]{0,19}(?:/[A-Za-z0-9_-]{12})?|thetunix\\.github\\.io/ymm/t/(?:u?[1-9][0-9]{0,19}/|\\?id=u?[1-9][0-9]{0,19})|music\\.yandex\\.ru/(?:album/[1-9][0-9]{0,19}/)?track/[1-9][0-9]{0,19})");
 }
 private void handle(JSONObject p)throws JSONException{String id=p.getString("id"),command=p.getString("command");JSONObject data=p.optJSONObject("data");if(data==null)data=new JSONObject();final JSONObject value=data;
  if(command.startsWith("player:")){runOnUiThread(()->{try{if(PlaybackService.instance==null)throw new IOException("Плеер ещё запускается");PlaybackService.instance.command(command.substring(7),value);resolve(id,new JSONObject().put("ok",true));}catch(Exception e){reject(id,e);}});return;}
  if(command.equals("copyShareLink")){runOnUiThread(()->{
   try{
    String text=value.getString("url");
    if(!validShareClipboardUrl(text)||web==null||!own(Uri.parse(web.getUrl()==null?"":web.getUrl())))throw new IOException("Некорректная ссылка");
    ClipboardManager clipboard=(ClipboardManager)getSystemService(Context.CLIPBOARD_SERVICE);
    if(clipboard==null)throw new IOException("Буфер обмена недоступен");
    clipboard.setPrimaryClip(ClipData.newPlainText("YMM Music",text));
    resolve(id,new JSONObject().put("ok",true));
   }catch(Exception e){reject(id,e);}
  });return;}
  if(command.equals("haptic")){runOnUiThread(()->{
   web.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK);
   resolve(id,new JSONObject());
  });return;}
  if(command.equals("deepLinkListen")){runOnUiThread(()->{deepLinkReady=true;deliverDeepLink();try{resolve(id,new JSONObject().put("ok",true));}catch(JSONException e){reject(id,e);}});return;}
  if(command.equals("deepLinkConsumed")){runOnUiThread(()->{if(pendingDeepLink!=null&&pendingDeepLink.trackId.equals(value.optString("trackId")))pendingDeepLink=null;try{resolve(id,new JSONObject().put("ok",true));}catch(JSONException e){reject(id,e);}});return;}
  if(command.equals("route")){runOnUiThread(()->{routes();resolve(id,new JSONObject());});return;}
  workers.execute(()->{try{JSONObject r=new JSONObject().put("ok",true);switch(command){
   case "getToken":r.put("token",tokens.get());break;
   case "setToken":tokens.set(value.getString("token"));break;
   case "clearToken":tokens.clear();runOnUiThread(()->{if(PlaybackService.instance!=null)PlaybackService.instance.player.stop();});break;
   case "request":r=api.request(value.getString("url"),value.optJSONObject("options")==null?new JSONObject():value.getJSONObject("options"));break;
   case "streamInfo":r=api.stream(value.getString("trackId"));break;
   case "lyricsSignature":String track=value.getString("trackId"),ts=""+System.currentTimeMillis()/1000;if(!track.matches("[0-9]+"))throw new IOException("Некорректный ID");r.put("timestamp",Long.parseLong(ts)).put("sign",YandexApi.hmac("p93jhgh689SBReK6ghtw62",track+ts)+"=");break;
   case "saveAudio":byte[] bytes=android.util.Base64.decode(value.getString("base64"),android.util.Base64.DEFAULT);if(bytes.length>100*1024*1024)throw new IOException("Файл слишком большой");String hash=hash(value.getString("trackId"));File file=new File(getFilesDir(),"audio-"+hash);try(FileOutputStream out=new FileOutputStream(file)){out.write(bytes);}r.put("uri",Uri.fromFile(file));break;
   case "saveExport":saveExport(value,r);break;
   default:throw new IOException("Неизвестная команда");
  }resolve(id,r);}catch(Exception e){reject(id,e);}});
 }
 private void saveExport(JSONObject value,JSONObject result)throws Exception{
  byte[] bytes=android.util.Base64.decode(value.getString("base64"),android.util.Base64.DEFAULT);
  ExportName format=ExportName.of(value.optString("name"),value.optString("mime"),System.currentTimeMillis());
  if(Build.VERSION.SDK_INT>=29){
   android.content.ContentValues meta=new android.content.ContentValues();
   meta.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME,format.stem+format.extension);
   meta.put(android.provider.MediaStore.MediaColumns.MIME_TYPE,format.mime);
   meta.put(android.provider.MediaStore.MediaColumns.IS_PENDING,1);
   ContentResolver resolver=getContentResolver();
   Uri uri=resolver.insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI,meta);
   if(uri==null)throw new IOException("Не удалось сохранить экспорт");
   try{
    try(OutputStream out=resolver.openOutputStream(uri)){if(out==null)throw new IOException("Не удалось открыть файл экспорта");out.write(bytes);}
    meta.clear();meta.put(android.provider.MediaStore.MediaColumns.IS_PENDING,0);
    if(resolver.update(uri,meta,null,null)!=1)throw new IOException("Не удалось завершить экспорт");
   }catch(Exception e){resolver.delete(uri,null,null);throw e;}
  }else{
   File dir=getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
   if(dir==null)throw new IOException("Папка загрузок недоступна");
   // Without shared-storage permission these releases use app-specific Downloads.
   // Always create a new file, rather than overwriting the previous backup.
   File file=File.createTempFile("YMM-"+format.stem+"-",format.extension,dir);
   try(FileOutputStream out=new FileOutputStream(file)){out.write(bytes);}catch(IOException e){file.delete();throw e;}
   result.put("destination",file.getAbsolutePath());
  }
 }
 private static String hash(String text)throws Exception{StringBuilder out=new StringBuilder();for(byte b:java.security.MessageDigest.getInstance("SHA-256").digest(text.getBytes(java.nio.charset.StandardCharsets.UTF_8)))out.append(String.format(Locale.ROOT,"%02x",b&255));return out.toString();}
 private void resolve(String id,JSONObject value){runOnUiThread(()->{if(web!=null&&own(Uri.parse(web.getUrl()==null?"":web.getUrl())))web.evaluateJavascript("window.ymmAndroid&&window.ymmAndroid.resolve("+JSONObject.quote(id)+","+value+")",null);});}
 private void reject(String id,Exception e){try{resolve(id,new JSONObject().put("ok",false).put("error",e.getMessage()==null?"Ошибка устройства":e.getMessage()));}catch(Exception ignored){}}
 static void emit(String type,JSONObject data,String error){MainActivity a=current.get();if(a==null||a.web==null)return;a.runOnUiThread(()->{if(own(Uri.parse(a.web.getUrl()==null?"":a.web.getUrl())))a.web.evaluateJavascript("window.ymmAndroid&&window.ymmAndroid.event("+JSONObject.quote(type)+","+data+","+JSONObject.quote(error)+")",null);});}
 private void routes(){try{AudioManager m=(AudioManager)getSystemService(AUDIO_SERVICE);String name="телефон",kind="androidSpeaker",id="speaker";for(AudioDeviceInfo d:m.getDevices(AudioManager.GET_DEVICES_OUTPUTS)){if(d.getType()==AudioDeviceInfo.TYPE_BLUETOOTH_A2DP||d.getType()==AudioDeviceInfo.TYPE_WIRED_HEADPHONES||d.getType()==AudioDeviceInfo.TYPE_USB_HEADSET){name=d.getProductName().toString();kind=d.getType()==AudioDeviceInfo.TYPE_BLUETOOTH_A2DP?"BluetoothA2DPOutput":"Headphones";id=""+d.getId();break;}}JSONObject r=new JSONObject().put("type","route").put("id",id).put("name",name).put("kind",kind);web.evaluateJavascript("window.dispatchEvent(new CustomEvent('ymm-audio-session',{detail:"+r+"}))",null);}catch(Exception ignored){}}
 @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==7&&fileCallback!=null){fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));fileCallback=null;}}
 @Override protected void onResume(){super.onResume();if(PlaybackService.instance!=null)PlaybackService.instance.broadcast();if(web!=null)routes();}
 @Override protected void onDestroy(){if(current.get()==this)current.clear();if(fileCallback!=null)fileCallback.onReceiveValue(null);if(web!=null){web.destroy();web=null;}workers.shutdown();super.onDestroy();}
}

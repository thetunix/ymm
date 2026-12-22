package com.ymm.music;
import android.content.Context;
import android.net.Uri;
import android.util.Base64;
import android.util.Xml;
import org.json.*;
import org.xmlpull.v1.XmlPullParser;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
final class YandexApi {
 private final TokenStore tokens;
 private final Map<String,JSONObject> cache=new LinkedHashMap<>();
 YandexApi(Context c){tokens=new TokenStore(c);}
 static boolean allowed(String host){return host!=null&&(host.equals("api.music.yandex.net")||host.equals("login.yandex.ru")||host.equals("storage.yandex.net")||host.endsWith(".storage.yandex.net")||host.equals("storage.mds.yandex.net"));}
 static boolean media(String raw){try{Uri u=Uri.parse(raw);String h=u.getHost();return "https".equals(u.getScheme())&&u.getUserInfo()==null&&h!=null&&(h.endsWith(".yandex.net")||h.endsWith(".yandex.ru"));}catch(Exception e){return false;}}
 JSONObject request(String raw,JSONObject opts) throws Exception {
  URL url=new URL(raw);
  boolean yt="music.youtube.com".equals(url.getHost())&&url.getPort()==-1&&"POST".equals(opts.optString("method"))&&
    Arrays.asList("/youtubei/v1/search","/youtubei/v1/next","/youtubei/v1/browse").contains(url.getPath());
  if(!"https".equals(url.getProtocol())||(!yt&&!allowed(url.getHost()))||url.getUserInfo()!=null)throw new IOException("Недопустимый адрес API");
  HttpURLConnection c=(HttpURLConnection)url.openConnection();c.setInstanceFollowRedirects(false);c.setConnectTimeout(yt?4000:15000);c.setReadTimeout(yt?8000:30000);c.setRequestMethod(opts.optString("method","GET"));
  JSONObject headers=opts.optJSONObject("headers");if(headers!=null)for(Iterator<String> it=headers.keys();it.hasNext();){String k=it.next();c.setRequestProperty(k,headers.getString(k));}
  if(url.getHost().equals("api.music.yandex.net")&&c.getRequestProperty("Authorization")==null){String t=tokens.get();if(!t.isEmpty())c.setRequestProperty("Authorization","OAuth "+t);}
  String body=opts.optString("body","");if(!body.isEmpty()&&!opts.isNull("body")){c.setDoOutput(true);try(OutputStream out=c.getOutputStream()){out.write(body.getBytes(StandardCharsets.UTF_8));}}
  try{int status=c.getResponseCode();InputStream in=status<400?c.getInputStream():c.getErrorStream();String text=in==null?"":read(in,16*1024*1024);return new JSONObject().put("ok",status>=200&&status<300).put("status",status).put("body",text);}finally{c.disconnect();}
 }
 static String read(InputStream in,int max)throws IOException{try(InputStream stream=in;ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] b=new byte[8192];int n,total=0;while((n=stream.read(b))!=-1){total+=n;if(total>max)throw new IOException("Слишком большой ответ");out.write(b,0,n);}return out.toString("UTF-8");}}
 static String hmac(String key,String data)throws Exception{Mac m=Mac.getInstance("HmacSHA256");m.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8),"HmacSHA256"));return Base64.encodeToString(m.doFinal(data.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP|Base64.NO_PADDING);}
 private JSONObject get(String path)throws Exception{JSONObject r=request("https://api.music.yandex.net"+path,new JSONObject().put("headers",new JSONObject().put("X-Yandex-Music-Client","YandexMusicDesktopAppWindows/5.13.2")));if(!r.getBoolean("ok"))throw new IOException("Яндекс: HTTP "+r.getInt("status"));return new JSONObject(r.getString("body"));}
 synchronized JSONObject stream(String id)throws Exception{
  if(!id.matches("[0-9]+"))throw new IOException("Некорректный ID трека");
  String cacheKey=Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(tokens.get().getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP)+":"+id;
  JSONObject cached=cache.get(cacheKey);if(cached!=null&&System.currentTimeMillis()-cached.optLong("at")<60000)return cached;
  Exception last=null;
  try{JSONArray all=get("/tracks/"+id+"/download-info").optJSONArray("result");List<JSONObject> list=new ArrayList<>();if(all!=null)for(int i=0;i<all.length();i++){JSONObject x=all.getJSONObject(i);if("mp3".equals(x.optString("codec"))&&!x.optBoolean("preview"))list.add(x);}list.sort((a,b)->Integer.compare(b.optInt("bitrateInKbps"),a.optInt("bitrateInKbps")));
   for(int i=0;i<Math.min(2,list.size());i++)try{String raw=list.get(i).optString("downloadInfoUrl");if(!media(raw))continue;HttpURLConnection c=(HttpURLConnection)new URL(raw).openConnection();c.setConnectTimeout(10000);c.setReadTimeout(10000);Map<String,String> fields=new HashMap<>();try{XmlPullParser p=Xml.newPullParser();p.setInput(new StringReader(read(c.getInputStream(),1024*1024)));for(int event=p.getEventType();event!=XmlPullParser.END_DOCUMENT;event=p.next())if(event==XmlPullParser.START_TAG&&Arrays.asList("host","path","ts","s").contains(p.getName())){String name=p.getName();fields.put(name,p.nextText());}}finally{c.disconnect();}
    String host=fields.get("host"),path=fields.get("path"),ts=fields.get("ts"),salt=fields.get("s");if(path==null||!path.startsWith("/")||ts==null||!ts.matches("[0-9]+")||salt==null)continue;
    StringBuilder sign=new StringBuilder();for(byte b:MessageDigest.getInstance("MD5").digest(("XGRlBW9FXlekgbPrRHuSiA"+path.substring(1)+salt).getBytes(StandardCharsets.UTF_8)))sign.append(String.format(Locale.ROOT,"%02x",b&255));String url="https://"+host+"/get-mp3/"+sign+"/"+ts+path;if(media(url))return remember(cacheKey,url,"mp3");
   }catch(Exception e){last=e;}
  }catch(Exception e){last=e;}
  for(String[] format:new String[][]{{"lossless","mp3"},{"nq","mp3"},{"nq","aac-mp4,he-aac-mp4"}})try{String ts=""+System.currentTimeMillis()/1000,codecs=format[1],sign=hmac("kzqU4XhfCaY6B6JTHODeq5",ts+id+format[0]+codecs.replace(",","")+"raw");String path="/get-file-info?ts="+ts+"&trackId="+id+"&quality="+format[0]+"&codecs="+Uri.encode(codecs)+"&transports=raw&sign="+Uri.encode(sign);JSONObject info=get(path).getJSONObject("result").getJSONObject("downloadInfo");String url=info.optString("url");if(url.isEmpty()&&info.optJSONArray("urls")!=null)url=info.getJSONArray("urls").optString(0);String codec=info.optString("codec");if(media(url)&&Arrays.asList("mp3","aac-mp4","he-aac-mp4").contains(codec)&&info.optString("key").isEmpty())return remember(cacheKey,url,codec);}catch(Exception e){last=e;}
  throw new IOException(last==null?"Нет совместимой ссылки на трек":last.getMessage());
 }
 private JSONObject remember(String id,String url,String codec)throws JSONException{JSONObject r=new JSONObject().put("ok",true).put("url",url).put("codec",codec).put("at",System.currentTimeMillis());cache.put(id,r);while(cache.size()>64)cache.remove(cache.keySet().iterator().next());return r;}
}

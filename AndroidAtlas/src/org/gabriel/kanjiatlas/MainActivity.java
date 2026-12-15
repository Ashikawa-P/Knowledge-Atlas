package org.gabriel.kanjiatlas;

import android.app.*;
import android.content.*;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

/** A fully offline WebView frontend on a private HTTPS virtual origin.
 * No HTTP server, external network permission, or browser data storage is needed.
 */
public class MainActivity extends Activity {
    private static final String ORIGIN="https://appassets.androidplatform.net";
    private static final int PICK_FILE=11,SAVE_FILE=12,RESTORE_DB=13;
    private AtlasDb store;
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private final ExecutorService io=Executors.newSingleThreadExecutor();
    private File pendingFile; private boolean pendingDatabase;
    private FileOutputStream exportStream; private File exportFile; private String exportName,exportType;
    private volatile boolean documentBusy;
    private final Bridge bridge=new Bridge();
    @Override public void onCreate(Bundle state){
        super.onCreate(state);getWindow().setStatusBarColor(Color.rgb(17,19,27));getWindow().setNavigationBarColor(Color.rgb(17,19,27));
        try{store=new AtlasDb(this);}catch(Exception e){new AlertDialog.Builder(this).setTitle("Kanji Atlas").setMessage("Datenbank konnte nicht geöffnet werden. "+e.getMessage()).setPositiveButton("Schließen",(d,w)->finish()).show();return;}
        web=new WebView(this);web.setBackgroundColor(Color.rgb(17,19,27));setContentView(web);
        WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);settings.setAllowFileAccess(false);settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);settings.setAllowUniversalAccessFromFileURLs(false);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setJavaScriptCanOpenWindowsAutomatically(false);settings.setSupportMultipleWindows(false);
        settings.setTextZoom(100);settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        web.addJavascriptInterface(bridge,"AndroidAtlas");
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest req){
                Uri u=req.getUrl();if(allowed(u))return false;
                if(req.isForMainFrame()&&req.hasGesture()&&"https".equals(u.getScheme()))try{startActivity(new Intent(Intent.ACTION_VIEW,u));}catch(Exception ignored){}
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest req){
                Uri u=req.getUrl();
                if(!allowed(u)||!"GET".equals(req.getMethod()))return response("text/plain","UTF-8",403,"Forbidden",new ByteArrayInputStream(new byte[0]));
                String path=u.getPath();
                try{
                    if("/api/asset".equals(path)){AtlasDb.Asset a=store.getAsset(u.getQueryParameter("character"),u.getQueryParameter("name"));return response(a.mime,null,200,"OK",new ByteArrayInputStream(a.data));}
                    if(path==null||path.equals("/"))path="/index.html";
                    if(path.contains("..")||!path.matches("/[A-Za-z0-9._/-]+"))throw new FileNotFoundException();
                    String mime=mime(path);return response(mime,mime.startsWith("text/")||mime.equals("application/javascript")||mime.equals("application/json")?"UTF-8":null,200,"OK",getAssets().open(path.substring(1)));
                }catch(Exception e){return response("text/plain","UTF-8",404,"Not Found",new ByteArrayInputStream("Nicht gefunden".getBytes(StandardCharsets.UTF_8)));}
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> cb,FileChooserParams params){
                if(documentBusy){cb.onReceiveValue(null);return true;}
                if(chooser!=null)chooser.onReceiveValue(null);chooser=cb;
                try{
                    Intent picker=new Intent(Intent.ACTION_OPEN_DOCUMENT);picker.addCategory(Intent.CATEGORY_OPENABLE);
                    String[] types=params.getAcceptTypes();ArrayList<String> valid=new ArrayList<>();
                    for(String type:types)if(type!=null&&type.contains("/")&&!type.contains("*/*"))valid.add(type);
                    picker.setType(valid.size()==1?valid.get(0):"*/*");if(valid.size()>1)picker.putExtra(Intent.EXTRA_MIME_TYPES,valid.toArray(new String[0]));
                    picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
                    startActivityForResult(picker,PICK_FILE);
                }catch(Exception e){chooser.onReceiveValue(null);chooser=null;toast("Dateiauswahl nicht verfügbar.");}return true;
            }
        });
        web.loadUrl(ORIGIN+"/index.html");
    }
    static boolean allowed(Uri u){return "https".equals(u.getScheme())&&"appassets.androidplatform.net".equals(u.getHost())&&(u.getPort()==-1||u.getPort()==443);}
    static String mime(String p){if(p.endsWith(".html"))return "text/html";if(p.endsWith(".js"))return "application/javascript";if(p.endsWith(".css"))return "text/css";if(p.endsWith(".json"))return "application/json";if(p.endsWith(".woff"))return "font/woff";if(p.endsWith(".svg"))return "image/svg+xml";if(p.endsWith(".png"))return "image/png";return "text/plain";}
    static WebResourceResponse response(String mime,String encoding,int status,String reason,InputStream body){
        Map<String,String> headers=new HashMap<>();
        headers.put("Cache-Control","no-store");headers.put("X-Content-Type-Options","nosniff");
        headers.put("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'; frame-ancestors 'none'");
        return new WebResourceResponse(mime,encoding,status,reason,headers,body);
    }
    private void toast(String message){runOnUiThread(()->Toast.makeText(this,message,Toast.LENGTH_LONG).show());}
    private void savePicker(String name,String mime,File file,boolean database){
        if(documentBusy){if(file!=null)file.delete();toast("Ein Dateivorgang läuft bereits.");return;}
        documentBusy=true;pendingFile=file;pendingDatabase=database;
        try{Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.setType(mime);i.addCategory(Intent.CATEGORY_OPENABLE);i.putExtra(Intent.EXTRA_TITLE,name);startActivityForResult(i,SAVE_FILE);}
        catch(Exception e){documentBusy=false;if(file!=null)file.delete();pendingFile=null;toast("Speichern nicht möglich.");}
    }
    private void restorePicker(){
        if(documentBusy)return;
        new AlertDialog.Builder(this).setTitle("SQLite wiederherstellen").setMessage("Die bisherige Datenbank wird vollständig ersetzt. Vorherige Daten bleiben zusätzlich als lokale Sicherung erhalten. Bitte vorher Notizen speichern.").setNegativeButton("Abbrechen",null).setPositiveButton("Datei auswählen",(d,w)->{
            try{documentBusy=true;Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.setType("*/*");i.addCategory(Intent.CATEGORY_OPENABLE);startActivityForResult(i,RESTORE_DB);}
            catch(Exception e){documentBusy=false;toast("Dateiauswahl nicht möglich.");}
        }).show();
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==PICK_FILE){
            ValueCallback<Uri[]> cb=chooser;chooser=null;if(cb==null)return;
            if(result!=RESULT_OK||data==null){cb.onReceiveValue(null);return;}
            if(data.getClipData()!=null){android.content.ClipData clip=data.getClipData();Uri[] uris=new Uri[clip.getItemCount()];for(int i=0;i<uris.length;i++)uris[i]=clip.getItemAt(i).getUri();cb.onReceiveValue(uris);}
            else cb.onReceiveValue(data.getData()==null?null:new Uri[]{data.getData()});return;
        }
        if(request==SAVE_FILE){
            File f=pendingFile;boolean database=pendingDatabase;pendingFile=null;pendingDatabase=false;
            if(result!=RESULT_OK||data==null||data.getData()==null){documentBusy=false;if(f!=null)f.delete();toast("Speichern abgebrochen.");return;}
            final Uri dest=data.getData();
            io.execute(()->{try(OutputStream out=getContentResolver().openOutputStream(dest,"w")){
                if(out==null)throw new IOException("Datei nicht verfügbar.");
                if(database)store.backup(out);else try(InputStream in=new FileInputStream(f)){AtlasDb.copy(in,out,Long.MAX_VALUE);}
                toast("Datei gespeichert.");
            }catch(Exception e){toast("Speichern fehlgeschlagen: "+e.getMessage());}finally{if(f!=null)f.delete();documentBusy=false;}});return;
        }
        if(request==RESTORE_DB){
            if(result!=RESULT_OK||data==null||data.getData()==null){documentBusy=false;return;}
            Uri source=data.getData();io.execute(()->{try(InputStream in=getContentResolver().openInputStream(source)){
                if(in==null)throw new IOException("Datei nicht verfügbar.");store.restore(in);runOnUiThread(()->{if(web!=null)web.reload();});toast("Datenbank wiederhergestellt.");
            }catch(Exception e){toast("Import fehlgeschlagen: "+e.getMessage());}finally{documentBusy=false;}});
        }
    }
    final class Bridge {
        @JavascriptInterface public String request(String method,String path,String body){
            try{
                if(path==null||!path.startsWith("/api/")||body==null||body.length()>210*1024*1024)throw AtlasDb.invalid("Ungültige Anfrage.");
                if(documentBusy&&"POST".equals(method))throw AtlasDb.conflict("Dateivorgang läuft.");
                return AtlasDb.obj("status",200,"data",store.call(method,path,body)).toString();
            }catch(AtlasDb.Problem e){return error(e.status,e.getMessage());}
            catch(IllegalArgumentException|org.json.JSONException e){return error(400,"Ungültige Anfrage: "+e.getMessage());}
            catch(Exception e){android.util.Log.e("KanjiAtlas","Database operation failed",e);return error(500,"Speichern oder Laden fehlgeschlagen.");}
        }
        String error(int status,String message){try{return AtlasDb.obj("status",status,"data",AtlasDb.obj("error",message)).toString();}catch(Exception e){return "{\"status\":500,\"data\":{\"error\":\"Fehler\"}}";}}
        @JavascriptInterface public void backup(){runOnUiThread(()->savePicker("kanji_atlas.sqlite3","application/vnd.sqlite3",null,true));}
        @JavascriptInterface public void restore(){runOnUiThread(()->restorePicker());}
        @JavascriptInterface public synchronized String beginExport(String name,String type){
            try{if(documentBusy)throw new IOException("Dateivorgang läuft.");cancelExport();exportName=name.replaceAll("[/\\\\]","_");exportType=type;
                exportFile=File.createTempFile("atlas-export-",".tmp",getCacheDir());exportStream=new FileOutputStream(exportFile);return "";
            }catch(Exception e){return e.getMessage();}
        }
        @JavascriptInterface public synchronized String appendExport(String base64){
            try{if(exportStream==null)throw new IOException("Export nicht gestartet.");exportStream.write(android.util.Base64.decode(base64,android.util.Base64.DEFAULT));return "";}
            catch(Exception e){cancelExport();return e.getMessage();}
        }
        @JavascriptInterface public synchronized String finishExport(){
            try{if(exportStream==null)throw new IOException("Export nicht gestartet.");exportStream.close();exportStream=null;
                final File f=exportFile;final String name=exportName,type=exportType;exportFile=null;
                runOnUiThread(()->savePicker(name,type,f,false));return "";
            }catch(Exception e){cancelExport();return e.getMessage();}
        }
        @JavascriptInterface public synchronized void cancelExport(){try{if(exportStream!=null)exportStream.close();}catch(IOException ignored){}exportStream=null;if(exportFile!=null)exportFile.delete();exportFile=null;}
    }
    @Override public void onBackPressed(){
        if(web==null){super.onBackPressed();return;}
        web.evaluateJavascript("(function(){let dialogs=document.querySelectorAll('dialog[open]'),d=dialogs[dialogs.length-1];if(d){if(d.id==='reviewDialog'){document.getElementById('reviewClose').click()}else if(d.dispatchEvent(new Event('cancel',{cancelable:true})))d.close();return true;}let s=document.getElementById('settings');if(s&&!s.hidden){s.hidden=true;return true;}let r=document.getElementById('results');if(r&&!r.hidden){r.hidden=true;return true;}return window.AtlasScreens?.back()||false;})()",handled->{if(!"true".equals(handled))new AlertDialog.Builder(this).setTitle("Kanji Atlas").setMessage("App schließen?").setNegativeButton("Weiter lernen",null).setPositiveButton("Schließen",(d,w)->finish()).show();});
    }
    @Override protected void onDestroy(){
        if(chooser!=null){chooser.onReceiveValue(null);chooser=null;}bridge.cancelExport();
        if(web!=null){web.removeJavascriptInterface("AndroidAtlas");web.destroy();web=null;}
        if(store!=null)io.execute(()->store.close());io.shutdown();super.onDestroy();
    }
}

package org.gabriel.kanjiatlas;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.util.Base64;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;
import java.util.*;

/** SQLite schema and API are compatible with Kanji Atlas desktop v0.5.1. */
final class AtlasDb {
    static final int MAX_IMAGE=12*1024*1024, MAX_NOTE_ASSETS=100*1024*1024;
    static final String[] LEVELS={"unrated","failed","cued","effortful","recalled","reliable","durable"};
    static final DateTimeFormatter STAMP=new DateTimeFormatterBuilder().appendInstant(6).toFormatter();
    static final Object NIL=JSONObject.NULL;
    final Context context; final File file; final Set<String> chars=new HashSet<>(); final String schema,defaultScheduler;
    SQLiteDatabase db; final NetworkStore networks=new NetworkStore(this);
    static class Problem extends Exception { final int status; Problem(int status,String message){super(message);this.status=status;} }
    static Problem invalid(String s){return new Problem(400,s);}
    static Problem conflict(String s){return new Problem(409,s);}
    static JSONObject obj(Object... p)throws JSONException{JSONObject o=new JSONObject();for(int i=0;i<p.length;i+=2)o.put((String)p[i],p[i+1]==null?NIL:p[i+1]);return o;}
    static String stamp(Instant at){return STAMP.format(at);}
    static Instant now(){return Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS);}
    static Instant instant(String value){return Instant.parse(value);}
    static String norm(String value){return stamp(instant(value));}
    static String read(InputStream in)throws IOException{try(InputStream src=in;ByteArrayOutputStream out=new ByteArrayOutputStream()){copy(src,out,16L*1024*1024);return out.toString("UTF-8");}}
    static void copy(InputStream in,OutputStream out,long limit)throws IOException{byte[] buf=new byte[65536];int n;long size=0;while((n=in.read(buf))!=-1){size+=n;if(size>limit)throw new IOException("Datei zu groß.");out.write(buf,0,n);}}
    AtlasDb(Context context)throws Exception{
        this.context=context;File dir=new File(context.getFilesDir(),"data");if(!dir.exists()&&!dir.mkdirs())throw new IOException("Datenordner fehlt.");
        file=new File(dir,"kanji_atlas.sqlite3");schema=read(context.getAssets().open("schema.sql"));defaultScheduler=read(context.getAssets().open("scheduler.json"));
        JSONArray nodes=new JSONObject(read(context.getAssets().open("graph.json"))).getJSONArray("nodes");
        for(int i=0;i<nodes.length();i++)chars.add(nodes.getJSONObject(i).getString("c"));
        open();
    }
    void open()throws Exception{
        db=SQLiteDatabase.openOrCreateDatabase(file,null);
        db.disableWriteAheadLogging();db.setForeignKeyConstraintsEnabled(true);
        if(db.getVersion()!=0&&db.getVersion()!=1&&db.getVersion()!=2&&db.getVersion()!=3&&db.getVersion()!=4)throw invalid("Datenbankversion nicht kompatibel.");
        db.beginTransaction();try{
            for(String stmt:schema.split(";"))if(!stmt.trim().isEmpty())db.execSQL(stmt);
            boolean iconColumn=false;
            try(Cursor r=query("PRAGMA table_info(networks)")){while(r.moveToNext())if("icon".equals(r.getString(1)))iconColumn=true;}
            if(!iconColumn)db.execSQL("ALTER TABLE networks ADD COLUMN icon TEXT NOT NULL DEFAULT '◇'");
            if(!hasColumn("networks","network_key"))db.execSQL("ALTER TABLE networks ADD COLUMN network_key TEXT NOT NULL DEFAULT ''");
            if(!hasColumn("networks","suggestion_count"))db.execSQL("ALTER TABLE networks ADD COLUMN suggestion_count INTEGER NOT NULL DEFAULT 5");
            if(!hasColumn("network_nodes","note_key"))db.execSQL("ALTER TABLE network_nodes ADD COLUMN note_key TEXT NOT NULL DEFAULT ''");
            db.execSQL("UPDATE networks SET network_key=id WHERE network_key=''");
            db.execSQL("UPDATE network_nodes SET note_key=id WHERE note_key=''");
            db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS networks_portable_key ON networks(network_key)");
            db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS network_nodes_portable_key ON network_nodes(network_id,note_key)");
            sql("INSERT OR IGNORE INTO meta VALUES (?,?)","kanji_suggestion_count","5");
            sql("INSERT OR IGNORE INTO meta VALUES (?,?)","kanji_icon","字");
            sql("INSERT OR IGNORE INTO meta VALUES (?,?)","scheduler",defaultScheduler);
            sql("INSERT OR IGNORE INTO meta VALUES (?,?)","fsrs_version","6.3.0");
            if(!"6.3.0".equals(meta("fsrs_version")))throw invalid("FSRS-Version nicht kompatibel.");
            scheduler();db.setTransactionSuccessful();
        }finally{db.endTransaction();}
    }
    boolean hasColumn(String table,String column){try(Cursor r=query("PRAGMA table_info("+table+")")){while(r.moveToNext())if(column.equals(r.getString(1)))return true;return false;}}
    void sql(String s,Object... args){db.execSQL(s,args);}
    Cursor query(String s,String... args){return db.rawQuery(s,args);}
    String meta(String key)throws Exception{try(Cursor c=query("SELECT value FROM meta WHERE key=?",key)){if(!c.moveToFirst())throw invalid("Datenbank unvollständig.");return c.getString(0);}}
    String character(String c)throws Problem{if(!chars.contains(c)&&!networks.exists(c))throw invalid("Note nicht im Atlas.");return c;}
    static int[] ints(JSONArray arr)throws JSONException{int[] x=new int[arr.length()];for(int i=0;i<x.length;i++)x[i]=arr.getInt(i);return x;}
    static Fsrs scheduler(JSONObject cfg)throws Exception{
        if(cfg.getBoolean("enable_fuzzing"))throw invalid("Nur der deterministische Atlas-FSRS wird unterstützt.");
        JSONArray a=cfg.getJSONArray("parameters");double[] w=new double[a.length()];for(int i=0;i<a.length();i++)w[i]=a.getDouble(i);
        return new Fsrs(w,cfg.getDouble("desired_retention"),ints(cfg.getJSONArray("learning_steps")),ints(cfg.getJSONArray("relearning_steps")),cfg.getInt("maximum_interval"));
    }
    Fsrs scheduler()throws Exception{return scheduler(new JSONObject(meta("scheduler")));}
    static Fsrs.Card card(JSONObject j)throws Exception{
        Fsrs.Card c=new Fsrs.Card(j.getInt("card_id"),instant(j.getString("due")));
        c.state=j.getInt("state");c.step=j.isNull("step")?null:j.getInt("step");c.stability=j.isNull("stability")?null:j.getDouble("stability");c.difficulty=j.isNull("difficulty")?null:j.getDouble("difficulty");c.last=j.isNull("last_review")?null:instant(j.getString("last_review"));
        if(c.state<1||c.state>3||c.state!=2&&(c.step==null||c.step<0))throw invalid("Ungültige Karte.");
        return c;
    }
    static JSONObject cardJson(Fsrs.Card c)throws JSONException{return obj("card_id",c.id,"state",c.state,"step",c.step,"stability",c.stability,"difficulty",c.difficulty,"due",stamp(c.due).replace("Z","+00:00"),"last_review",c.last==null?null:stamp(c.last).replace("Z","+00:00"));}
    static String level(int reviews,int streak){return reviews==0?LEVELS[0]:streak==0?LEVELS[1]:LEVELS[Math.min(streak+1,6)];}
    JSONObject state(Instant at)throws Exception{
        JSONObject cards=new JSONObject(),legacy=new JSONObject(),known=new JSONObject();
        try(Cursor r=query("SELECT character,marked_at FROM known_notes")){while(r.moveToNext())known.put(r.getString(0),r.getString(1));}List<JSONObject> due=new ArrayList<>();
        try(Cursor r=query("SELECT character,fsrs,streak,reviews,revision,suspended,enrolled_at FROM cards")){
            while(r.moveToNext()){
                Fsrs.Card c=card(new JSONObject(r.getString(1)));String ch=r.getString(0);
                JSONObject a=obj("character",ch,"due",stamp(c.due),"lastReview",c.last==null?null:stamp(c.last),"stability",c.stability,"difficulty",c.difficulty,"state",c.state,"step",c.step,"streak",r.getInt(2),"reviews",r.getInt(3),"revision",r.getInt(4),"suspended",r.getInt(5)!=0,"level",level(r.getInt(3),r.getInt(2)),"enrolledAt",norm(r.getString(6)));
                cards.put(ch,a);if(r.getInt(5)==0&&!known.has(ch)&&!c.due.isAfter(at))due.add(a);
            }
        }
        try(Cursor r=query("SELECT character,level,updated_at FROM legacy_assessments")){while(r.moveToNext())legacy.put(r.getString(0),obj("level",r.getString(1),"updatedAt",r.getString(2)));}
        due.sort(Comparator.comparing((JSONObject a)->a.optString("due")).thenComparing(a->a.optString("enrolledAt")).thenComparing(a->a.optString("character")));
        JSONArray q=new JSONArray();for(JSONObject a:due)q.put(a.getString("character"));
        return obj("schema",1,"now",stamp(at),"cards",cards,"legacy",legacy,"known",known,"due",q,"desiredRetention",scheduler().retention,"fsrsVersion","6.3.0");
    }
    interface Op {JSONObject run()throws Exception;}
    JSONObject tx(Op op)throws Exception{db.beginTransaction();try{JSONObject r=op.run();db.setTransactionSuccessful();return r;}finally{db.endTransaction();}}
    boolean isKnown(String c){try(Cursor r=query("SELECT 1 FROM known_notes WHERE character=?",c)){return r.moveToFirst();}}
    JSONObject markKnown(JSONObject p)throws Exception{
        String c=character(p.getString("character"));boolean known=p.getBoolean("known");
        tx(()->{if(known)sql("INSERT OR IGNORE INTO known_notes VALUES (?,?)",c,stamp(now()));
            else sql("DELETE FROM known_notes WHERE character=?",c);
            return obj("ok",true);});return state(now());
    }
    JSONObject enroll(JSONObject p)throws Exception{
        String c=character(p.getString("character"));Instant at=now();
        if(isKnown(c))throw conflict("Note ist als beherrscht markiert.");
        tx(()->{try(Cursor r=query("SELECT suspended FROM cards WHERE character=?",c)){
            if(!r.moveToFirst())sql("INSERT INTO cards(character,fsrs,enrolled_at) VALUES (?,?,?)",c,cardJson(new Fsrs.Card(NetworkStore.nodeId(c)?(c.hashCode()&0x7fffffff):c.codePointAt(0),at)).toString(),stamp(at));
            else if(r.getInt(0)!=0)sql("UPDATE cards SET suspended=0,revision=revision+1 WHERE character=?",c);
        }return obj("ok",true);});return state(at);
    }
    JSONObject suspend(JSONObject p)throws Exception{
        String c=character(p.getString("character"));boolean v=p.getBoolean("suspended");
        tx(()->{try(Cursor r=query("SELECT suspended FROM cards WHERE character=?",c)){
            if(!r.moveToFirst())throw invalid("Zeichen wurde noch nicht aufgenommen.");
            if((r.getInt(0)!=0)!=v)sql("UPDATE cards SET suspended=?,revision=revision+1 WHERE character=?",v?1:0,c);
        }return obj("ok",true);});return state(now());
    }
    JSONObject review(JSONObject p)throws Exception{
        String c=character(p.getString("character")),id=UUID.fromString(p.getString("requestId")).toString();int rating=p.getInt("rating"),rev=p.getInt("revision");
        if(rating<1||rating>4||rev<0)throw invalid("Ungültige Bewertung.");Instant at=now();
        tx(()->{
            try(Cursor old=query("SELECT character,rating,revision FROM reviews WHERE id=?",id)){
                if(old.moveToFirst()){if(!c.equals(old.getString(0))||rating!=old.getInt(1)||rev!=old.getInt(2))throw conflict("Vorgangs-ID bereits verwendet.");return obj("ok",true);}
            }
            if(isKnown(c))throw conflict("Note ist als beherrscht markiert.");
            try(Cursor r=query("SELECT fsrs,streak,revision,suspended FROM cards WHERE character=?",c)){
                if(!r.moveToFirst()||r.getInt(3)!=0)throw conflict("Karte ist nicht aktiv.");
                if(r.getInt(2)!=rev)throw conflict("Karte wurde zwischenzeitlich geändert. Bitte neu laden.");
                String before=r.getString(0);Fsrs.Card card=card(new JSONObject(before));if(card.due.isAfter(at))throw conflict("Karte ist noch nicht fällig.");
                Fsrs.Card updated=scheduler().review(card,rating,at);String after=cardJson(updated).toString();
                sql("UPDATE cards SET fsrs=?,streak=?,reviews=reviews+1,revision=revision+1 WHERE character=?",after,rating==1?0:r.getInt(1)+1,c);
                sql("INSERT INTO reviews VALUES (?,?,?,?,?,?,?,?)",id,c,rev,rating,stamp(at),before,after,obj("card_id",card.id,"rating",rating,"review_datetime",stamp(at).replace("Z","+00:00"),"review_duration",null).toString());
            }return obj("ok",true);
        });return state(at);
    }
    JSONObject legacy(JSONObject p)throws Exception{
        if(p.getInt("schema")!=1)throw invalid("Ungültiges Lernstandsbackup.");
        JSONObject as=p.getJSONObject("assessments");JSONArray events=p.getJSONArray("events");
        tx(()->{
            Iterator<String> keys=as.keys();while(keys.hasNext()){
                String c=character(keys.next());JSONObject a=as.getJSONObject(c);String l=a.getString("level"),time=norm(a.getString("updatedAt"));
                if(!Arrays.asList(LEVELS).contains(l))throw invalid("Ungültige alte Bewertung.");
                try(Cursor r=query("SELECT updated_at FROM legacy_assessments WHERE character=?",c)){
                    if(!r.moveToFirst()||r.getString(0).compareTo(time)<0)sql("INSERT OR REPLACE INTO legacy_assessments VALUES (?,?,?)",c,l,time);
                }
            }
            for(int i=0;i<events.length();i++){JSONObject e=events.getJSONObject(i);character(e.getString("character"));String id=e.getString("id");
                if(id.isEmpty()||id.length()>120||!Arrays.asList(LEVELS).contains(e.getString("level"))||!"manual-assessment".equals(e.getString("source")))throw invalid("Ungültiges altes Ereignis.");
                norm(e.getString("at"));sql("INSERT OR IGNORE INTO legacy_events VALUES (?,?)",id,e.toString());}
            JSONObject q=p.optJSONObject("studyQueue");if(q!=null){if(q.getInt("schema")!=1)throw invalid("Ungültige alte Liste.");JSONArray a=q.getJSONArray("items");for(int i=0;i<a.length();i++)sql("INSERT OR IGNORE INTO legacy_queue VALUES (?)",character(a.getString(i)));}
            return obj("ok",true);
        });return state(now());
    }
    JSONObject note(Cursor r)throws Exception{return obj("character",r.getString(0),"markdown",r.getString(1),"updatedAt",r.getString(2),"keyword",r.getString(3));}
    JSONArray assets(String c)throws Exception{
        JSONArray a=new JSONArray();try(Cursor r=c==null?query("SELECT character,name,mime,length(data) FROM assets ORDER BY character,name"):query("SELECT character,name,mime,length(data) FROM assets WHERE character=? ORDER BY name",c)){
            while(r.moveToNext())a.put(obj("character",r.getString(0),"name",r.getString(1),"type",r.getString(2),"size",r.getLong(3)));
        }return a;
    }
    JSONObject notebook(String c)throws Exception{
        if(c==null){JSONArray n=new JSONArray();try(Cursor r=query("SELECT character,markdown,updated_at,keyword FROM notes ORDER BY character")){while(r.moveToNext())n.put(note(r));}return obj("notes",n,"assets",assets(null));}
        character(c);try(Cursor r=query("SELECT character,markdown,updated_at,keyword FROM notes WHERE character=?",c)){return obj("note",r.moveToFirst()?note(r):null,"assets",assets(c));}
    }
    String[] validNote(JSONObject n)throws Exception{
        String c=character(n.getString("character")),md=n.getString("markdown"),kw=n.optString("keyword","");
        if(md.length()>200000||kw.length()>500)throw invalid("Notiz oder eigene Bedeutung zu lang.");
        return new String[]{c,md,norm(n.getString("updatedAt")),kw};
    }
    void writeNote(String[] n)throws Exception{sql("INSERT OR REPLACE INTO notes(character,markdown,updated_at,keyword) VALUES (?,?,?,?)",n[0],n[1],n[2],n[3]);}
    JSONObject putNote(JSONObject p)throws Exception{
        String[] n=validNote(p);
        return tx(()->{try(Cursor r=query("SELECT updated_at FROM notes WHERE character=?",n[0])){if(r.moveToFirst()&&n[2].compareTo(r.getString(0))<0)throw conflict("Neuere Notiz vorhanden.");}writeNote(n);return obj("ok",true);});
    }
    static boolean prefix(byte[] b,int at,byte... p){if(b.length<at+p.length)return false;for(int i=0;i<p.length;i++)if(b[at+i]!=p[i])return false;return true;}
    static boolean textAt(byte[] b,int at,String s){return prefix(b,at,s.getBytes(StandardCharsets.US_ASCII));}
    static boolean image(byte[] b,String m){
        switch(m){
            case "image/png":return prefix(b,0,(byte)137,(byte)80,(byte)78,(byte)71,(byte)13,(byte)10,(byte)26,(byte)10);
            case "image/jpeg":return prefix(b,0,(byte)255,(byte)216,(byte)255);
            case "image/gif":return textAt(b,0,"GIF87a")||textAt(b,0,"GIF89a");
            case "image/webp":return textAt(b,0,"RIFF")&&textAt(b,8,"WEBP");
            case "image/avif":return textAt(b,4,"ftyp")&&(new String(b,0,Math.min(b.length,64),StandardCharsets.US_ASCII).contains("avif")||new String(b,0,Math.min(b.length,64),StandardCharsets.US_ASCII).contains("avis"));
            case "image/bmp":return textAt(b,0,"BM");default:return false;
        }
    }
    static String extension(String m){switch(m){case "image/jpeg":return "jpg";case "image/png":return "png";case "image/webp":return "webp";case "image/gif":return "gif";case "image/avif":return "avif";case "image/bmp":return "bmp";default:return "";}}
    static final class Asset { final String mime;final byte[] data;Asset(String m,byte[] b){mime=m;data=b;} }
    // Read large BLOBs in chunks, not through a single Android CursorWindow.
    synchronized Asset getAsset(String c,String name)throws Exception{
        character(c);String mime;int size;try(Cursor r=query("SELECT mime,length(data) FROM assets WHERE character=? AND name=?",c,name)){
            if(!r.moveToFirst())throw invalid("Bild nicht gefunden.");mime=r.getString(0);size=r.getInt(1);}
        if(size<1||size>MAX_IMAGE)throw invalid("Ungültige Bildgröße.");
        ByteArrayOutputStream out=new ByteArrayOutputStream(size);
        for(int start=1;start<=size;start+=65536){try(Cursor r=query("SELECT substr(data,?,65536) FROM assets WHERE character=? AND name=?",String.valueOf(start),c,name)){if(!r.moveToFirst())throw invalid("Bild nicht gefunden.");byte[] b=r.getBlob(0);out.write(b);}}
        return new Asset(mime,out.toByteArray());
    }
    void insertAsset(String c,String name,String mime,byte[] b)throws Exception{
        character(c);if(!name.matches("[A-Za-z0-9][A-Za-z0-9._-]{0,159}")||name.contains("..")||extension(mime).isEmpty()||!name.endsWith("."+extension(mime))||b.length==0||b.length>MAX_IMAGE||!image(b,mime))throw invalid("Ungültiger Bildtyp oder Bildgröße.");
        try(Cursor r=query("SELECT mime FROM assets WHERE character=? AND name=?",c,name)){
            if(r.moveToFirst()){Asset a=getAsset(c,name);if(!a.mime.equals(mime)||!Arrays.equals(a.data,b))throw conflict("Ein anderer Bildanhang mit diesem Namen existiert.");return;}
        }
        try(Cursor r=query("SELECT count(*),coalesce(sum(length(data)),0) FROM assets WHERE character=?",c)){
            r.moveToFirst();if(r.getInt(0)>=120||r.getLong(1)+b.length>MAX_NOTE_ASSETS)throw invalid("Maximal 120 Bilder bzw. 100 MB pro Notiz.");}
        sql("INSERT INTO assets VALUES (?,?,?,?)",c,name,mime,b);
    }
    JSONObject merge(JSONObject p)throws Exception{
        JSONArray notes=p.getJSONArray("notes"),assets=p.getJSONArray("assets");
        return tx(()->{int changed=0,kept=0;for(int i=0;i<notes.length();i++){
            String[] n=validNote(notes.getJSONObject(i));
            try(Cursor r=query("SELECT updated_at,keyword FROM notes WHERE character=?",n[0])){
                if(r.moveToFirst()){if(r.getString(0).compareTo(n[2])>=0){kept++;continue;}if(n[3].isEmpty())n[3]=r.getString(1);}
            }writeNote(n);changed++;
        }
        for(int i=0;i<assets.length();i++){JSONObject a=assets.getJSONObject(i);insertAsset(a.getString("character"),a.getString("name"),a.getString("type"),Base64.decode(a.getString("base64"),Base64.DEFAULT));}
        return obj("changed",changed,"kept",kept);});
    }
    synchronized JSONObject call(String method,String path,String body)throws Exception{
        Uri u=Uri.parse(path);String route=u.getPath();if("GET".equals(method)){
            switch(route){case "/api/networks":return networks.list();case "/api/network":return networks.get(u.getQueryParameter("id"));case "/api/network/key":return networks.byKey(u.getQueryParameter("key"));case "/api/state":return state(now());case "/api/notebook":return notebook(u.getQueryParameter("character"));case "/api/notebook/all":return notebook(null);}
        }else if("POST".equals(method)){
            if("/api/asset".equals(route))return tx(()->{insertAsset(u.getQueryParameter("character"),u.getQueryParameter("name"),u.getQueryParameter("type"),Base64.decode(body,Base64.DEFAULT));return obj("ok",true);});
            JSONObject p=new JSONObject(body);
            switch(route){
                case "/api/suggestions":return networks.suggestions(p);case "/api/networks/create":return networks.create(p);case "/api/networks/edit":return networks.edit(p);case "/api/networks/delete":return networks.deleteNetwork(p);case "/api/known":return markKnown(p);case "/api/network/node":return networks.save(p);case "/api/network/delete-node":return networks.remove(p);case "/api/networks/import":return networks.importDeck(p);case "/api/enroll":return enroll(p);case "/api/suspend":return suspend(p);case "/api/review":return review(p);case "/api/legacy/import":return legacy(p);case "/api/note":return putNote(p);
                case "/api/asset/delete":return tx(()->{sql("DELETE FROM assets WHERE character=? AND name=?",character(p.getString("character")),p.getString("name"));return obj("ok",true);});
                case "/api/notebook/merge":return merge(p);
            }
        }
        throw new Problem(404,"Unbekannter Endpunkt.");
    }
    synchronized void backup(OutputStream out)throws Exception{
        // All operations are synchronized and the database uses rollback journals, not WAL.
        db.close();try(InputStream in=new FileInputStream(file)){copy(in,out,Long.MAX_VALUE);}finally{open();}
    }
    synchronized void restore(InputStream input)throws Exception{
        File tmp=new File(file.getParentFile(),"restore.tmp"),previous=new File(file.getParentFile(),"kanji_atlas.previous.sqlite3");
        try{
            try(FileOutputStream out=new FileOutputStream(tmp)){copy(input,out,1024L*1024*1024);out.getFD().sync();}
            validateImport(tmp);
            db.close();db=null;boolean replaced=false;
            try{
                Files.copy(file.toPath(),previous.toPath(),StandardCopyOption.REPLACE_EXISTING);
                Files.move(tmp.toPath(),file.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
                replaced=true;open();
            }catch(Exception e){
                if(db!=null){db.close();db=null;}
                if(replaced&&previous.exists())Files.copy(previous.toPath(),file.toPath(),StandardCopyOption.REPLACE_EXISTING);
                open();throw e;
            }
        }finally{tmp.delete();}
    }
    void validateImport(File f)throws Exception{
        try(SQLiteDatabase check=SQLiteDatabase.openDatabase(f.getPath(),null,SQLiteDatabase.OPEN_READONLY)){
            if(check.getVersion()!=1&&check.getVersion()!=2&&check.getVersion()!=3&&check.getVersion()!=4)throw invalid("Datenbankversion nicht kompatibel.");
            Set<String> allowed=new HashSet<>(chars);if(check.getVersion()>=2)allowed.addAll(NetworkStore.validate(check));
            if(check.getVersion()>=3)try(Cursor r=check.rawQuery("SELECT character,marked_at FROM known_notes",null)){while(r.moveToNext()){if(!allowed.contains(r.getString(0)))throw invalid("Unbekannte Note im Backup.");norm(r.getString(1));}}
            try(Cursor r=check.rawQuery("PRAGMA integrity_check",null)){if(!r.moveToFirst()||!"ok".equals(r.getString(0)))throw invalid("Datenbank beschädigt.");}
            try(Cursor r=check.rawQuery("SELECT value FROM meta WHERE key='fsrs_version'",null)){if(!r.moveToFirst()||!"6.3.0".equals(r.getString(0)))throw invalid("FSRS-Version nicht kompatibel.");}
            try(Cursor r=check.rawQuery("SELECT value FROM meta WHERE key='scheduler'",null)){if(!r.moveToFirst())throw invalid("FSRS fehlt.");scheduler(new JSONObject(r.getString(0)));}
            for(String select:new String[]{"SELECT character,fsrs,streak,reviews,revision,suspended,enrolled_at FROM cards","SELECT character,markdown,updated_at,keyword FROM notes","SELECT character,name,mime,length(data) FROM assets","SELECT id,character,revision,rating,reviewed_at,before_state,after_state,review_log FROM reviews","SELECT character,level,updated_at FROM legacy_assessments","SELECT character FROM legacy_queue","SELECT id,event FROM legacy_events"}){
                try(Cursor r=check.rawQuery(select+" LIMIT 1",null)){r.moveToFirst();}
            }
            try(Cursor r=check.rawQuery("SELECT character,fsrs,enrolled_at FROM cards",null)){while(r.moveToNext()){if(!allowed.contains(r.getString(0)))throw invalid("Unbekannte Note im Backup.");card(new JSONObject(r.getString(1)));norm(r.getString(2));}}
            for(String table:new String[]{"notes","assets"})try(Cursor r=check.rawQuery("SELECT character FROM "+table,null)){while(r.moveToNext())if(!allowed.contains(r.getString(0)))throw invalid("Unbekannte Notiz im Backup.");}
            try(Cursor r=check.rawQuery("SELECT name FROM sqlite_master WHERE type='trigger' OR type='view'",null)){if(r.moveToFirst())throw invalid("Unerwartete Datenbankstruktur.");}
        }
    }
    synchronized void close(){if(db!=null){db.close();db=null;}}
}

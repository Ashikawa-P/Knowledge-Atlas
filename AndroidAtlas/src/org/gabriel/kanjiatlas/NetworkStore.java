package org.gabriel.kanjiatlas;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.util.Base64;
import org.json.*;
import java.util.*;

import static org.gabriel.kanjiatlas.AtlasDb.*;

/** User-authored graphs. IDs are stable and globally unique, separate from display titles. */
final class NetworkStore {
    static final int MAX_NODES=5000, MAX_EDGES=20000, MAX_NETWORKS=100;
    final AtlasDb a;
    NetworkStore(AtlasDb a){this.a=a;}
    static boolean nodeId(String id){return id!=null&&id.matches("n_[0-9a-f]{32}");}
    static boolean networkId(String id){return id!=null&&id.matches("w_[0-9a-f]{32}");}
    static String field(JSONObject p,String key,int max)throws Exception {
        String s=p.getString(key).trim(); if(s.isEmpty()||s.length()>max)throw invalid("Ungültiges Feld: "+key);return s;
    }
    static String icon(JSONObject p,String fallback)throws Exception{
        String s=p.optString("icon",fallback).trim();
        if(s.isEmpty()||s.length()>32||s.matches("(?s).*\\p{Cntrl}.*"))throw invalid("Ungültiges Netzsymbol.");
        return s;
    }
    static String portableKey(String key)throws Exception{
        if(key==null||!key.matches("[A-Za-z0-9_-]{1,80}"))throw invalid("Ungültiger Atlas-Schlüssel.");
        return key;
    }
    static int suggestionCount(int n)throws Exception{if(n<0||n>100)throw invalid("0 bis 100 Vorschläge pro Tag.");return n;}
    JSONObject byKey(String key)throws Exception{
        String id=null;
        try(Cursor r=a.query("SELECT id FROM networks WHERE network_key=?",portableKey(key))){if(r.moveToFirst())id=r.getString(0);}
        return obj("network",id==null?JSONObject.NULL:get(id));
    }
    int countFor(String id)throws Exception{
        if("kanji".equals(id))return suggestionCount(Integer.parseInt(a.meta("kanji_suggestion_count")));
        try(Cursor r=a.query("SELECT suggestion_count FROM networks WHERE id=?",id)){if(!r.moveToFirst())throw invalid("Wissensnetz nicht gefunden.");return suggestionCount(r.getInt(0));}
    }
    String iconFor(String id)throws Exception{
        try(Cursor r=a.query("SELECT icon FROM networks WHERE id=?",id)){if(!r.moveToFirst())throw invalid("Wissensnetz nicht gefunden.");return r.getString(0);}
    }
    boolean exists(String id){
        if(!nodeId(id)&&!a.chars.contains(id))return false;
        try(Cursor r=a.query("SELECT 1 FROM network_nodes WHERE id=?",id)){return r.moveToFirst();}
    }
    String network(String id)throws Exception {
        if(!networkId(id)&&!"kanji".equals(id))throw invalid("Ungültiges Wissensnetz.");
        try(Cursor r=a.query("SELECT name FROM networks WHERE id=?",id)){if(!r.moveToFirst())throw invalid("Wissensnetz nicht gefunden.");return r.getString(0);}
    }
    JSONObject list()throws Exception{
        JSONArray list=new JSONArray();
        try(Cursor r=a.query("SELECT w.id,w.name,count(n.id),w.icon,w.network_key,w.suggestion_count FROM networks w LEFT JOIN network_nodes n ON n.network_id=w.id WHERE w.id<>'kanji' GROUP BY w.id,w.name ORDER BY w.created_at,w.id")){
            while(r.moveToNext())list.put(obj("id",r.getString(0),"name",r.getString(1),"count",r.getInt(2),"icon",r.getString(3),"networkKey",r.getString(4),"suggestionCount",r.getInt(5)));
        }int count;try(Cursor r=a.query("SELECT count(*) FROM network_nodes WHERE network_id='kanji'")){r.moveToFirst();count=r.getInt(0);}return obj("networks",list,"kanjiCount",count,"kanjiIcon",a.meta("kanji_icon"),"kanjiSuggestionCount",countFor("kanji"));
    }
    JSONObject get(String id)throws Exception{
        String name=network(id);JSONArray nodes=new JSONArray(),edges=new JSONArray();
        try(Cursor r=a.query("SELECT id,anchor,summary,x,y,z,note_key FROM network_nodes WHERE network_id=? ORDER BY rowid",id)){
            while(r.moveToNext())nodes.put(obj("id",r.getString(0),"anchor",r.getString(1),"meaning",r.getString(2),"key",r.getString(6),"p",new JSONArray().put(r.getDouble(3)).put(r.getDouble(4)).put(r.getDouble(5))));
        }
        try(Cursor r=a.query("SELECT e.source,e.target,e.kind,e.id,e.direction FROM relations e JOIN network_nodes n ON n.id=e.source WHERE n.network_id=? ORDER BY e.source,e.target,e.kind",id)){
            while(r.moveToNext())edges.put(obj("source",r.getString(0),"target",r.getString(1),"kind",r.getString(2),"id",r.getString(3),"direction",r.getString(4)));
        }
        try(Cursor r=a.query("SELECT network_key,suggestion_count FROM networks WHERE id=?",id)){r.moveToFirst();return obj("id",id,"name",name,"icon","kanji".equals(id)?a.meta("kanji_icon"):iconFor(id),"networkKey",r.getString(0),"suggestionCount",countFor(id),"nodes",nodes,"edges",edges);}

    }
    void insertNetwork(String id,String name,String icon,String key,int count)throws Exception{
        if(!networkId(id))throw invalid("Ungültige Netz-ID.");
        try(Cursor r=a.query("SELECT count(*) FROM networks")){r.moveToFirst();if(r.getInt(0)>=MAX_NETWORKS)throw invalid("Maximal 100 eigene Wissensnetze.");}
        a.sql("INSERT INTO networks(id,name,created_at,icon,network_key,suggestion_count) VALUES (?,?,?,?,?,?)",id,name,stamp(now()),icon,portableKey(key),suggestionCount(count));
    }
    JSONObject create(JSONObject p)throws Exception{
        String id=p.getString("id"),name=field(p,"name",100);
        a.tx(()->{insertNetwork(id,name,icon(p,"◇"),id,p.optInt("suggestionCount",5));return obj("ok",true);});return get(id);
    }
    static double coord(JSONArray p,int i)throws Exception{
        double v=p.getDouble(i);if(!Double.isFinite(v)||Math.abs(v)>100000)throw invalid("Ungültige Position.");return v;
    }
    void writeNode(String network,JSONObject n,boolean existing)throws Exception {
        String id=n.getString("id"),anchor=field(n,"anchor",160),summary=n.optString("meaning",n.optString("summary","")).trim();if(summary.length()>1000)throw invalid("Bedeutung zu lang.");
        if(!nodeId(id)&&!("kanji".equals(network)&&existing&&a.chars.contains(id)))throw invalid("Ungültige Ausdruck-ID.");
        JSONArray p=n.getJSONArray("p");if(p.length()!=3)throw invalid("Ungültige Position.");
        double x=coord(p,0),y=coord(p,1),z=coord(p,2);
        if(existing)a.sql("UPDATE network_nodes SET anchor=?,summary=?,x=?,y=?,z=? WHERE id=? AND network_id=?",anchor,summary,x,y,z,id,network);
        else a.sql("INSERT INTO network_nodes(id,network_id,anchor,summary,x,y,z,note_key) VALUES (?,?,?,?,?,?,?,?)",id,network,anchor,summary,x,y,z,portableKey(n.optString("key",id)));
    }
    void verifyMember(String network,String id)throws Exception{
        try(Cursor r=a.query("SELECT 1 FROM network_nodes WHERE id=? AND network_id=?",id,network)){
            if(!r.moveToFirst())throw invalid("Beziehung verweist auf eine Note außerhalb des Netzes.");
        }
    }
    void link(String w,String source,String target,String kind)throws Exception{link(w,source,target,kind,false,"directed","r_"+UUID.randomUUID().toString().replace("-",""));}
    void link(String w,String source,String target,String kind,boolean merge,String direction,String id)throws Exception{
        if("part".equals(kind))kind="besteht aus";if("prerequisite".equals(kind))kind="baut auf";
        kind=field(obj("kind",kind),"kind",160);
        if(source.equals(target)||!("directed".equals(direction)||"undirected".equals(direction))||!id.matches("[A-Za-z0-9_-]{1,100}"))throw invalid("Ungültige Relation.");
        verifyMember(w,source);verifyMember(w,target);
        // Unicode code point order matches desktop for supplementary Kanji.
        if("undirected".equals(direction)&&compareCodePoints(source,target)>0){String tmp=source;source=target;target=tmp;}
        a.sql(merge?"INSERT OR IGNORE INTO relations VALUES (?,?,?,?,?)":"INSERT INTO relations VALUES (?,?,?,?,?)",id,source,target,kind,direction);
    }
    static int compareCodePoints(String a,String b){int[] x=a.codePoints().toArray(),y=b.codePoints().toArray();for(int i=0;i<Math.min(x.length,y.length);i++)if(x[i]!=y[i])return Integer.compare(x[i],y[i]);return Integer.compare(x.length,y.length);}
    void verifyLimits(String id)throws Exception{
        try(Cursor r=a.query("SELECT count(*) FROM network_nodes WHERE network_id=?",id)){r.moveToFirst();if(r.getInt(0)>MAX_NODES)throw invalid("Maximal "+MAX_NODES+" Notes pro Netz.");}
        try(Cursor r=a.query("SELECT count(*) FROM relations e JOIN network_nodes n ON e.source=n.id WHERE n.network_id=?",id)){r.moveToFirst();if(r.getInt(0)>MAX_EDGES)throw invalid("Zu viele Beziehungen.");}
    }
    JSONObject save(JSONObject p)throws Exception{
        String w=p.getString("networkId");network(w);
        JSONObject n=p.getJSONObject("node");String id=n.getString("id");JSONArray deps=p.optJSONArray("dependencies");
        if(deps!=null&&deps.length()>MAX_NODES*2)throw invalid("Zu viele Beziehungen.");
        a.tx(()->{
            boolean existing=exists(id);if(existing)verifyMember(w,id);
            writeNode(w,n,existing);
            if(deps!=null){a.sql("DELETE FROM relations WHERE source=?",id);
            for(int i=0;i<deps.length();i++){JSONObject e=deps.getJSONObject(i);link(w,id,e.getString("target"),e.getString("kind"));}}
            a.study.reconcile();
            verifyLimits(w);a.study.reconcile();return obj("ok",true);
        });return get(w);
    }
    JSONObject edit(JSONObject p)throws Exception{
        String id=p.getString("id"),symbol=icon(p,"◇");int previous=countFor(id),count=suggestionCount(p.optInt("suggestionCount",previous));
        if("kanji".equals(id)){
            a.tx(()->{a.sql("INSERT OR REPLACE INTO meta VALUES (?,?)","kanji_icon",symbol);
                a.sql("INSERT OR REPLACE INTO meta VALUES (?,?)","kanji_suggestion_count",String.valueOf(count));
                if(count!=previous)a.sql("DELETE FROM daily_suggestions WHERE network_id=?",id);
                return obj("ok",true);});
            return obj("id","kanji","name","Kanji","icon",symbol,"suggestionCount",count);
        }
        network(id);String name=field(p,"name",100);
        a.tx(()->{a.sql("UPDATE networks SET name=?,icon=?,suggestion_count=? WHERE id=?",name,symbol,count,id);
            if(count!=previous)a.sql("DELETE FROM daily_suggestions WHERE network_id=?",id);return obj("ok",true);});
        return get(id);
    }
    boolean inNetwork(String network,String character){return member(network,character);}
    JSONObject suggestions(JSONObject p)throws Exception{
        String w=p.getString("id"),day=java.time.LocalDate.now().toString();int count=countFor(w);
        JSONArray ranked=p.getJSONArray("candidates");if(ranked.length()>100)throw invalid("Zu viele Vorschläge.");
        return a.tx(()->{
            LinkedHashSet<String> selected=new LinkedHashSet<>();
            try(Cursor r=a.query("SELECT items FROM daily_suggestions WHERE network_id=? AND day=?",w,day)){
                if(r.moveToFirst()){JSONArray old=new JSONArray(r.getString(0));for(int i=0;i<old.length()&&selected.size()<count;i++){
                    String c=old.getString(i);if(inNetwork(w,c))selected.add(c);
                }}
            }
            Set<String> enrolled=new HashSet<>();
            try(Cursor r=a.query("SELECT anchor FROM learning_groups UNION SELECT character FROM known_notes")){while(r.moveToNext())enrolled.add(r.getString(0));}
            for(int i=0;i<ranked.length()&&selected.size()<count;i++){
                String c=ranked.getString(i);if(!enrolled.contains(c)&&inNetwork(w,c))selected.add(c);
            }
            JSONArray items=new JSONArray(selected);
            a.sql("INSERT OR REPLACE INTO daily_suggestions VALUES (?,?,?)",w,day,items.toString());
            return obj("id",w,"day",day,"count",count,"items",items);
        });
    }
    void clearNoteData(String where,String id){
        for(String table:new String[]{"reviews","cards","legacy_assessments","legacy_queue","known_notes"})
            a.sql("DELETE FROM "+table+" WHERE character "+where,id);
        // Legacy review events are stored as JSON blobs; remove matching events too.
        List<String> events=new ArrayList<>();
        try(Cursor r=a.query("SELECT id,event FROM legacy_events")){while(r.moveToNext()){
            try{String c=new JSONObject(r.getString(1)).optString("character");
                if("= ?".equals(where)?id.equals(c):member(id,c))events.add(r.getString(0));
            }catch(JSONException ignored){}
        }}
        for(String event:events)a.sql("DELETE FROM legacy_events WHERE id=?",event);
    }
    boolean member(String network,String id){
        try(Cursor r=a.query("SELECT 1 FROM network_nodes WHERE network_id=? AND id=?",network,id)){return r.moveToFirst();}
    }
    JSONObject deleteNetwork(JSONObject p)throws Exception{
        String id=p.getString("id");network(id);if("kanji".equals(id))throw invalid("Standardnetz kann nicht gelöscht werden.");
        return a.tx(()->{
            clearNoteData("IN (SELECT id FROM network_nodes WHERE network_id=?)",id);
            a.sql("DELETE FROM daily_suggestions WHERE network_id=?",id);
            a.sql("DELETE FROM networks WHERE id=?",id);a.study.reconcile();
            return obj("ok",true);
        });
    }
    JSONObject remove(JSONObject p)throws Exception{
        String w=p.getString("networkId"),id=p.getString("id");network(w);verifyMember(w,id);if(a.chars.contains(id))throw invalid("Standard-Kanji können nicht gelöscht werden.");
        a.tx(()->{
            clearNoteData("= ?",id);
            a.sql("DELETE FROM network_nodes WHERE id=? AND network_id=?",id,w);a.study.reconcile();
            return obj("ok",true);
        });return get(w);
    }
    JSONObject importDeck(JSONObject p)throws Exception{
        String w=p.getString("id"),name=field(p,"name",100),key=portableKey(p.optString("networkKey",w));
        boolean merge=p.optBoolean("merge",false);
        JSONArray nodes=p.getJSONArray("nodes"),edges=p.getJSONArray("edges");
        if(nodes.length()>MAX_NODES||edges.length()>MAX_EDGES)throw invalid("Netz zu groß.");
        a.tx(()->{
            if(merge){
                try(Cursor r=a.query("SELECT 1 FROM networks WHERE id=? AND network_key=?",w,key)){if(!r.moveToFirst())throw invalid("Netz nicht gefunden. Bitte erneut importieren.");}
            }else insertNetwork(w,name,icon(p,"◇"),key,5);
            Set<String> added=new HashSet<>();
            for(int i=0;i<nodes.length();i++){JSONObject n=nodes.getJSONObject(i);writeNode(w,n,false);added.add(n.getString("id"));}
            for(int i=0;i<edges.length();i++){JSONObject e=edges.getJSONObject(i);link(w,e.getString("source"),e.getString("target"),e.getString("kind"),merge,e.optString("direction","directed"),e.optString("id","r_"+UUID.randomUUID().toString().replace("-","")));}
            verifyLimits(w);a.study.reconcile();return obj("ok",true);
        });return get(w);
    }
    /** Validate v2 restore using the candidate database, never the active database. */
    static Set<String> validate(SQLiteDatabase db)throws Exception{
        Set<String> networks=new HashSet<>(),nodes=new HashSet<>();Map<String,String> membership=new HashMap<>();
        try(Cursor r=db.rawQuery("SELECT id,name FROM networks",null)){while(r.moveToNext()){
            String id=r.getString(0),name=r.getString(1);
            if((!networkId(id)&&!"kanji".equals(id))||name==null||name.trim().isEmpty()||name.length()>100||!networks.add(id)||networks.size()>MAX_NETWORKS)throw invalid("Ungültiges Wissensnetz im Backup.");
        }}
        if(db.getVersion()>=3)try(Cursor r=db.rawQuery("SELECT icon FROM networks",null)){while(r.moveToNext())icon(obj("icon",r.getString(0)),"◇");}
        if(db.getVersion()>=4){
            Set<String> keys=new HashSet<>();
            try(Cursor r=db.rawQuery("SELECT network_key,suggestion_count FROM networks",null)){while(r.moveToNext()){if(!keys.add(portableKey(r.getString(0))))throw invalid("Doppelter Netzschlüssel.");suggestionCount(r.getInt(1));}}
            keys.clear();
            try(Cursor r=db.rawQuery("SELECT network_id,note_key FROM network_nodes",null)){while(r.moveToNext()){if(!keys.add(r.getString(0)+":"+portableKey(r.getString(1))))throw invalid("Doppelter Note-Schlüssel.");}}
            try(Cursor r=db.rawQuery("SELECT value FROM meta WHERE key='kanji_suggestion_count'",null)){if(!r.moveToFirst())throw invalid("Vorschlagseinstellung fehlt.");suggestionCount(Integer.parseInt(r.getString(0)));}
            try(Cursor r=db.rawQuery("SELECT network_id,day,items FROM daily_suggestions",null)){while(r.moveToNext()){if(!"kanji".equals(r.getString(0))&&!networks.contains(r.getString(0)))throw invalid("Unbekanntes Vorschlagsnetz.");java.time.LocalDate.parse(r.getString(1));JSONArray items=new JSONArray(r.getString(2));if(items.length()>100)throw invalid("Zu viele Vorschläge.");for(int i=0;i<items.length();i++)items.getString(i);}}
        }
        Map<String,Integer> counts=new HashMap<>();
        try(Cursor r=db.rawQuery("SELECT id,network_id,anchor,summary,x,y,z FROM network_nodes",null)){while(r.moveToNext()){
            String id=r.getString(0),w=r.getString(1);
            if((!nodeId(id)&&!("kanji".equals(w)&&id.codePointCount(0,id.length())==1))||!networks.contains(w)||!nodes.add(id)||r.getString(2).trim().isEmpty()||r.getString(2).length()>160||r.getString(3).length()>1000)throw invalid("Ungültige Note im Backup.");
            for(int i=4;i<=6;i++)if(!Double.isFinite(r.getDouble(i))||Math.abs(r.getDouble(i))>100000)throw invalid("Ungültige Note-Position.");
            membership.put(id,w);int count=counts.getOrDefault(w,0)+1;counts.put(w,count);if(count>MAX_NODES)throw invalid("Zu viele Notes im Backup.");
        }}
        counts.clear();
        try(Cursor r=db.rawQuery("SELECT source,target,kind FROM "+(db.getVersion()>=5?"relations":"network_edges")+"",null)){while(r.moveToNext()){
            String source=r.getString(0),target=r.getString(1),kind=r.getString(2),w=membership.get(source);
            if(w==null||!w.equals(membership.get(target))||source.equals(target)||kind==null||kind.trim().isEmpty()||kind.length()>160)throw invalid("Ungültige Beziehung im Backup.");
            int count=counts.getOrDefault(w,0)+1;counts.put(w,count);if(count>MAX_EDGES)throw invalid("Zu viele Beziehungen.");
        }}
        return nodes;
    }
}

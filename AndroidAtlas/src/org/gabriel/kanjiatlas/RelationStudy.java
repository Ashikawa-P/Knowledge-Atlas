package org.gabriel.kanjiatlas;
import android.database.Cursor;
import org.json.*;
import java.util.*;
import java.time.Instant;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import static org.gabriel.kanjiatlas.AtlasDb.*;

/** First-class relations and independently scheduled, graph-derived study cards. */
final class RelationStudy {
 final AtlasDb a;
 RelationStudy(AtlasDb a){this.a=a;}
 void seed(int version)throws Exception{
  try(Cursor c=a.query("SELECT 1 FROM networks WHERE id='kanji'")){
   if(!c.moveToFirst()){
    JSONObject g=new JSONObject(read(a.context.getAssets().open("graph.json")));JSONArray ns=g.getJSONArray("nodes");
    a.sql("INSERT INTO networks VALUES (?,?,?,?,?,?)","kanji","Kanji",stamp(now()),"字","kanji",5);
    for(int i=0;i<ns.length();i++){JSONObject n=ns.getJSONObject(i);String ch=n.getString("c");JSONArray p=n.getJSONArray("p");a.sql("INSERT INTO network_nodes VALUES (?,?,?,?,?,?,?,?)",ch,"kanji",ch,"",p.getDouble(0)*8,p.getDouble(1)*8,p.getDouble(2)*8,"k_"+Integer.toHexString(ch.codePointAt(0)));}
    for(String list:new String[]{"edges","variants"}){boolean variant=list.equals("variants");JSONArray es=g.getJSONArray(list);
     for(int i=0;i<es.length();i++){JSONArray e=es.getJSONArray(i);a.networks.link("kanji",ns.getJSONObject(e.getInt(0)).getString("c"),ns.getJSONObject(e.getInt(1)).getString("c"),variant?"ist Formvariante von":"besteht aus",true,variant?"undirected":"directed",(variant?"kv_":"kp_")+i);}
    }
   }
  }
  if(version<5){
   a.sql("INSERT OR IGNORE INTO relations SELECT 'r_'||substr(source,3)||'_'||substr(target,3)||CASE kind WHEN 'part' THEN '_p' ELSE '_b' END,source,target,CASE kind WHEN 'part' THEN 'besteht aus' ELSE 'baut auf' END,'directed' FROM network_edges");
   a.sql("DELETE FROM network_edges");
   a.sql("INSERT OR IGNORE INTO learning_groups(anchor,paused) SELECT character,suspended FROM cards WHERE character IN (SELECT id FROM network_nodes)");
  }
  if(version<6){
   JSONArray ns=new JSONObject(read(a.context.getAssets().open("graph.json"))).getJSONArray("nodes");
   for(int i=0;i<ns.length();i++){JSONObject n=ns.getJSONObject(i);JSONArray ms=n.optJSONArray("m");List<String> meanings=new ArrayList<>();if(ms!=null)for(int j=0;j<ms.length();j++)meanings.add(ms.getString(j));String meaning=String.join(" · ",meanings);if(meaning.length()>1000)meaning=meaning.substring(0,1000);a.sql("UPDATE network_nodes SET summary=? WHERE id=? AND network_id='kanji' AND summary=''",meaning,n.getString("c"));}
   reconcile();
  }
 }
 static String hashId(String prefix,String value)throws Exception{
  byte[] digest=MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));StringBuilder s=new StringBuilder(prefix);for(byte b:digest)s.append(String.format(Locale.ROOT,"%02x",b&255));return s.toString();
 }
 static String capsuleId(String anchor,List<String> ids)throws Exception{return hashId("cap_",anchor+"|"+String.join(",",ids));}
 static String meaningId(String anchor,String meaning)throws Exception{return hashId("m_",anchor+"|"+meaning);}
 String meaning(String anchor){try(Cursor r=a.query("SELECT summary FROM network_nodes WHERE id=?",anchor)){return r.moveToFirst()?r.getString(0):"";}}
 boolean preferred(String anchor){try(Cursor r=a.query("SELECT enabled FROM capsule_preferences WHERE anchor=?",anchor)){return r.moveToFirst()&&r.getInt(0)!=0;}}
 boolean meaningOnly(String anchor){try(Cursor r=a.query("SELECT enabled FROM meaning_only_preferences WHERE anchor=?",anchor)){return r.moveToFirst()&&r.getInt(0)!=0;}}
 int[] gate(String anchor){try(Cursor r=a.query("SELECT count(*),coalesce(sum(CASE WHEN c.streak>=4 AND c.reviews>0 THEN 1 ELSE 0 END),0) FROM study_items i LEFT JOIN cards c ON c.character=i.id WHERE i.anchor=? AND i.kind IN ('expression','relation')",anchor)){r.moveToFirst();return new int[]{r.getInt(0),r.getInt(1)};}}
 void newCard(String id,Instant at)throws Exception{
  try(Cursor c=a.query("SELECT 1 FROM cards WHERE character=?",id)){if(c.moveToFirst())return;}
  a.sql("INSERT INTO cards(character,fsrs,enrolled_at) VALUES (?,?,?)",id,cardJson(new Fsrs.Card(id.hashCode()&0x7fffffff,at)).toString(),stamp(at));
 }
 static final String ORPHANS="(character LIKE 'x0_%' OR character LIKE 'x1_%' OR character LIKE 'q0_%' OR character LIKE 'q1_%' OR character LIKE 'cap_%' OR character LIKE 'm_%') AND character NOT IN (SELECT id FROM study_items)";
 void reconcile()throws Exception{reconcile(null);}
 void reconcile(String only)throws Exception{
  if(only==null){a.sql("DELETE FROM reviews WHERE character IN (SELECT character FROM cards WHERE "+ORPHANS+")");a.sql("DELETE FROM cards WHERE "+ORPHANS);}
  Instant at=now();
  try(Cursor groups=only==null?a.query("SELECT anchor FROM learning_groups"):a.query("SELECT anchor FROM learning_groups WHERE anchor=?",only)){while(groups.moveToNext()){
   String anchor=groups.getString(0);boolean onlyMeaning=meaningOnly(anchor);List<String> ids=new ArrayList<>();
   try(Cursor rs=a.query("SELECT id,source,target FROM relations WHERE source=? OR target=? ORDER BY id",anchor,anchor)){while(rs.moveToNext()){
    String rid=rs.getString(0);ids.add(rid);boolean first=anchor.equals(rs.getString(1));String answer=rs.getString(first?2:1);
    if(!onlyMeaning)for(String prefix:new String[]{"x","q"}){String id=prefix+(first?"0_":"1_")+rid;a.sql("INSERT OR IGNORE INTO study_items VALUES (?,?,?,?,?)",id,anchor,answer,rid,prefix.equals("x")?"expression":"relation");newCard(id,at);}
   }}
   String meaning=meaning(anchor);if(!meaning.trim().isEmpty()){String id=meaningId(anchor,meaning);a.sql("INSERT OR IGNORE INTO study_items VALUES (?,?,NULL,NULL,'meaning')",id,anchor);newCard(id,at);}
   int[] gate=gate(anchor);boolean capsule=!onlyMeaning&&!ids.isEmpty()&&preferred(anchor)&&(a.isKnown(anchor)||(gate[0]>0&&gate[0]==gate[1]));
   a.sql("UPDATE learning_groups SET capsule=? WHERE anchor=?",capsule?1:0,anchor);
   if(capsule){String id=capsuleId(anchor,ids);a.sql("INSERT OR IGNORE INTO study_items VALUES (?,?,NULL,NULL,'capsule')",id,anchor);newCard(id,at);}
  }}
 }
 JSONObject snapshot()throws Exception{
  JSONObject groups=new JSONObject(),prefs=new JSONObject(),items=new JSONObject(),only=new JSONObject();Map<String,String> caps=new HashMap<>(),meanings=new HashMap<>();
  Set<String> known=new HashSet<>();try(Cursor r=a.query("SELECT character FROM known_notes")){while(r.moveToNext())known.add(r.getString(0));}
  try(Cursor r=a.query("SELECT anchor,paused,capsule FROM learning_groups")){while(r.moveToNext()){
   String anchor=r.getString(0);boolean capsule=r.getInt(2)!=0;int[] gate=gate(anchor);
   groups.put(anchor,obj("paused",r.getInt(1)!=0,"capsule",capsule,"total",gate[0],"green",gate[1],"meaningOnly",meaningOnly(anchor),"eligible",gate[0]>0&&(known.contains(anchor)||gate[0]==gate[1])));
   if(capsule){List<String> ids=new ArrayList<>();try(Cursor x=a.query("SELECT id FROM relations WHERE source=? OR target=? ORDER BY id",anchor,anchor)){while(x.moveToNext())ids.add(x.getString(0));}if(!ids.isEmpty())caps.put(anchor,capsuleId(anchor,ids));}
   String meaning=meaning(anchor);if(!meaning.trim().isEmpty())meanings.put(anchor,meaningId(anchor,meaning));
  }}
  try(Cursor r=a.query("SELECT anchor,enabled FROM capsule_preferences")){while(r.moveToNext())prefs.put(r.getString(0),r.getInt(1)!=0);}
  try(Cursor r=a.query("SELECT anchor,enabled FROM meaning_only_preferences")){while(r.moveToNext())only.put(r.getString(0),r.getInt(1)!=0);}
  try(Cursor r=a.query("SELECT id,anchor,answer,relation_id,kind FROM study_items")){while(r.moveToNext()){
   String id=r.getString(0),anchor=r.getString(1),kind=r.getString(4);JSONObject g=groups.optJSONObject(anchor);if(g==null)continue;
   if(kind.equals("capsule")&&!id.equals(caps.get(anchor)))continue;
   if(kind.equals("meaning")&&!id.equals(meanings.get(anchor)))continue;
   boolean merged=g.getBoolean("capsule")&&(kind.equals("expression")||kind.equals("relation"));
   boolean hidden=g.getBoolean("meaningOnly")&&!kind.equals("meaning");
   items.put(id,obj("anchor",anchor,"answer",r.getString(2),"relationId",r.getString(3),"kind",kind,"active",!g.getBoolean("paused")&&!merged&&!hidden&&(!known.contains(anchor)||g.getBoolean("capsule")),"merged",merged,"modeHidden",hidden));
  }}
  return obj("groups",groups,"preferences",prefs,"meaningOnly",only,"items",items);
 }
 JSONObject setMeaningOnly(JSONObject p)throws Exception{
  String c=a.character(p.getString("character"));boolean enabled=p.getBoolean("enabled");
  a.tx(()->{a.sql("INSERT OR REPLACE INTO meaning_only_preferences VALUES (?,?)",c,enabled?1:0);reconcile(c);return obj("ok",true);});return a.state(now());
 }
 JSONObject capsule(JSONObject p)throws Exception{
  String c=a.character(p.getString("character"));boolean enabled=p.getBoolean("enabled");
  a.tx(()->{a.sql("INSERT OR REPLACE INTO capsule_preferences VALUES (?,?)",c,enabled?1:0);reconcile(c);return obj("ok",true);});return a.state(now());
 }
 JSONObject save(JSONObject p)throws Exception{
  String w=p.getString("networkId");a.networks.network(w);JSONObject r=p.getJSONObject("relation");
  a.tx(()->{String old=p.optString("replaceId","");if(!old.isEmpty()){
   try(Cursor c=a.query("SELECT 1 FROM relations r JOIN network_nodes n ON n.id=r.source WHERE r.id=? AND n.network_id=?",old,w)){if(!c.moveToFirst())throw invalid("Relation nicht gefunden.");}
   a.sql("DELETE FROM relations WHERE id=?",old);
  }
  a.networks.link(w,r.getString("source"),r.getString("target"),r.getString("kind"),false,r.getString("direction"),r.getString("id"));a.networks.verifyLimits(w);reconcile();return obj("ok",true);});return a.networks.get(w);
 }
 JSONObject remove(JSONObject p)throws Exception{
  String w=p.getString("networkId");a.networks.network(w);
  a.tx(()->{a.sql("DELETE FROM relations WHERE id=? AND source IN(SELECT id FROM network_nodes WHERE network_id=?)",p.getString("id"),w);reconcile();return obj("ok",true);});return a.networks.get(w);
 }
}

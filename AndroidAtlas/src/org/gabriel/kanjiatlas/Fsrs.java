package org.gabriel.kanjiatlas;

import java.time.Instant;
import java.time.Duration;

/** FSRS-6 scheduler port, based on Py-FSRS 6.3.0 (MIT, bundled license).
 * The desktop uses enable_fuzzing=false; this implementation uses identical deterministic scheduling.
 */
public final class Fsrs {
    public static final int LEARNING=1, REVIEW=2, RELEARNING=3;
    final double[] w; final double retention, decay, factor;
    final int[] learning, relearning; final int maxInterval;
    public Fsrs(double[] w,double retention,int[] learning,int[] relearning,int maxInterval){
        if(w.length!=21||!(retention>0&&retention<1)||maxInterval<1||!(w[20]>0))throw new IllegalArgumentException("Ungültige FSRS-Parameter.");
        for(double v:w)if(!Double.isFinite(v))throw new IllegalArgumentException("Ungültige FSRS-Parameter.");
        for(int v:learning)if(v<=0)throw new IllegalArgumentException("Ungültige Lernschritte.");
        for(int v:relearning)if(v<=0)throw new IllegalArgumentException("Ungültige Lernschritte.");
        this.w=w;this.retention=retention;this.learning=learning;this.relearning=relearning;this.maxInterval=maxInterval;
        decay=-w[20];factor=Math.pow(.9,1/decay)-1;
    }
    public static final class Card {
        public int id,state; public Integer step; public Double stability,difficulty; public Instant due,last;
        public Card(int id,Instant due){this.id=id;this.state=LEARNING;this.step=0;this.due=due;}
        public Card copy(){Card c=new Card(id,due);c.state=state;c.step=step;c.stability=stability;c.difficulty=difficulty;c.last=last;return c;}
    }
    double clampD(double d){return Math.min(10,Math.max(1,d));}
    double initialD(int r){return w[4]-Math.exp(w[5]*(r-1))+1;}
    double nextD(double d,int r){return clampD(w[7]*initialD(4)+(1-w[7])*(d+(10-d)*(-w[6]*(r-3))/9));}
    long interval(double s){return Math.min(maxInterval,Math.max(1,(long)Math.rint((s/factor)*(Math.pow(retention,1/decay)-1))))*86400L;}
    double nextS(double s,double d,long days,int r){
        if(days<1){double increase=Math.exp(w[17]*(r-3+w[18]))*Math.pow(s,-w[19]); if(r>=3)increase=Math.max(1,increase);return Math.max(.001,s*increase);}
        double retr=Math.pow(1+factor*Math.max(0,days)/s,decay);
        if(r==1)return Math.max(.001,Math.min(w[11]*Math.pow(d,-w[12])*(Math.pow(s+1,w[13])-1)*Math.exp((1-retr)*w[14]),s/Math.exp(w[17]*w[18])));
        return Math.max(.001,s*(1+Math.exp(w[8])*(11-d)*Math.pow(s,-w[9])*(Math.exp((1-retr)*w[10])-1)*(r==2?w[15]:1)*(r==4?w[16]:1)));
    }
    public Card review(Card input,int rating,Instant at){
        if(rating<1||rating>4)throw new IllegalArgumentException("Ungültige Bewertung.");
        Card c=input.copy();long days=c.last==null?0:Math.floorDiv(Duration.between(c.last,at).getSeconds(),86400);
        if(c.stability==null||c.difficulty==null){c.stability=Math.max(.001,w[rating-1]);c.difficulty=clampD(initialD(rating));}
        else {c.stability=nextS(c.stability,c.difficulty,days,rating);c.difficulty=nextD(c.difficulty,rating);}
        long ms;
        if(c.state==REVIEW){
            if(rating==1&&relearning.length>0){c.state=RELEARNING;c.step=0;ms=1000L*relearning[0];}
            else ms=1000L*interval(c.stability);
        }else{
            int[] steps=c.state==LEARNING?learning:relearning;
            int step=c.step==null?0:c.step;
            if(steps.length==0||(step>=steps.length&&rating>=2)||rating==4||(rating==3&&step+1>=steps.length)){
                c.state=REVIEW;c.step=null;ms=1000L*interval(c.stability);
            }else if(rating==1){c.step=0;ms=1000L*steps[0];}
            else if(rating==2){ms=step==0?(steps.length==1?1500L*steps[0]:500L*(steps[0]+steps[1])):1000L*steps[step];}
            else {c.step=step+1;ms=1000L*steps[c.step];}
        }
        c.due=at.plusMillis(ms);c.last=at;return c;
    }
}

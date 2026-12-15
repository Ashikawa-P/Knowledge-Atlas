package org.gabriel.kanjiatlas;
import java.io.*;
import java.time.*;
import java.util.*;
public class FsrsParity {
 public static void main(String[] args)throws Exception{
  double[] w={.212,1.2931,2.3065,8.2956,6.4133,.8334,3.0194,.001,1.8722,.1666,.796,1.4835,.0614,.2629,1.6483,.6014,1.8729,.5425,.0912,.0658,.1542};
  Fsrs f=new Fsrs(w,.9,new int[]{60,600},new int[]{600},36500);
  BufferedReader r=new BufferedReader(new InputStreamReader(System.in));String line;
  while((line=r.readLine())!=null){
    String[] p=line.split(",");
    Instant at=Instant.parse(p[6]);Fsrs.Card c=new Fsrs.Card(1,at);c.state=Integer.parseInt(p[0]);c.step=p[1].equals("null")?null:Integer.valueOf(p[1]);c.stability=p[2].equals("null")?null:Double.valueOf(p[2]);c.difficulty=p[3].equals("null")?null:Double.valueOf(p[3]);c.last=p[4].equals("null")?null:Instant.parse(p[4]);
    Fsrs.Card n=f.review(c,Integer.parseInt(p[5]),at);
    System.out.println(n.state+","+n.step+","+n.stability+","+n.difficulty+","+n.due);
  }
 }
}

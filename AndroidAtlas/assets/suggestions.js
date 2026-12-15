/* Rank optional daily recommendations by actual direct prerequisites. No scheduling mutation. */
(function(root){
 'use strict';
 function mastered(c,state){return !!state.known?.[c]||state.cards?.[c]?.level==='durable'}
 function detail(i,graph,state){
  const unique=[...new Set(graph.parts[i]||[])],total=unique.length,known=unique.filter(j=>mastered(graph.nodes[j].c,state)).length;
  const structural=graph.decompositions?.[graph.nodes[i].c]?.status;
  const uncertain=structural==='partial'||structural==='unknown';
  return {known,total,uncertain};
 }
 function rank(graph,state){
  const fresh=c=>!state.known?.[c]&&!state.cards?.[c];
  return graph.nodes.map((n,i)=>{
   const d=detail(i,graph,state);
   return {id:n.c,...d,coverage:d.total?d.known/d.total:d.uncertain?0:1,dependents:[...new Set(graph.parents[i]||[])].filter(j=>fresh(graph.nodes[j].c)).length};
  }).filter(n=>fresh(n.id)).sort((a,b)=>
   Number(a.uncertain)-Number(b.uncertain)||b.coverage-a.coverage||b.dependents-a.dependents||b.known-a.known||(a.id<b.id?-1:a.id>b.id?1:0)
  ).map(n=>n.id);
 }
 const api={rank,detail,mastered};
 if(typeof module==='object'&&module.exports)module.exports=api;else root.AtlasSuggestions=api;
})(typeof globalThis!=='undefined'?globalThis:this);

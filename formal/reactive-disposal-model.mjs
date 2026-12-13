// Host reference, not concurrent or Rust proof.
function model(){
 const modes=["hot","cold"], names=[0,1], ops=[];
 for(const id of names){for(const mode of modes)ops.push({kind:"subscribe",id,mode});for(const kind of ["terminal","dispose"])ops.push({kind,id})}
 const start=[null,null];
 const owners=s=>s.map((v,id)=>({v,id})).filter(x=>x.v&&!x.v.disposed);
 function step(s,o,m=""){
  const v=s[o.id];let next=s.map(x=>x&&({...x}));
  if(o.kind==="subscribe"){
   if(v)return null;
   const claims=owners(s);
   const held=m==="release-early"?claims.filter(x=>!x.v.terminal):m==="never-release"?s.map((v,id)=>({v,id})).filter(x=>x.v):claims;
   if(o.mode==="hot"&&held.length&&m!=="allow-overlap")return null;
   if(o.mode==="cold"&&held.some(x=>x.v.mode==="hot"))return null;
   next[o.id]={mode:o.mode,terminal:false,disposed:false};
  }else if(o.kind==="terminal"){
   if(!v||v.terminal)return null;next[o.id].terminal=true;
  }else{
   if(!v||v.disposed||(!v.terminal&&m!=="premature-dispose"))return null;next[o.id].disposed=true;
  }
  return next;
 }
 function oracle(s,o){
  const v=s[o.id];
  if(o.kind==="terminal")return !!v&&!v.terminal;
  if(o.kind==="dispose")return !!v&&v.terminal&&!v.disposed;
  if(v)return false;
  return s.every(x=>x===null||x.disposed||(x.mode==="cold"&&o.mode==="cold"));
 }
 let states=[start],seen=new Set([JSON.stringify(start)]),edges=0,allowed=0,denied=0;
 const mutations=["release-early","never-release","allow-overlap","premature-dispose"],witnesses=Object.fromEntries(mutations.map(x=>[x,0]));
 for(let i=0;i<states.length;i++)for(const o of ops){
  const s=states[i],n=step(s,o),expected=oracle(s,o);edges++;
  if(!!n!==expected)throw Error("admission mismatch");
  if(n){allowed++;const active=owners(n);if(active.some(x=>x.v.mode==="hot")&&active.length>1)throw Error("overlap");if(n.some(x=>x&&x.disposed&&!x.terminal))throw Error("dispose before terminal");const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);states.push(n)}}else denied++;
  for(const m of mutations)if(!!step(s,o,m)!==expected)witnesses[m]++;
 }
 if(Object.values(witnesses).some(x=>!x))throw Error("mutation not detected");
 return {scope:"finite host subscription lifecycle model: two subscriber IDs, one source",states:seen.size,edges,allowed,denied,witnesses};
}
console.log(JSON.stringify(model(), null, 2));

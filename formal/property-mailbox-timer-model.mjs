// Host-only finite reference model; not a runtime or guest proof.
function campaign(){
  // Finite model: two unique messages, one mailbox, monotone time <= 2.
  const ops=["send0","send1","deliver","close","tick","fire","cancel"];
  function step(s,op,mutant=""){
    const n={...s,q:[...s.q],delivered:[...s.delivered]};
    if(op.startsWith("send")){
      const id=Number(op.at(-1)),bit=1<<id;
      if((s.closed&&mutant!=="late-send")||(s.accepted&bit))return null;
      n.accepted|=bit;n.q.push(id);
    }else if(op==="deliver"){
      if(!s.q.length)return null;
      n.delivered.push(n.q.shift());
      if(mutant==="duplicate")n.delivered.push(n.delivered.at(-1));
    }else if(op==="close"){if(s.closed)return null;n.closed=true}
    else if(op==="tick"){if(s.time===2)return null;n.time++}
    else if(op==="fire"){if(s.terminal|| (s.time<2&&mutant!=="early-fire"))return null;n.terminal="fired";n.completed++}
    else if(op==="cancel"){if(s.terminal&&mutant!=="double-terminal")return null;n.terminal="cancelled";n.completed++}
    return n;
  }
  const initial=()=>({closed:false,accepted:0,q:[],delivered:[],time:0,terminal:"",completed:0});
  function violation(before,n,op){
    const all=[...n.q,...n.delivered];
    if(new Set(all).size!==all.length||all.reduce((mask,id)=>mask|(1<<id),0)!==n.accepted)return "message-conservation";
    if(before.closed&&op.startsWith("send"))return "closed-admission";
    if(n.time<before.time||n.time>2)return "monotone-time";
    if(n.terminal==="fired"&&n.time<2)return "timer-eligibility";
    if(n.completed>1)return "single-terminal";
    if(before.terminal&&n.terminal!==before.terminal)return "terminal-sticky";
    return null;
  }
  function run(seq,mutant=""){
    let s=initial();
    for(let i=0;i<seq.length;i++){
      const n=step(s,seq[i],mutant);
      if(n===null)return {invalid:true,index:i};
      const fail=violation(s,n,seq[i]);if(fail)return {fail,index:i};
      s=n;
    }
    return {state:s};
  }
  function check(m,c){if(!c)throw Error(m)}
  const key=s=>JSON.stringify(s);
  const pending=[initial()], seen=new Set([key(pending[0])]);
  let edges=0,denied=0;
  for(let i=0;i<pending.length;i++){
    const s=pending[i];
    for(const op of ops){
      const n=step(s,op);
      if(!n){denied++;continue}
      edges++;check("bounded invariant "+op,!violation(s,n,op));
      if(!seen.has(key(n))){seen.add(key(n));pending.push(n)}
    }
  }
  function generate(seed,mutant=""){
    let rng=seed>>>0,s=initial(),seq=[];
    for(let i=0;i<12;i++){
      const legal=ops.filter(op=>step(s,op,mutant)!==null);
      if(!legal.length)break;
      rng=(Math.imul(rng,1664525)+1013904223)>>>0;
      const op=legal[rng%legal.length];seq.push(op);
      const n=step(s,op,mutant);
      if(violation(s,n,op))break;s=n;
    }
    return seq;
  }
  for(let seed=0;seed<4096;seed++){
    const a=generate(seed),b=generate(seed);
    check("seed stability",JSON.stringify(a)===JSON.stringify(b));
    check("generated legal case",!!run(a).state);
  }
  const witnesses={};
  for(const mutant of ["late-send","duplicate","early-fire","double-terminal"]){
    let example=null;
    for(let seed=0;seed<4096;seed++){
      const seq=generate(seed,mutant),r=run(seq,mutant);
      if(r.fail){example={seed,property:r.fail,seq};break}
    }
    check("mutant not detected "+mutant,!!example);
    let seq=example.seq;
    for(let changed=true;changed;){
      changed=false;
      for(let i=0;i<seq.length;i++){
        const candidate=seq.filter((_,j)=>i!==j);
        const r=run(candidate,mutant);
        if(r.fail===example.property){seq=candidate;changed=true;break}
      }
    }
    check("shrunk witness",run(seq,mutant).fail===example.property);
    check("reference rejects or passes witness",!run(seq).fail);
    witnesses[mutant]={...example,minimized:seq};
  }
  return {scope:"finite host reference model only",states:seen.size,legalEdges:edges,deniedEdges:denied,seeds:4096,witnesses};
}
console.log(JSON.stringify(campaign(), null, 2));

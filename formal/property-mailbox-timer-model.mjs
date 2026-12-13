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

function scalarShrinkCampaign() {
  // MODEL_ONLY: pure, total, deterministic failure classifier. The initial
  // failure is independently established; budget counts every candidate call.
  const rank = x => x < 0n ? -x : x;
  function shrink(start, classify, budget, mutant = "") {
    if (!Number.isSafeInteger(budget) || budget < 0 || budget > 64)
      throw new Error("invalid candidate budget");
    const identity = classify(start);
    if (identity === "pass") throw new Error("initial witness must fail");
    let value = start, evaluations = 0;
    const trace = [];
    outer: while (value !== 0n) {
      const candidates = [...new Set([0n, value / 2n, value + (value < 0n ? 1n : -1n)])];
      let changed = false;
      for (const candidate of candidates) {
        if (rank(candidate) >= rank(value)) continue;
        if (evaluations >= budget) break outer;
        const result = classify(candidate);
        const accepted = mutant === "any-failure" ? result !== "pass" :
          mutant === "accept-pass" ? true : result === identity;
        trace.push([value.toString(), candidate.toString(), result, accepted]);
        if (mutant !== "accepted-only-budget" || accepted) evaluations++;
        if (accepted) { value = candidate; changed = true; break; }
      }
      if (!changed) break;
    }
    return {value: value.toString(), identity, evaluations, trace};
  }
  const assert = (ok, label) => { if (!ok) throw new Error(label); };
  function validate(start, classify, budget, report) {
    let current = start;
    assert(report.identity !== "pass" && report.identity === classify(start), "initial identity");
    assert(report.trace.length === report.evaluations && report.evaluations <= budget, "every candidate charged");
    for (const [from, candidate, result, accepted] of report.trace) {
      const next = BigInt(candidate);
      assert(BigInt(from) === current && rank(next) < rank(current), "strict rank descent");
      assert(result === classify(next), "classification");
      assert(accepted === (result === report.identity), "same failure only");
      if (accepted) current = next;
    }
    assert(BigInt(report.value) === current && classify(current) === report.identity, "final witness");
  }
  const domain = [-3n,-2n,-1n,0n,1n,2n,3n], outcomes = ["pass","failure-a","failure-b"];
  let cases = 0, candidateEvaluations = 0;
  for (let assignment = 0; assignment < 3 ** domain.length; assignment++) {
    let digits = assignment;
    const classes = domain.map(() => {const c=outcomes[digits%3];digits=Math.floor(digits/3);return c;});
    const classify = x => {const i=domain.indexOf(x);assert(i>=0,"outside bounded domain");return classes[i];};
    for (const start of domain) {
      if (classify(start) === "pass") continue;
      for (let budget=0;budget<=8;budget++) {
        const result=shrink(start,classify,budget);
        validate(start,classify,budget,result);
        assert(JSON.stringify(result)===JSON.stringify(shrink(start,classify,budget)), "deterministic trace");
        cases++;candidateEvaluations+=result.evaluations;
      }
    }
  }
  const extrema=[-(1n<<63n), (1n<<63n)-1n];
  for (const start of extrema) {
    const classify=x=>x===start?"failure-a":"pass";
    validate(start,classify,3,shrink(start,classify,3));
    const allFail=()=> "failure-a";
    const r=shrink(start,allFail,1);
    validate(start,allFail,1,r);
    assert(r.value==="0","extreme shrink");
  }
  const witnesses=[];
  for (const [mutant,classify,budget] of [
    ["any-failure", x=>x===4n?"failure-a":x===0n?"failure-b":"pass",1],
    ["accept-pass", x=>x===4n?"failure-a":"pass",1],
    ["accepted-only-budget", x=>x===4n?"failure-a":"pass",1]
  ]) {
    let detected=false;
    try { validate(4n,classify,budget,shrink(4n,classify,budget,mutant)); } catch(e) {detected=true;witnesses.push({mutant,violation:e.message});}
    assert(detected,"undetected mutant: "+mutant);
  }
  return {scope:"MODEL_ONLY: scalar shrinking, pure total classifier",domain:"-3..3",assignments:3**domain.length,cases,candidateEvaluations,extrema:extrema.map(String),mutants:witnesses};
}
console.log(JSON.stringify(scalarShrinkCampaign(), null, 2));

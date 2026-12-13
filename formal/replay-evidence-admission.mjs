// Finite abstract admission policy, not production runtime evidence.
function model() {
  // Finite admission reference: flags represent independently verified facts.
  // A metadata-valid record is never the authority for those facts.
  const flags=["capable","executed","exactIdentity","trustedReceipt","propertyReached","completeReplay","traceEqual","terminalPass"];
  function classify(f, mutation="") {
    if (!f.capable) return "UNSUPPORTED";
    if (!f.executed && mutation!=="skip-execution") return "NOT_EXECUTED";
    if ((!f.exactIdentity && mutation!=="ignore-identity") || (!f.trustedReceipt && mutation!=="trust-metadata") || (!f.propertyReached && mutation!=="unreached-property")) return "INCONCLUSIVE";
    if (!f.terminalPass && mutation!=="failure-as-pass") return "FAIL";
    if (!f.completeReplay && mutation!=="prefix-as-pass") return "INCONCLUSIVE";
    if (!f.traceEqual && mutation!=="ignore-divergence") return "FAIL";
    return "PASS";
  }
  const mutations=["skip-execution","ignore-identity","trust-metadata","unreached-property","failure-as-pass","prefix-as-pass","ignore-divergence"];
  let states=0;const outcomes={},witnesses={};
  for (let bits=0;bits<2**flags.length;bits++) {
    const f=Object.fromEntries(flags.map((key,i)=>[key,Boolean(bits&(1<<i))]));
    const result=classify(f); states++;outcomes[result]=(outcomes[result]||0)+1;
    const all=flags.every(key=>f[key]);
    if ((result==="PASS")!==all) throw Error("admission invariant");
    if (!f.capable&&result!=="UNSUPPORTED") throw Error("capability invariant");
    if (f.capable&&!f.executed&&result!=="NOT_EXECUTED") throw Error("execution invariant");
    for (const m of mutations) {
      if (!all&&classify(f,m)==="PASS") witnesses[m]=(witnesses[m]||0)+1;
    }
  }
  if (mutations.some(m=>!witnesses[m])) throw Error("missing mutation witness");
  return {states,outcomes,witnesses,scope:"bounded evidence-admission model; no guest proof"};
}
console.log(JSON.stringify(model(), null, 2));

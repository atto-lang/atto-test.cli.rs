//! Linux-only test bridge: invoke the independently pinned JS compiler guest
//! oracle for each candidate. Not a public CLI or runtime authorization.
#[path = "../src/dst_minimize.rs"]
mod dst_minimize;

use dst_minimize::{minimize, Choice, FailureWitness, Observation, SearchStatus};
use std::path::Path;
use std::process::Command;

fn choice(operation: u64) -> Choice {
    Choice {
        actor: if operation == 3 { 2 } else { 1 },
        incarnation: 1,
        operation,
    }
}

fn hex32(s: &str) -> Option<[u8; 32]> {
    if s.len() != 64 || !s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
        return None;
    }
    let mut bytes = [0; 32];
    for (i, b) in bytes.iter_mut().enumerate() {
        *b = u8::from_str_radix(&s[2*i..2*i+2], 16).ok()?;
    }
    Some(bytes)
}

#[derive(Debug, PartialEq, Eq)]
enum Evidence {
    Failure([u8; 32], [u8; 32], [u8; 32]),
    Pass([u8; 32], [u8; 32]),
    Inconclusive,
}

fn execute(oracle: &Path, mode: &str, schedule: &[Choice]) -> Evidence {
    let mut cmd = Command::new("timeout");
    cmd.args(["--signal=TERM", "--kill-after=2s", "10s", "node"])
        .arg(oracle).arg(mode);
    for c in schedule {
        if c != &choice(c.operation) { return Evidence::Inconclusive; }
        let arg = match c.operation {
            1 => "A", 2 => "B", 3 => "C",
            _ => return Evidence::Inconclusive,
        };
        cmd.arg(arg);
    }
    let Ok(out) = cmd.output() else { return Evidence::Inconclusive; };
    if !out.status.success() || !out.stderr.is_empty() || out.stdout.len() > 256 {
        return Evidence::Inconclusive;
    }
    let Ok(s) = std::str::from_utf8(&out.stdout) else { return Evidence::Inconclusive; };
    let Some(s) = s.strip_suffix('\n') else { return Evidence::Inconclusive; };
    let parts: Vec<_> = s.split('|').collect();
    match parts.as_slice() {
        ["VERIFIED_FAILURE", source, module, witness] => {
            match (hex32(source), hex32(module), hex32(witness)) {
                (Some(s),Some(m),Some(w)) => Evidence::Failure(s,m,w),
                _ => Evidence::Inconclusive,
            }
        }
        ["VERIFIED_PASS", source, module] => match (hex32(source),hex32(module)) {
            (Some(s),Some(m)) => Evidence::Pass(s,m),
            _ => Evidence::Inconclusive,
        },
        _ => Evidence::Inconclusive,
    }
}

#[test]
fn actual_compiled_guest_failure_is_reproduced_and_reduced() {
    let oracle = std::env::var_os("ATTO_DST_TEST_JS_ORACLE").expect("required pinned oracle");
    let oracle = Path::new(&oracle);
    assert!(oracle.is_absolute() && oracle.is_file());
    let original = [choice(3),choice(1),choice(2)];
    let Evidence::Failure(source,module,digest) = execute(oracle,"faulty",&original) else {
        panic!("actual baseline failure not verified");
    };
    let witness = FailureWitness { property:1,class:1,semantic_digest:digest };
    let result = minimize(&original,witness,16,|schedule| {
        match execute(oracle,"faulty",schedule) {
            Evidence::Failure(s,m,w) if s==source && m==module => Observation::VerifiedFailure(FailureWitness {semantic_digest:w,..witness}),
            Evidence::Pass(s,m) if s==source && m==module => Observation::VerifiedPass,
            _ => Observation::Inconclusive,
        }
    }).expect("fresh baseline reproduction");
    assert_eq!(result.schedule,vec![choice(1),choice(2)]);
    assert_eq!(result.attempts,4);
    // Illegal and incomplete single deletions cannot certify one-minimality.
    assert_eq!(result.status,SearchStatus::Incomplete);
    assert_eq!(execute(oracle,"faulty",&result.schedule),Evidence::Failure(source,module,digest));
    assert!(matches!(execute(oracle,"repaired",&[choice(1),choice(2),choice(3)]),Evidence::Pass(s,_) if s!=source));
    println!("ACTUAL_COMPILED_JS_MINIMIZER_PASS original=3 reduced=2 attempts=4 status=INCOMPLETE");
}

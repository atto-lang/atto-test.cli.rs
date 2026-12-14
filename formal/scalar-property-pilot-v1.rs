//! Test-only scalar property runner pilot. Not a guest API or compiler erasure proof.
//! The versioned generator, exact input and failure identity are separate evidence.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Observation {
    Pass,
    Fail(u64),
    Inconclusive,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Shrunk {
    original: i64,
    input: i64,
    evaluations: usize,
    locally_reduced: bool,
}

const GENERATOR_VERSION: u32 = 1;
const MAX_EVALUATIONS: usize = 1_000_000;

// SplitMix64 v1: all overflow is explicit, not guest arithmetic.
fn generate(state: &mut u64) -> i64 {
    *state = state.wrapping_add(0x9e3779b97f4a7c15);
    let mut z = *state;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
    (z ^ (z >> 31)) as i64
}

fn shrink(
    original: i64,
    failure: u64,
    budget: usize,
    mut evaluate: impl FnMut(i64) -> Observation,
) -> Result<Shrunk, &'static str> {
    if failure == 0 || budget == 0 || budget > MAX_EVALUATIONS {
        return Err("invalid bounds or failure identity");
    }
    if evaluate(original) != Observation::Fail(failure) {
        return Err("baseline failure not reproduced");
    }
    let mut input = original;
    let mut evaluations = 1;
    loop {
        // unsigned_abs represents i64::MIN without overflow.
        let mut previous = None;
        let mut inconclusive = false;
        let mut accepted = false;
        let candidates = [0, input / 2, input - input.signum()];
        for candidate in candidates {
            if candidate.unsigned_abs() >= input.unsigned_abs()
                || previous == Some(candidate)
            {
                continue;
            }
            previous = Some(candidate);
            if evaluations == budget {
                return Ok(Shrunk { original, input, evaluations, locally_reduced: false });
            }
            evaluations += 1;
            match evaluate(candidate) {
                Observation::Fail(id) if id == failure => {
                    input = candidate;
                    accepted = true;
                    break;
                }
                Observation::Inconclusive => inconclusive = true,
                _ => {}
            }
        }
        if !accepted {
            return Ok(Shrunk { original, input, evaluations, locally_reduced: !inconclusive });
        }
    }
}

#[test]
fn versioned_seed_and_exact_replay() {
    assert_eq!(GENERATOR_VERSION, 1);
    let mut a = 0;
    let mut b = 0;
    let values: Vec<_> = (0..1024).map(|_| generate(&mut a)).collect();
    assert_eq!(values[0] as u64, 0xe220a8397b1dcdaf);
    assert_eq!(values[1] as u64, 0x6e789e6aa1b965f4);
    assert_eq!(values[2] as u64, 0x06c45d188009454f);
    assert_eq!(values, (0..1024).map(|_| generate(&mut b)).collect::<Vec<_>>());
    assert_ne!(generate(&mut 1), values[0]);
    let exact = i64::from_le_bytes(values[7].to_le_bytes());
    assert_eq!(exact, values[7]);
}

#[test]
fn all_small_failure_sets_and_evaluation_budgets() {
    let mut cases = 0;
    for mask in 1u16..512 {
        let property = |x: i64| {
            assert!((-4..=4).contains(&x));
            if mask & (1 << (x + 4)) != 0 { Observation::Fail(7) }
            else { Observation::Pass }
        };
        for start in -4i64..=4 {
            if property(start) != Observation::Fail(7) { continue; }
            for budget in 1..=11 {
                let mut trace = Vec::new();
                let result = shrink(start, 7, budget, |x| { trace.push(x); property(x) }).unwrap();
                let mut replay = Vec::new();
                let again = shrink(start, 7, budget, |x| { replay.push(x); property(x) }).unwrap();
                assert_eq!(result, again);
                assert_eq!(trace, replay);
                assert_eq!(result.original, start);
                assert_eq!(trace.len(), result.evaluations);
                assert!(result.evaluations <= budget);
                assert_eq!(property(result.input), Observation::Fail(7));
                assert!(result.input.unsigned_abs() <= start.unsigned_abs());
                let mut last_rank = start.unsigned_abs();
                for &x in trace.iter().skip(1) {
                    assert!(x.unsigned_abs() < last_rank);
                    if property(x) == Observation::Fail(7) {
                        last_rank = x.unsigned_abs();
                    }
                }
                if result.locally_reduced {
                    for x in [0, result.input / 2, result.input - result.input.signum()] {
                        if x.unsigned_abs() < result.input.unsigned_abs() {
                            assert_eq!(property(x), Observation::Pass);
                        }
                    }
                }
                cases += 1;
            }
        }
    }
    assert_eq!(cases, 25_344);
}

#[test]
fn signed_extrema_budget_and_failure_identity() {
    for start in [i64::MIN, i64::MAX] {
        let result = shrink(start, 7, 256, |x| {
            if x != 0 { Observation::Fail(7) } else { Observation::Pass }
        }).unwrap();
        assert_eq!(result.input, start.signum());
        assert!(result.locally_reduced);
        assert!(result.evaluations <= 256);
    }
    assert_eq!(shrink(4, 7, 10, |x| if x == 4 {
        Observation::Fail(7)
    } else { Observation::Fail(8) }).unwrap().input, 4);
    assert!(!shrink(4, 7, 10, |x| if x == 4 {
        Observation::Fail(7)
    } else { Observation::Inconclusive }).unwrap().locally_reduced);
    assert!(!shrink(4, 7, 1, |_| Observation::Fail(7)).unwrap().locally_reduced);
    assert!(shrink(4, 7, 10, |_| Observation::Pass).is_err());
    assert!(shrink(4, 0, 10, |_| panic!("invalid bounds executed")).is_err());
    assert!(shrink(4, 7, 0, |_| panic!("invalid bounds executed")).is_err());
}

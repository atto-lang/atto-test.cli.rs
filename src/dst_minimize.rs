//! Bounded failure-preserving single-deletion search.
//! The caller must freshly execute each candidate under the exact compatible
//! build and verify the failure witness. No scheduler authority or CLI claim.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Choice {
    pub actor: u64,
    pub incarnation: u64,
    pub operation: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FailureWitness {
    pub property: u64,
    pub class: u64,
    pub semantic_digest: [u8; 32],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Observation {
    VerifiedFailure(FailureWitness),
    VerifiedPass,
    Inconclusive,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SearchStatus {
    OneMinimal,
    Incomplete,
}

#[derive(Debug, PartialEq, Eq)]
pub struct SearchResult {
    pub schedule: Vec<Choice>,
    pub attempts: usize,
    pub status: SearchStatus,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    Bounds,
    BaselineNotReproduced,
}

/// A verified failure requires the same property, failure class and semantic
/// witness digest. An invalid schedule, timeout or unverified run must return
/// Inconclusive, never VerifiedPass/VerifiedFailure. The search is 1-minimal
/// only when every single deletion from the final result was conclusively
/// checked; no global shortest-trace claim. Budgets count the baseline too.
pub fn minimize(
    input: &[Choice],
    witness: FailureWitness,
    budget: usize,
    mut execute: impl FnMut(&[Choice]) -> Observation,
) -> Result<SearchResult, Error> {
    if input.len() > 65_536
        || budget == 0
        || budget > 1_000_000
        || witness.property == 0
        || witness.class == 0
        || input
            .iter()
            .any(|c| c.actor == 0 || c.incarnation == 0 || c.operation == 0)
    {
        return Err(Error::Bounds);
    }
    if execute(input) != Observation::VerifiedFailure(witness) {
        return Err(Error::BaselineNotReproduced);
    }
    let mut schedule = input.to_vec();
    let mut attempts = 1;
    let mut index = 0;
    let mut unknown = false;
    while index < schedule.len() {
        if attempts == budget {
            return Ok(SearchResult {
                schedule,
                attempts,
                status: SearchStatus::Incomplete,
            });
        }
        let mut candidate = schedule.clone();
        candidate.remove(index);
        attempts += 1;
        match execute(&candidate) {
            Observation::VerifiedFailure(found) if found == witness => {
                schedule = candidate;
                index = 0;
                unknown = false;
            }
            Observation::Inconclusive => {
                unknown = true;
                index += 1;
            }
            _ => index += 1,
        }
    }
    return Ok(SearchResult {
        schedule,
        attempts,
        status: if unknown {
            SearchStatus::Incomplete
        } else {
            SearchStatus::OneMinimal
        },
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const W: FailureWitness = FailureWitness {
        property: 1,
        class: 2,
        semantic_digest: [3; 32],
    };

    fn choices(n: u64) -> Vec<Choice> {
        return (1..=n)
            .map(|operation| Choice {
                actor: 1,
                incarnation: 1,
                operation,
            })
            .collect();
    }

    #[test]
    fn generated_monotone_witnesses_are_one_minimal() {
        let input = choices(8);
        for mask in 0u16..256 {
            let execute = |s: &[Choice]| {
                let present = s
                    .iter()
                    .fold(0u16, |bits, c| bits | (1u16 << (c.operation - 1)));
                if present & mask == mask {
                    return Observation::VerifiedFailure(W);
                }
                return Observation::VerifiedPass;
            };
            let r = minimize(&input, W, 128, execute).unwrap();
            assert_eq!(r.status, SearchStatus::OneMinimal);
            assert_eq!(r.schedule.len(), mask.count_ones() as usize);
            assert_eq!(execute(&r.schedule), Observation::VerifiedFailure(W));
            for i in 0..r.schedule.len() {
                let mut s = r.schedule.clone();
                s.remove(i);
                assert_eq!(execute(&s), Observation::VerifiedPass);
            }
        }
    }

    #[test]
    fn unrelated_failure_cannot_replace_witness() {
        let input = choices(2);
        let r = minimize(&input, W, 16, |s| {
            if s == input.as_slice() {
                return Observation::VerifiedFailure(W);
            }
            return Observation::VerifiedFailure(FailureWitness {
                semantic_digest: [4; 32],
                ..W
            });
        })
        .unwrap();
        assert_eq!(r.schedule, input);
        assert_eq!(r.status, SearchStatus::OneMinimal);
    }

    #[test]
    fn inconclusive_deletion_prevents_minimality_claim() {
        let input = choices(2);
        let r = minimize(&input, W, 16, |s| {
            if s == input.as_slice() {
                return Observation::VerifiedFailure(W);
            }
            return Observation::Inconclusive;
        })
        .unwrap();
        assert_eq!(r.schedule, input);
        assert_eq!(r.status, SearchStatus::Incomplete);
    }

    #[test]
    fn attempt_budget_includes_baseline_and_retains_last_verified_failure() {
        let input = choices(3);
        let r = minimize(&input, W, 2, |_| Observation::VerifiedFailure(W)).unwrap();
        assert_eq!(r.attempts, 2);
        assert_eq!(r.schedule.len(), 2);
        assert_eq!(r.status, SearchStatus::Incomplete);
    }

    #[test]
    fn baseline_must_reproduce_exact_failure() {
        assert_eq!(
            minimize(&choices(2), W, 2, |_| Observation::Inconclusive),
            Err(Error::BaselineNotReproduced)
        );
        assert_eq!(
            minimize(&choices(2), W, 2, |_| Observation::VerifiedPass),
            Err(Error::BaselineNotReproduced)
        );
    }

    #[test]
    fn invalid_bounds_do_not_execute() {
        let mut input = choices(2);
        input[0].incarnation = 0;
        assert_eq!(minimize(&input, W, 2, |_| panic!()), Err(Error::Bounds));
        assert_eq!(
            minimize(&choices(2), W, 0, |_| panic!()),
            Err(Error::Bounds)
        );
    }

    #[test]
    fn empty_failure_is_valid_and_needs_no_deletions() {
        let r = minimize(&[], W, 1, |_| Observation::VerifiedFailure(W)).unwrap();
        assert_eq!(r.attempts, 1);
        assert!(r.schedule.is_empty());
        assert_eq!(r.status, SearchStatus::OneMinimal);
    }
}

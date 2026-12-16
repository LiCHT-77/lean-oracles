import LeanOracles

open Lean LeanOracles

namespace Quota

structure Request where
  requested : Nat
  available : Nat
  deriving FromJson, ToJson

/-- The greatest feasible grant is unique. -/
@[oracle "grant"]
def grant : Law Request Nat where
  id := "quota.grant"
  statement := "For every request, grant the largest count within both request and availability."
  authority := "Design decision of this example"
  limits := "Natural numbers in the JSON safe-integer range. No concurrent reservations."
  holds := fun p n =>
    n ≤ p.requested ∧ n ≤ p.available ∧ (n = p.requested ∨ n = p.available)
  model := fun p => min p.requested p.available
  correct := by
    intro p n
    omega

end Quota

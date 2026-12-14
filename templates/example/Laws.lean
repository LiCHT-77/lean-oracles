import LeanOracles

open Lean LeanOracles

structure Request where
  requested : Nat
  available : Nat
  deriving FromJson, ToJson

/-- The greatest feasible grant is unique. -/
def grant : Law Request Nat where
  id := "quota.grant"
  statement := "For every request, grant the largest count within both request and availability."
  authority := "Contract.md §1"
  limits := "Natural numbers in the JSON safe-integer range. No concurrent reservations."
  holds := fun p n =>
    n ≤ p.requested ∧ n ≤ p.available ∧ (n = p.requested ∨ n = p.available)
  model := fun p => min p.requested p.available
  correct := by
    intro p n
    omega

def laws : List Entry := [.single "grant" grant]

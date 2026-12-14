-- oracle-gaps 0.0.7, quota.ts M2. On Nat the two branches agree at equality.
theorem equivalentBoundary (r a : Nat) :
    (if r > a then a else r) = (if r ≥ a then a else r) := by
  split <;> split <;> omega

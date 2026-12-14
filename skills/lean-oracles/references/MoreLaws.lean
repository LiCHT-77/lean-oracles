import LeanOracles

open Lean LeanOracles

def audit : Law Nat (List (Event Nat)) where
  id := "audit.steps"
  statement := "Observe the original value followed by its successor."
  authority := "Test contract §2"
  limits := "Natural numbers with safe successors."
  holds := fun p t => t = [⟨"begin", p⟩, ⟨"end", p + 1⟩]
  model := fun p => [⟨"begin", p⟩, ⟨"end", Nat.succ p⟩]
  correct := by intro p t; rfl

def within (cap : Nat) : List (Event Nat) → Prop
  | [e] => e.checkpoint = "size" ∧ e.value ≤ cap
  | _ => False

def selection : Constraint Nat Nat Nat where
  id := "size.bound"
  statement := "Report exactly one size within the supplied bound."
  authority := "Test contract §3"
  limits := "No maximality requirement."
  holds := within
  model := id
  accepts := fun cap t => match t with
    | [e] => decide (e.checkpoint = "size" ∧ e.value ≤ cap)
    | _ => false
  correct := by
    intro cap t
    match t with
    | [] => simp [within]
    | [_] => simp [within]
    | _ :: _ :: _ => simp [within]

def laws : List Entry := [.trace audit, .constraint "size" selection]


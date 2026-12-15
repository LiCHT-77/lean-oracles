import Lean.Data.Json.Parser
import Lean.Data.Json.Printer
import Lean.Data.Json.FromToJson.Basic
import Lean.Attributes
import Lean.EnvExtension

open Lean

namespace LeanOracles

/-- Public metadata. The id is also the stable calibration and shrinking key. -/
structure Description where
  id : String
  statement : String
  authority : String
  limits : String
  deriving ToJson

structure Event (Value : Type) where
  checkpoint : String
  value : Value
  deriving FromJson, ToJson

/-- A specification with one allowed answer. For a trace, Answer is List (Event A). -/
structure Law (Plan Answer : Type) extends Description where
  holds : Plan → Answer → Prop
  model : Plan → Answer
  correct : ∀ p answer, holds p answer ↔ answer = model p

/-- A specification that may admit several traces. The model only sees the plan. -/
structure Constraint (Plan Summary Value : Type) extends Description where
  holds : Plan → List (Event Value) → Prop
  model : Plan → Summary
  accepts : Summary → List (Event Value) → Bool
  correct : ∀ p trace, holds p trace ↔ accepts (model p) trace = true

/-- Existential packaging permits a heterogeneous catalog without casting a proof. -/
inductive Entry where
  | single {P A : Type} [FromJson P] [ToJson P] [ToJson A]
      (checkpoint : String) (law : Law P A)
  | trace {P A : Type} [FromJson P] [ToJson P] [ToJson A]
      (law : Law P (List (Event A)))
  | constraint {P S A : Type} [FromJson P] [ToJson P] [ToJson S] [FromJson A] [ToJson A]
      (checkpoint : String) (law : Constraint P S A)

def Entry.description : Entry → Description
  | @Entry.single _ _ _ _ _ _ law => law.toDescription
  | @Entry.trace _ _ _ _ _ law => law.toDescription
  | @Entry.constraint _ _ _ _ _ _ _ _ _ law => law.toDescription

def Entry.metadata (e : Entry) : Json :=
  let (mode, checkpoint) : String × Option String := match e with
    | @Entry.single _ _ _ _ _ cp _ => ("single", some cp)
    | @Entry.trace _ _ _ _ _ _ => ("trace", none)
    | @Entry.constraint _ _ _ _ _ _ _ _ cp _ => ("constraint", some cp)
  Json.mkObj [("law", toJson e.description), ("mode", mode), ("checkpoint", toJson checkpoint)]

/-- Reject dropped fields and lossy coercions, including extra keys in structures. -/
private def decode {α : Type} [FromJson α] [ToJson α] (raw : Json) : Except String α := do
  let x : α ← fromJson? raw
  unless toJson x == raw do
    throw "JSON does not round-trip through the Lean type"
  return x

def Entry.predict (e : Entry) (plan : Json) : Except String Json := do
  match e with
  | @Entry.single _ _ _ _ _ cp law =>
    let value := law.model (← decode plan)
    return toJson [Event.mk cp value]
  | @Entry.trace _ _ _ _ _ law => return toJson (law.model (← decode plan))
  | @Entry.constraint _ _ _ _ _ _ _ _ _ law => return toJson (law.model (← decode plan))

/-- Recompute from the original plan to avoid trusting a summary decoded from JS. -/
def Entry.judge (e : Entry) (plan observations : Json) : Except String Json := do
  match e with
  | @Entry.constraint _ _ _ _ _ _ _ _ _ law =>
    let summary := law.model (← decode plan)
    match decode observations with
    | .ok events => return toJson (law.accepts summary events)
    | .error _ => return toJson false
  | _ => throw "only constraint entries support judge"

inductive Mode where
  | single (checkpoint : String)
  | trace
  | constraint (checkpoint : String)
  deriving Inhabited

structure Registration where
  decl : Name
  mode : Mode
  deriving Inhabited

initialize registry : SimplePersistentEnvExtension Registration (Array Registration) ←
  registerSimplePersistentEnvExtension {
    addEntryFn := Array.push
    addImportedFn := fun imported => imported.foldl (· ++ ·) #[]
  }

syntax (name := oracle) "oracle" (ppSpace str)? : attr

initialize registerBuiltinAttribute {
  name := `oracle
  descr := "Serve a Law or Constraint through lean-oracles. The string names the checkpoint; a Law without one serves a trace."
  add := fun decl stx kind => do
    unless kind == .global do throwError "@[oracle] cannot be local or scoped"
    let checkpoint := stx[1].getOptional?.bind (·.isStrLit?)
    let some info := (← getEnv).find? decl | throwError "unknown declaration {decl}"
    let mode ← match info.type.consumeMData.getAppFn.constName?, checkpoint with
      | some ``Law, some cp => pure (.single cp)
      | some ``Law, none => pure .trace
      | some ``Constraint, some cp => pure (.constraint cp)
      | some ``Constraint, none => throwError "@[oracle] on a Constraint needs a checkpoint name"
      | _, _ => throwError "@[oracle] needs a Law or a Constraint, not {info.type}"
    modifyEnv (registry.addEntry · { decl, mode })
}

end LeanOracles

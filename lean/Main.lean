import OracleSource
import Laws
import Lean.Elab.Command
import Lean.Util.CollectAxioms

open Lean LeanOracles

-- Check the transitive closure, including the proof fields erased by compilation.
run_cmd do
  for ax in ← Lean.collectAxioms ``laws do
    unless [``propext, ``Classical.choice, ``Quot.sound].contains ax do
      throwError "unauthorized axiom in laws: {ax}"

private def execute (entries : List Entry) (request : Json) : Except String Json := do
  let op ← request.getObjValAs? String "op"
  if op == "list" then return toJson (entries.map Entry.metadata)
  let id ← request.getObjValAs? String "id"
  let some e := entries.find? (fun e => e.description.id == id)
    | throw s!"unknown law: {id}"
  let plan ← request.getObjVal? "plan"
  match op with
  | "model" => e.predict plan
  | "judge" => e.judge plan (← request.getObjVal? "trace")
  | _ => throw s!"unknown operation: {op}"

-- One request and one response per line. An error cannot desynchronize later requests.
def main : IO Unit := do
  let input ← IO.getStdin
  let output ← IO.getStdout
  repeat
    let line ← input.getLine
    if line.isEmpty then break
    let field : String × Json := match Json.parse line >>= execute laws with
      | .error msg => ("error", msg)
      | .ok result => ("value", result)
    let response := Json.mkObj [("source", oracleSource), field]
    output.putStrLn response.compress
    output.flush

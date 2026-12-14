# Quota API

## §1. One request

Both arguments are counts in the inclusive range 0 to 9,007,199,254,740,991.
A single call to `grant(requested, available)` returns the greatest count that
respects both limits. The call makes no reservation. Concurrency and persistence
are outside the contract. This is the example's design decision.


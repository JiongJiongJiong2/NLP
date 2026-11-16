# Public record validation rule — fictional teaching source
A record is valid exactly when it is a non-null object, amount is a finite JavaScript number greater than or equal to zero, and kind is either "repair" or "maintenance". Numeric strings are invalid. Missing values and negative amounts are invalid.
Public examples: {"amount":2.5,"kind":"repair"} is valid; {"amount":3,"kind":"other"} is invalid.
Implement a synchronous ES module export function solve(input) returning a boolean. It must not access the host filesystem, network or process.

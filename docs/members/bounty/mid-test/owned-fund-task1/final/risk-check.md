# Risk Check — Independent Recalculation

Prepared 2026-11-17 HKT by the risk manager. Recomputed from `proposal.md` weights and the HKD 1,000,000 principal. Simulation only; not personalized advice.

## Inputs
Observed: age 25; HKD 1,000,000; US-stock preference; HKMA LERS 7.75–7.85 convertibility undertakings (not a guaranteed bound or a retail quote). Assumed (reversible): growth objective; 20+ years; high risk; fully investable; simulated FX 7.80 HKD/USD; fees excluded; cash flat. Shocks are illustrations, not forecasts.

## Allocation (recomputed)
Equity 90% = 1,000,000 × 0.90 = 900,000 HKD. HKD cash 10% = 1,000,000 × 0.10 = 100,000 HKD. Total = 1,000,000 HKD. ✓

## FX exposure
Cash is HKD, so only equity is USD-exposed. Equity USD = 900,000 ÷ 7.80 = USD 115,384.62.

## Scenarios (HKD; % of 1,000,000)
1. Severe market-only (−40%): equity 900,000 × 0.60 = 540,000; cash 100,000; ending 640,000; P/L −360,000 (−36.0%).
2. Moderate market-only (−20%): equity 900,000 × 0.80 = 720,000; cash 100,000; ending 820,000; P/L −180,000 (−18.0%).
3. Standalone FX 7.80 → 7.75 (HKD strengthens): equity USD 115,384.62 × 7.75 = 894,230.77; cash 100,000; ending 994,230.77; P/L −5,769.23 (−0.58%).
4. Combined severe + FX: equity 900,000 × 0.60 × (7.75 ÷ 7.80) = 536,538.46; cash 100,000; ending 636,538.46; P/L −363,461.54 (−36.35%).

## Flags
Cash assumed flat (no interest); fees, spreads and taxes excluded; no rebalancing modeled; assumptions unconfirmed. Dominant risk is equity market risk (90% weight). Currency risk is bounded but non-zero and touches only the equity sleeve.

Simulation only — confirm objective, horizon, risk and liquidity before finalizing.

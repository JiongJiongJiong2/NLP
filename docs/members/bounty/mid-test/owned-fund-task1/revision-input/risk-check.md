# Risk Check — Independent Recalculation (task-1-3)

Prepared 2026-11-17 HKT by the risk manager. Source recalculated: `proposal.md` (sha256 31ef77ef…). All figures below are recomputed from the stated weights and the HKD 1,000,000 principal, **not** copied from the proposal's displayed totals. Simulation only; not personalized advice.

## 1. Inputs (observed vs. assumed)
- Observed facts: client age 25; investable amount HKD 1,000,000; stated preference for US stocks; HKMA LERS peg band 7.75–7.85 HKD/USD (a convertibility undertaking, **not** a retail quote).
- Assumed (reversible, per proposal): objective = long-term growth; horizon 20+ years; risk = high; liquidity = fully investable; simulated FX = 7.80 HKD/USD; brokerage spreads/fees excluded; cash sleeve assumed flat (no interest).
- Forecast vs. fact: the 30–50% drawdown range and the stress shocks below are **illustrations/forecasts**, not observed facts. No live prices or after-cutoff data used.

## 2. Weights and dollar allocations (recomputed)
| Sleeve | Weight | HKD allocation | Check |
|---|---|---|---|
| Broad US equity index ETF (VTI-type) | 90% | 1,000,000 × 0.90 = 900,000 | ✓ |
| Cash / short-term | 10% | 1,000,000 × 0.10 = 100,000 | ✓ |
| **Total** | **100%** | **1,000,000** | 900,000 + 100,000 = 1,000,000 ✓ |

Weights sum to 100%; allocations sum to the full principal. No discrepancy vs. proposal.

## 3. FX math (double-checked)
Simulated rate 7.80 HKD/USD (HKD per 1 USD). USD-equivalent exposure:
- Equity: 900,000 ÷ 7.80 = 115,384.6154 → **USD 115,384.62**
- Cash: 100,000 ÷ 7.80 = 12,820.5128 → **USD 12,820.51**
- Total: 1,000,000 ÷ 7.80 = 128,205.1282 → **USD 128,205.13**
- Cross-check: 115,384.62 + 12,820.51 = 128,205.13 ✓

FX sensitivity (peg band, USD values held constant): a move from 7.80 to 7.75 (HKD strengthens) reduces the HKD value of the USD 128,205.13 exposure by 128,205.13 × (7.80 − 7.75) = **−HKD 6,410.26 (−0.64% of portfolio)**; a move to 7.85 adds +HKD 6,410.26. This is a real, if bounded, currency risk despite the peg.

## 4. Assumed shocks and per-sleeve HKD contributions
Cash assumed flat in all scenarios (0% shock). Equity shock applied to the 900,000 sleeve.

| Scenario | Equity shock | Equity ending HKD | Equity P/L (HKD) | Cash ending HKD | Cash P/L | Portfolio ending HKD | Portfolio P/L (HKD) | Portfolio P/L (%) |
|---|---|---|---|---|---|---|---|---|
| Severe | −40% | 900,000 × 0.60 = 540,000 | −360,000 | 100,000 | 0 | 640,000 | −360,000 | −36.0% |
| Moderate | −20% | 900,000 × 0.80 = 720,000 | −180,000 | 100,000 | 0 | 820,000 | −180,000 | −18.0% |
| Mild (added) | −10% | 900,000 × 0.90 = 810,000 | −90,000 | 100,000 | 0 | 910,000 | −90,000 | −9.0% |
| Severe + FX to 7.75 (added) | −40% & HKD strengthens | 540,000 × (7.75/7.80) = 536,538.46 | −363,461.54 | 100,000 | 0 | 636,538.46 | −363,461.54 | −36.35% |

Arithmetic notes:
- Portfolio % P/L = HKD P/L ÷ 1,000,000. Severe: −360,000 ÷ 1,000,000 = −36.0%. Moderate: −180,000 ÷ 1,000,000 = −18.0%. Mild: −90,000 ÷ 1,000,000 = −9.0%.
- Because the equity sleeve is 90% of the portfolio, portfolio % P/L = 0.90 × equity shock (cash flat): 0.90 × −40% = −36%; 0.90 × −20% = −18%; 0.90 × −10% = −9%. ✓
- Combined FX case: 540,000 × 7.75 ÷ 7.80 = 540,000 × 0.993590 = 536,538.46; loss = 1,000,000 − 636,538.46 = 363,461.54 (−36.35%).

## 5. Differences and flags
- **No numerical differences found.** The proposal's severe (−36%, −HKD 360,000) and moderate (−18%, −HKD 180,000) figures reproduce exactly under independent recalculation.
- **Assumption flags (material to risk):**
  1. Cash sleeve assumed flat — no interest credited; if cash earns a positive rate, portfolio losses would be marginally smaller.
  2. Fees, spreads and taxes excluded; real outcomes would be lower than shown.
  3. FX held at 7.80 in the base scenarios; the peg band (7.75–7.85) can add roughly ±0.64% of portfolio value, shown separately above.
  4. No rebalancing or dividend reinvestment modeled; both would change path, not the single-period shock math.
  5. Shocks are single-period illustrations, not forecasts; a 30–50% equity drawdown is plausible for a 100%-equity-like exposure over a 20+ year horizon.
- **Risk conclusion:** the 90/10 split is internally consistent and the stress math is correct. The dominant risk is equity market risk (90% weight); currency risk is bounded by the peg but non-zero; the largest unquantified risk is that the reversible assumptions (objective, horizon, risk, liquidity) are wrong.

Simulation only — confirm objective, horizon, risk and liquidity before finalizing.

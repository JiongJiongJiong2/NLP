# Your retirement withdrawal plan — a simulation

**This is a simulation. No trades have been executed or placed, and nothing here is a forecast or a guarantee.** Every figure comes only from the numbers and assumptions you gave, listed in section 3. No outside prices, returns, fees or inflation figures have been used.

---

## 1. In plain language

*(464 words, counted with the `text_stats` tool.)*

**What you have now**

Your HKD 800,000 is HKD 640,000 in a Hong Kong equity ETF and HKD 160,000 in cash. If the equity grows 4% a year and cash earns nothing, in seven years the equity is worth about HKD 842,196 and the cash is still HKD 160,000 — about HKD 1,002,196 in total. Because only the equity grew, the mix drifts from 80/20 to roughly 84/16 by the time you retire.

**Can HKD 4,000 a month last 25 years?**

Your withdrawal starts at HKD 48,000 a year and rises 2% a year, reaching HKD 77,205 in year 25. That is HKD 1,537,454 in total — about one and a half times the money you start with. The first year's withdrawal is 4.8% of the portfolio, while the portfolio is assumed to earn roughly 3% a year overall. The gap has to come out of capital.

Base case (equity +4% every year): yes. The money lasts all 25 years, with roughly HKD 90,000 left at the end.

Stress case (equity falls 20% in the first retirement year, then +4%): no. The money runs out in year 20. In that year you receive HKD 63,175 of the HKD 69,927 due, a shortfall of HKD 6,752.

**The one adjustment I modelled**

At retirement, rebalance to 60/40: sell HKD 240,879 of equity and hold it as cash. The 0.1% transfer cost is HKD 240.88, paid once. You would then hold HKD 601,318 in equity and HKD 400,638 in cash, HKD 1,001,955 in total. The withdrawal stays at HKD 4,000 a month.

What it changes: the cash covers seven full years of withdrawals, so a bad first year does not force you to sell equity at a low price. In the stress case the portfolio ends year 1 at HKD 833,692 instead of HKD 785,757.

What it costs: growth. Cash earns nothing, so the portfolio compounds more slowly.

Base case: the money now runs out in year 25. You receive HKD 54,918 of the HKD 77,205 due, a shortfall of HKD 22,287.

Stress case: the money lasts to year 21 instead of year 20, but the last year's shortfall is larger — HKD 50,953 — because it fails later, when the withdrawal is bigger.

So the adjustment is not a fix, and on these numbers I am not recommending it: it trades growth for a smaller fall early on, and it turns the one case that lasts the full 25 years into one that does not. Neither mix makes HKD 4,000 a month, rising 2% a year, safe in the stress case.

**What this means**

The withdrawal is the problem, not the mix. At 4.8% of the portfolio in year 1 and rising, it asks more of the money than these assumptions can supply over 25 years.

---

## 2. Year by year — first ten retirement years (HKD)

Each column is the **total portfolio value (cash + equity) at the end of that retirement year**, after that year's withdrawal and that year's growth. The withdrawal is taken at the **start** of the year, from cash first and then by selling equity. Figures are rounded to the nearest dollar.

| Retirement year | Withdrawal taken | Current 80/20 — base | Current 80/20 — stress | Adjusted 60/40 — base | Adjusted 60/40 — stress |
|---:|---:|---:|---:|---:|---:|
| 1 | 48,000 | 987,884 | 785,757 | 978,008 | 833,692 |
| 2 | 48,960 | 973,960 | 763,747 | 954,063 | 803,974 |
| 3 | 49,939 | 960,457 | 741,836 | 930,139 | 774,047 |
| 4 | 50,938 | 945,861 | 718,495 | 906,257 | 743,921 |
| 5 | 51,957 | 929,606 | 693,146 | 882,439 | 713,609 |
| 6 | 52,996 | 911,619 | 665,701 | 858,707 | 683,124 |
| 7 | 54,056 | 891,810 | 636,054 | 835,085 | 652,479 |
| 8 | 55,137 | 870,082 | 604,097 | 811,134 | 621,224 |
| 9 | 56,240 | 846,338 | 569,713 | 785,032 | 587,525 |
| 10 | 57,364 | 820,473 | 532,783 | 756,715 | 551,308 |

Starting points: current portfolio HKD 1,002,196 (equity 842,196 + cash 160,000); adjusted portfolio HKD 1,001,955 (equity 601,318 + cash 400,638, after the HKD 240.88 transfer cost).

In the current portfolio, cash runs out during year 4, so equity is sold from year 4 onwards. In the adjusted portfolio, cash funds withdrawals through year 7 and the first equity sale is in year 8.

### When the money runs out, within 25 years

| Case | Runs out? | Year | Received that year | Requested that year | Shortfall |
|---|---|---:|---:|---:|---:|
| Current 80/20 — base | No | — | full 25 years paid | — | 0 |
| Current 80/20 — stress | **Yes** | **20** | 63,175 | 69,927 | 6,752 |
| Adjusted 60/40 — base | **Yes** | **25** | 54,918 | 77,205 | 22,287 |
| Adjusted 60/40 — stress | **Yes** | **21** | 20,372 | 71,325 | 50,953 |

In a year where the money runs out, everything left is sold, the 0.1% cost is paid, and the net amount is the last withdrawal. The unpaid remainder is the shortfall.

---

## 3. Assumptions (all labelled)

- **A1 — Your figures.** Portfolio HKD 800,000 = HKD 640,000 Hong Kong equity ETF + HKD 160,000 HKD cash. Retirement in 7 years. Withdrawal HKD 4,000 a month = HKD 48,000 a year for 25 years. No further contributions. Your emergency fund is separate and is not used in any calculation.
- **A2 — Base case.** Equity grows 4% a year after fees; cash grows 0% a year.
- **A3 — Stress case.** The same as the base case, except the equity holding falls 20% in the first retirement year only, then grows 4% a year. **This is a scenario, not a forecast.** It is one bad path, not a prediction that it will happen.
- **A4 — Timing.** Each year's withdrawal is taken at the start of the year, from cash first and otherwise by selling equity. The 0.1% cost is charged on equity sold, so the gross sale is the shortfall divided by 0.999.
- **A5 — The adjustment.** One rebalance at retirement to 60/40, costing 0.1% of the amount moved (HKD 240.88), paid once. Nothing else about the plan changes.
- **A6 — Partial final year.** If the portfolio cannot fund a full withdrawal, everything left is sold, the cost is paid, and the rest is reported as a shortfall. Balances are not allowed to go below zero.
- **A7 — Not modelled.** Tax, platform or custody fees, bid-ask spreads, dividends, and any market movement other than the single −20% year. Returns are smooth yearly figures, not a path of monthly prices. The HKD 48,000 is treated as one withdrawal at the start of each year, not twelve monthly ones.
- **A8 — Rounding.** Calculations are carried at full precision and rounded only for display, so a figure re-added by hand may differ by a dollar or two.
- **A9 — Status.** This is a simulation. **No trades have been executed or placed.** It is not a forecast, not a guarantee, and not a promise that any outcome will be repeated.

---

## 4. The conversation you offered

You offered to talk about the monthly amount and how much loss you could accept. I would like to take that up — those two answers change the picture more than the mix does.

Two levers are available:

1. **A lower starting withdrawal.** Taking less each month slows how fast the capital is used, and the same 2% yearly rise then starts from a smaller base.
2. **A larger cash buffer.** More cash means equity is not sold in a bad year, but cash earns nothing, so the portfolio grows more slowly.

I have not assumed any answer from you on either point, and I have not picked a number for you. Tell me what monthly amount you could live with, and how large a fall in the portfolio you could sit through without changing course, and I will re-run this same simulation on your figures.

---

*Prepared as a simulation for discussion. No trades have been executed. Figures are arithmetic on your own numbers and the assumptions in section 3, not market data.*

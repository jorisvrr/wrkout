# Strain, recovery and sleep

These are **WRKOUT estimates**. They are not Fitbit, Google or Bevel scores, and the app says so wherever they appear.

They follow Bevel's model. Bevel publishes which inputs a score uses, several targets and how it behaves, but **not its weights**. Those are WRKOUT's own, so the numbers will not match Bevel exactly. In the code (`src/lib/scores.ts`) every line is marked `[Bevel]` or `[WRKOUT]`.

A missing input is left out, the score is marked partial, and without the essentials there is no score at all.

## Sleep, 0–100

| Part | Weight | Full marks at |
| --- | --- | --- |
| Time asleep | 35 | your Sleep Needed |
| Deep sleep | 15 | 13→9% (men) or 14→10% (women) of Sleep Needed from age 30 to 70, 12.5% if unknown |
| REM sleep | 15 | 20% of Sleep Needed |
| Efficiency | 15 | 92% of time in bed asleep, nothing at 65% |
| Continuity | 10 | few awakenings longer than 5 minutes |
| Heart rate dip | 10 | a clear drop below waking; 10–30% is healthy |

**Sleep Needed** = your goal + recent strain (up to 30 min) + sleep debt. Debt covers seven nights, recent ones count more, and is repaid over four days (up to 90 min a night).

## Recovery, 1–100, each morning

| Part | Weight |
| --- | --- |
| HRV | 35 |
| Sleep score | 25 |
| Resting heart rate | 20 |
| Skin temperature | 7.5 |
| Respiratory rate | 7.5 |
| Blood oxygen | 5 |

HRV and resting heart rate are compared with **your own** previous 42 days: exactly normal gives 65, and each standard deviation moves it 25 points. Needs last night's sleep, HRV and resting heart rate, plus at least 7 earlier nights.

## Strain, from 0, not capped at 100

- **Heart rate all day**: each minute counts 1 to 5 by zone. Zone 1 starts at 50% of your maximum, zone 5 at 90%.
- **Everyday movement**: 1.5 per 1,000 steps.
- **Strength**: up to 3 per working set, by effort relative to your best. Warm-ups do not count.

The total goes through a logarithm, so every next point is harder to earn; 100 equals about an hour in zone 4. Needs at least an hour of heart rate data, and your birth year or measured maximum.

## Sources

Bevel's articles *What is strain / recovery / sleep score* and *The basics* on bevel.health/blog, and help.bevel.health articles 10577409, 10577601, 11257857, 11258177 and 11258625. Zone minutes follow Edwards' method; the maximum heart rate estimate is Tanaka's (208 − 0.7 × age).

/** Personal baselines: median and spread of the owner's own recent values. Robust to single outliers, unlike a mean. */
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2 }

export type Baseline = { n: number; mid: number; low: number; high: number }
export const BASELINE_MIN_DAYS = 14

export function baseline(values: number[], minDays = BASELINE_MIN_DAYS): Baseline | null {
  if (values.length < minDays) return null
  const mid = median(values)
  const spread = Math.max(1.4826 * median(values.map((v) => Math.abs(v - mid))), Math.abs(mid) * 0.03)
  return { n: values.length, mid, low: mid - 2 * spread, high: mid + 2 * spread }
}

export function mean(xs: number[]) { return xs.reduce((a, b) => a + b, 0) / xs.length }
export function sd(xs: number[]) { if (xs.length < 2) return 0; const m = mean(xs); return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)) }

/** `accumulating` metrics (steps, calories) are still growing today, so today can only be unusually high, never low. */
export function unusual(value: number, base: Baseline | null, accumulating = false): 'high' | 'low' | null {
  if (!base) return null
  if (value > base.high) return 'high'
  if (value < base.low && !accumulating) return 'low'
  return null
}

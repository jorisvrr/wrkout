import assert from 'node:assert/strict'
import test from 'node:test'
import { baseline, unusual } from '../../src/lib/baseline'
import { longestWeeklyStreak, personalRecords, weeklyStreak, type PerformedSet } from '../../src/lib/training'

test('streak counts weeks, not days', () => {
  assert.equal(weeklyStreak(['2026-12-29', '2026-12-22', '2026-12-15'], '2026-12-30'), 3)
  assert.equal(weeklyStreak(['2026-12-28', '2026-12-29', '2026-12-30'], '2026-12-30'), 1)
})
test('a week that is still open does not break the streak, a missed week does', () => {
  assert.equal(weeklyStreak(['2026-12-21', '2026-12-14'], '2026-12-29'), 2)
  assert.equal(weeklyStreak(['2026-12-14'], '2026-12-29'), 0)
  assert.equal(weeklyStreak([], '2026-12-29'), 0)
})
test('streak runs across a year boundary', () => assert.equal(weeklyStreak(['2026-12-31', '2027-01-04'], '2027-01-05'), 2))
test('longest streak', () => assert.equal(longestWeeklyStreak(['2026-01-05', '2026-01-12', '2026-01-19', '2026-02-09']), 3))

const set = (workoutId: string, localDate: string, weightKg: number | null, reps: number, warmup = false): PerformedSet => ({ exerciseId: 'e', exercise: 'Squat', workoutId, localDate, weightKg, reps, warmup })
test('records: a first session is the starting mark, later improvements are records', () => {
  const r = personalRecords([set('a', '2026-01-01', 100, 5), set('b', '2026-01-08', 105, 3), set('c', '2026-01-15', 105, 3)])
  assert.equal(r.best.find((x) => x.kind === 'weight')!.value, 105)
  assert.deepEqual(r.broken.map((x) => [x.workoutId, x.kind]), [['b', 'weight']])
})
test('records: warm-ups never count, bodyweight counts reps, high reps give no 1RM estimate', () => {
  assert.equal(personalRecords([set('a', '2026-01-01', 200, 1, true)]).best.length, 0)
  assert.deepEqual(personalRecords([set('a', '2026-01-01', null, 12)]).best.map((x) => [x.kind, x.value]), [['reps', 12]])
  assert.deepEqual(personalRecords([set('a', '2026-01-01', 40, 20)]).best.map((x) => x.kind), ['weight'])
})
test('baseline needs two weeks, and a growing total is never called low', () => {
  const values = [8000, 9000, 8500, 7800, 9200, 8800, 8100, 8700, 9100, 8300, 8600, 8900, 8200, 8400]
  assert.equal(baseline(values.slice(1)), null)
  const b = baseline(values)
  assert.equal(unusual(15000, b, true), 'high')
  assert.equal(unusual(1200, b, true), null)
  assert.equal(unusual(1200, b), 'low')
  assert.equal(unusual(8500, b), null)
})

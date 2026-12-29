import assert from 'node:assert/strict'
import test from 'node:test'
import { deepTarget, muscularLoad, recoveryScore, sleepingAndWaking, sleepNeed, sleepScore, strainFromLoad, strainScore, zoneMinutes, type Estimate, type Night } from '../../src/lib/scores'

const value = (e: Estimate) => { assert.equal(e.status, 'ok'); return e.status === 'ok' ? e.score.value : NaN }
const near = (a: number, b: number, t = 1e-6) => assert.ok(Math.abs(a - b) < t, `${a} ≠ ${b}`)

test('Sleep Needed: debt looks back 7 nights, weighs recent nights more and is repaid over 4', () => {
  assert.equal(sleepNeed(480, Array(7).fill(480), null).minutes, 480)
  assert.equal(sleepNeed(480, [420], null).debt, 15)
  assert.ok(sleepNeed(480, [420, 480], null).debt > sleepNeed(480, [480, 420], null).debt)
  assert.equal(sleepNeed(480, [...Array(7).fill(480), 0], null).debt, 0)
  assert.equal(sleepNeed(480, [null, null], null).debt, 0)
  assert.equal(sleepNeed(480, [], 50).strain, 15)
})
test('deep sleep target follows Bevel’s published range', () => {
  near(deepTarget(30, 'male'), 0.13); near(deepTarget(75, 'male'), 0.09)
  near(deepTarget(25, 'female'), 0.14); near(deepTarget(70, 'female'), 0.1)
  near(deepTarget(null, null), 0.125)
})

const good: Night = { asleep: 480, period: 510, deep: 75, rem: 110, longAwakenings: 0, sleepingHr: 50, wakingHr: 70 }
const need = sleepNeed(480, [], null)
test('sleep score: full marks for a night that meets every target, less for a short one', () => {
  assert.equal(value(sleepScore(good, need, null, null)), 100)
  assert.ok(value(sleepScore({ ...good, asleep: 300, period: 330, deep: 40, rem: 50 }, need, null, null)) < 75)
  assert.equal(sleepScore(null, need, null, null).status, 'unavailable')
})
test('sleep score leaves missing stages out instead of scoring them as zero', () => {
  const e = sleepScore({ ...good, deep: null, rem: null, longAwakenings: null }, need, null, null)
  assert.equal(value(e), 100)
  assert.equal(e.status === 'ok' && e.score.partial, true)
})

const hist = { hrv: [50, 55, 60, 52, 58, 54, 56], rhr: [52, 53, 54, 52, 53, 54, 53], respiratory: [14, 14.2, 13.9, 14.1, 14, 14.1, 13.9] }
const morning = { hrv: 55, rhr: 53, temperatureDelta: 0.1, temperatureSd: 0.3, respiratory: 14, spo2: 97 }
const slept = sleepScore(good, need, null, null)
test('recovery: moves the right way with HRV, resting heart rate and temperature', () => {
  const base = value(recoveryScore(morning, hist, slept))
  assert.ok(base > 70 && base < 90, String(base))
  assert.ok(value(recoveryScore({ ...morning, hrv: 35 }, hist, slept)) < base)
  assert.ok(value(recoveryScore({ ...morning, rhr: 60 }, hist, slept)) < base)
  assert.ok(value(recoveryScore({ ...morning, temperatureDelta: 1.5 }, hist, slept)) < base)
  const worst = value(recoveryScore({ hrv: 5, rhr: 100, temperatureDelta: 4, temperatureSd: 0.3, respiratory: 25, spo2: 80 }, hist, sleepScore({ ...good, asleep: 30, deep: 0, rem: 0, period: 400, longAwakenings: 9, wakingHr: 50 }, need, null, null)))
  assert.ok(worst >= 1 && worst < 10)
})
test('recovery is withheld without sleep, HRV or a baseline', () => {
  assert.equal(recoveryScore({ ...morning, hrv: null }, hist, slept).status, 'unavailable')
  assert.equal(recoveryScore(morning, hist, { status: 'unavailable', reason: '' }).status, 'unavailable')
  const early = recoveryScore(morning, { ...hist, hrv: hist.hrv.slice(0, 4) }, slept)
  assert.equal(early.status === 'unavailable' && early.reason, 'Calibrating, 4 of 7 nights')
})

test('zones start at 50% of maximum and step by 10%', () => assert.deepEqual(zoneMinutes([0, 99, 100, 119, 120, 140, 160, 180, 200, 210], 200), [2, 1, 1, 1, 3]))
test('strain is logarithmic, reaches 100 on a hard day and is not capped', () => {
  near(strainFromLoad(0), 0); near(strainFromLoad(240), 100)
  assert.ok(strainFromLoad(480) > 100)
  assert.ok(strainFromLoad(100) - strainFromLoad(50) > strainFromLoad(200) - strainFromLoad(150))
})
test('strain counts strength sets that barely raise the heart rate', () => {
  const bpm = Array<number>(900).fill(65)
  const base = { bpm, hrMax: 190, steps: 6000, sets: [] }
  const sets = Array.from({ length: 15 }, () => ({ exerciseId: 'e', reps: 8, weightKg: 80, warmup: false, bestE1rm: 105 }))
  assert.ok(value(strainScore({ ...base, sets })) > value(strainScore(base)) + 15)
  assert.equal(muscularLoad(sets.map((s) => ({ ...s, warmup: true }))), 0)
})
test('strain says what is missing rather than guessing', () => {
  assert.equal(strainScore({ bpm: null, hrMax: 190, steps: 9000, sets: [] }).status, 'unavailable')
  const e = strainScore({ bpm: Array(900).fill(65), hrMax: null, steps: 1, sets: [] })
  assert.match(e.status === 'unavailable' ? e.reason : '', /birth year/)
})
test('waking heart rate leaves out exercise minutes', () => {
  const bpm = [...Array(120).fill(50), ...Array(120).fill(70), ...Array(60).fill(160)]
  assert.deepEqual(sleepingAndWaking(bpm, [0, 120], 190), { sleepingHr: 50, wakingHr: 70 })
  assert.deepEqual(sleepingAndWaking(null, [0, 1], 190), { sleepingHr: null, wakingHr: null })
})

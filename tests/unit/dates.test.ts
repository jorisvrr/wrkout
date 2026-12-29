import assert from 'node:assert/strict'
import test from 'node:test'
import { addDays, addMonths, endOfMonth, isDay, localParts, startOfDayInstant, startOfWeek, today, weekday } from '../../src/lib/dates'

test('calendar arithmetic crosses months, years and leap days', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2028-02-28', 1), '2028-02-29')
  assert.equal(endOfMonth('2026-02-10'), '2026-02-28')
  assert.equal(endOfMonth('2028-02-10'), '2028-02-29')
  assert.equal(addMonths('2026-01-31', 1), '2026-02-01')
  assert.equal(isDay('2026-02-30'), false)
})
test('weeks start on Monday', () => {
  assert.equal(weekday('2026-12-28'), 0)
  assert.equal(startOfWeek('2027-01-03'), '2026-12-28')
})
test('today follows the configured timezone, not the server clock', () => {
  const at = new Date('2026-12-29T23:30:00Z')
  assert.equal(today('Europe/Amsterdam', at), '2026-12-30')
  assert.equal(today('America/New_York', at), '2026-12-29')
})
test('a day starts at local midnight, also around daylight saving', () => {
  const tz = 'Europe/Amsterdam'
  assert.equal(startOfDayInstant('2026-12-29', tz).toISOString(), '2026-12-28T23:00:00.000Z')
  assert.equal(startOfDayInstant('2026-07-01', tz).toISOString(), '2026-06-30T22:00:00.000Z')
  const hours = (d: string) => (startOfDayInstant(addDays(d, 1), tz).getTime() - startOfDayInstant(d, tz).getTime()) / 3_600_000
  assert.equal(hours('2026-03-29'), 23)
  assert.equal(hours('2026-10-25'), 25)
  assert.equal(localParts(startOfDayInstant('2026-10-25', tz), tz).hour, 0)
})

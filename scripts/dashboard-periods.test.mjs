import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { subDays, subMonths, subYears, startOfYear, startOfDay, parseISO, isWithinInterval } from 'date-fns';

// Exercise the actual dashboard helpers with the real date library.
const source = readFileSync(new URL('../src/pages/Dashboard.jsx', import.meta.url), 'utf8');
const helpers = source.slice(source.indexOf('function getAusFY('), source.indexOf('// When a quote'));
const { getDateRange, getPreviousPeriod, inRange } = vm.runInNewContext(
  `${helpers}\n({ getDateRange, getPreviousPeriod, inRange })`,
  { Date, subDays, subMonths, subYears, startOfYear, startOfDay, parseISO, isWithinInterval },
);
const date = (year, month, day, hour = 0, minute = 0) => new Date(year, month - 1, day, hour, minute);
const same = (actual, expected) => assert.equal(actual.getTime(), expected.getTime());

test('Today includes local midnight through now and compares the same cutoff last year', () => {
  const now = date(2026, 11, 10, 11, 15);
  const current = getDateRange('today', now);
  const previous = getPreviousPeriod('today', now);
  same(current.start, date(2026, 11, 10));
  same(current.end, now);
  same(previous.start, date(2025, 11, 10));
  same(previous.end, date(2025, 11, 10, 11, 15));
  for (const range of [current, previous]) {
    assert.equal(inRange(range.start.toISOString(), range), true);
    assert.equal(inRange(range.end.toISOString(), range), true);
    assert.equal(inRange(new Date(range.start.getTime() - 1).toISOString(), range), false);
    assert.equal(inRange(new Date(range.end.getTime() + 1).toISOString(), range), false);
  }
  const rollover = getDateRange('today', date(2027, 1, 1));
  same(rollover.start, date(2027, 1, 1));
  same(getPreviousPeriod('today', date(2027, 1, 1)).start, date(2026, 1, 1));
});

test('financial year to date excludes the rest of last year from revenue and win counts', () => {
  const now = date(2026, 11, 10, 9, 30);
  const current = getDateRange('thisfy', now);
  const previous = getPreviousPeriod('thisfy', now);
  same(current.start, date(2026, 7, 1));
  same(current.end, now);
  same(previous.start, date(2025, 7, 1));
  same(previous.end, date(2025, 11, 10, 9, 30));
  const quotes = [
    { at: date(2025, 7, 1), value: 100 },
    { at: date(2025, 11, 10, 9, 30), value: 200 },
    { at: date(2025, 11, 10, 9, 31), value: 400 },
    { at: date(2026, 6, 30), value: 800 },
    { at: date(2026, 7, 1), value: 150 },
    { at: now, value: 300 },
    { at: date(2026, 11, 11), value: 1600 },
  ];
  const accepted = range => quotes.filter(q => inRange(q.at.toISOString(), range));
  assert.equal(accepted(previous).length, 2);
  assert.equal(accepted(current).length, 2);
  const sum = range => accepted(range).reduce((total, q) => total + q.value, 0);
  assert.equal((sum(current) - sum(previous)) / sum(previous) * 100, 50);
});

test('financial year rollover and leap day keep matching calendar cutoffs', () => {
  for (const [now, start, previousEnd] of [
    [date(2026, 7, 1), date(2026, 7, 1), date(2025, 7, 1)],
    [date(2026, 6, 30, 23, 59), date(2025, 7, 1), date(2025, 6, 30, 23, 59)],
    [date(2024, 2, 29, 12), date(2023, 7, 1), date(2023, 2, 28, 12)],
  ]) {
    same(getDateRange('thisfy', now).start, start);
    same(getDateRange('thisfy', now).end, now);
    same(getPreviousPeriod('thisfy', now).end, previousEnd);
  }
});

test('completed financial and calendar years remain full-year comparisons', () => {
  const now = date(2026, 11, 10);
  const completed = getDateRange('prevfy', now);
  const prior = getPreviousPeriod('prevfy', now);
  same(completed.start, date(2025, 7, 1));
  same(completed.end, new Date(2026, 5, 30, 23, 59, 59));
  same(prior.start, date(2024, 7, 1));
  same(prior.end, new Date(2025, 5, 30, 23, 59, 59));
  same(getDateRange('yr2025', now).end, new Date(2025, 11, 31, 23, 59, 59));
  same(getPreviousPeriod('yr2025', now).end, new Date(2024, 11, 31, 23, 59, 59));
});

test('rolling and calendar year-to-date periods retain their existing cutoffs', () => {
  const now = date(2026, 11, 10, 9, 30);
  for (const key of ['30d', '90d', '6m', 'ytd']) {
    same(getDateRange(key, now).end, now);
    same(getPreviousPeriod(key, now).end, date(2025, 11, 10, 9, 30));
  }
});

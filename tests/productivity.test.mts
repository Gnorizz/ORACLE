import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeElapsedMs,
  computeRemainingMs,
  convertUnitValue,
  evaluateArithmeticExpression,
  formatClockMs,
  getLocalDateKey,
  isTaskOverdueLocal,
  isTaskTodayLocal,
  isTaskUpcomingLocal,
  isValidIsoDateKey,
} from '../src/utils/productivity';

test('Safe calculator evaluates arithmetic, precedence, decimals, unary operators, and parentheses', () => {
  assert.equal(evaluateArithmeticExpression('2 + 3 * 4').value, 14);
  assert.equal(evaluateArithmeticExpression('(2 + 3) * 4').value, 20);
  assert.equal(evaluateArithmeticExpression('0.1 + 0.2').value, 0.3);
  assert.equal(evaluateArithmeticExpression('-5 + 12').value, 7);
  assert.equal(evaluateArithmeticExpression('100 ÷ 4 × 3 − 5').value, 70);
  assert.equal(evaluateArithmeticExpression('17 % 5').value, 2);
});

test('Safe calculator rejects divide-by-zero, malformed input, and arbitrary code strings', () => {
  const divZero = evaluateArithmeticExpression('10 / 0');
  assert.equal(divZero.ok, false);
  assert.match(divZero.error ?? '', /zero/i);

  const codeInjection = evaluateArithmeticExpression('process.exit(1)');
  assert.equal(codeInjection.ok, false);

  const fnAttempt = evaluateArithmeticExpression('Math.random()');
  assert.equal(fnAttempt.ok, false);

  const unclosed = evaluateArithmeticExpression('(2 + 3');
  assert.equal(unclosed.ok, false);
  assert.match(unclosed.error ?? '', /parenthesis/i);

  const empty = evaluateArithmeticExpression('   ');
  assert.equal(empty.ok, false);
});

test('Unit converter handles length, weight, temperature, time, and invalid units', () => {
  assert.equal(convertUnitValue('length', 1, 'km', 'm'), 1000);
  assert.equal(convertUnitValue('length', 1, 'ft', 'in'), 12);
  assert.equal(convertUnitValue('weight', 1, 'kg', 'g'), 1000);
  assert.equal(convertUnitValue('weight', 1, 'lb', 'oz'), 16);
  assert.equal(convertUnitValue('temperature', 0, 'c', 'f'), 32);
  assert.equal(convertUnitValue('temperature', 212, 'f', 'c'), 100);
  assert.equal(convertUnitValue('temperature', 0, 'c', 'k'), 273.15);
  assert.equal(convertUnitValue('time', 2, 'hr', 'min'), 120);
  assert.equal(convertUnitValue('time', 1, 'day', 's'), 86400);
  assert.equal(convertUnitValue('length', 5, 'm', 'm'), 5);
  assert.equal(convertUnitValue('length', 5, 'm', 'nonexistent'), null);
  assert.equal(convertUnitValue('length', Number.NaN, 'm', 'km'), null);
});

test('Drift-free wall-clock timer helpers and clock formatting are accurate', () => {
  assert.equal(computeRemainingMs(10_000, 5_000, 7_500), 2_500);
  assert.equal(computeRemainingMs(10_000, 5_000, 12_000), 0);
  assert.equal(computeRemainingMs(null, 4_200, 12_000), 4_200);

  assert.equal(computeElapsedMs(1_000, 2_000, 4_500), 5_500);
  assert.equal(computeElapsedMs(null, 3_000, 9_000), 3_000);

  assert.equal(formatClockMs(0), '00:00');
  assert.equal(formatClockMs(65_000), '01:05');
  assert.equal(formatClockMs(3_661_000), '01:01:01');
  assert.equal(formatClockMs(12_340, true), '00:12.34');
});

test('Timezone-safe local task date helpers classify overdue, today, and upcoming correctly', () => {
  const now = new Date(2026, 11, 20, 23, 55, 0); // Dec 20, 2026 late evening local time
  assert.equal(getLocalDateKey(now), '2026-12-20');
  assert.equal(isValidIsoDateKey('2026-12-20'), true);
  assert.equal(isValidIsoDateKey('2026-02-29'), false);

  assert.equal(isTaskOverdueLocal('2026-12-19', false, now), true);
  assert.equal(isTaskOverdueLocal('2026-12-19', true, now), false);
  assert.equal(isTaskOverdueLocal('2026-12-20', false, now), false);
  assert.equal(isTaskTodayLocal('2026-12-20', now), true);
  assert.equal(isTaskUpcomingLocal('2026-12-21', false, now), true);
  assert.equal(isTaskUpcomingLocal('2026-12-21', true, now), false);
});

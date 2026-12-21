/**
 * Pure, safe Phase 4 Workspace productivity helpers:
 * - Timezone-safe local date comparison helpers for tasks
 * - Wall-clock drift-free timer calculations
 * - Safe recursive-descent arithmetic calculator (no eval / Function)
 * - Exact unit converter for length, weight, temperature, and time
 */

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidIsoDateKey(value: string | null | undefined): value is string {
  if (!value || typeof value !== 'string') return false;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(y, m - 1, d);
  return check.getFullYear() === y && check.getMonth() === m - 1 && check.getDate() === d;
}

export function isTaskOverdueLocal(dueDate: string | null, completed: boolean, now: Date = new Date()): boolean {
  if (completed || !isValidIsoDateKey(dueDate)) return false;
  return dueDate < getLocalDateKey(now);
}

export function isTaskTodayLocal(dueDate: string | null, now: Date = new Date()): boolean {
  if (!isValidIsoDateKey(dueDate)) return false;
  return dueDate === getLocalDateKey(now);
}

export function isTaskUpcomingLocal(dueDate: string | null, completed: boolean, now: Date = new Date()): boolean {
  if (completed || !isValidIsoDateKey(dueDate)) return false;
  return dueDate > getLocalDateKey(now);
}

export function computeRemainingMs(endAtMs: number | null, pausedRemainingMs: number, nowMs: number = Date.now()): number {
  if (endAtMs === null) return Math.max(0, Math.round(pausedRemainingMs));
  return Math.max(0, Math.round(endAtMs - nowMs));
}

export function computeElapsedMs(startedAtMs: number | null, accumulatedMs: number, nowMs: number = Date.now()): number {
  if (startedAtMs === null) return Math.max(0, Math.round(accumulatedMs));
  return Math.max(0, Math.round(accumulatedMs + Math.max(0, nowMs - startedAtMs)));
}

export function formatClockMs(ms: number, showCentiseconds = false): string {
  const safe = Math.max(0, Math.floor(ms));
  const totalSeconds = Math.floor(safe / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const base =
    hours > 0
      ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
      : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  if (!showCentiseconds) return base;
  const cs = Math.floor((safe % 1000) / 10);
  return `${base}.${String(cs).padStart(2, '0')}`;
}

// =========================================================================
// SAFE RECURSIVE-DESCENT ARITHMETIC CALCULATOR (Zero eval / Zero Function)
// =========================================================================

type CalcToken =
  | { type: 'num'; value: number }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '%' }
  | { type: 'paren'; value: '(' | ')' };

export interface CalculationResult {
  ok: boolean;
  value: number | null;
  formatted: string;
  error: string | null;
}

function tokenizeExpression(input: string): CalcToken[] {
  const tokens: CalcToken[] = [];
  let i = 0;
  const s = input.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let raw = '';
      let dots = 0;
      while (i < s.length && ((s[i] >= '0' && s[i] <= '9') || s[i] === '.')) {
        if (s[i] === '.') dots += 1;
        if (dots > 1) throw new Error('Invalid decimal number.');
        raw += s[i];
        i += 1;
      }
      if (raw === '.') throw new Error('Standalone decimal point is invalid.');
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) throw new Error('Number is out of range.');
      tokens.push({ type: 'num', value: parsed });
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '%') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i += 1;
      continue;
    }
    throw new Error(`Unsupported character "${ch}".`);
  }
  return tokens;
}

export function evaluateArithmeticExpression(expression: string): CalculationResult {
  const trimmed = expression.trim();
  if (!trimmed) {
    return { ok: false, value: null, formatted: '', error: 'Enter an expression to calculate.' };
  }
  if (trimmed.length > 160) {
    return { ok: false, value: null, formatted: '', error: 'Expression is too long (max 160 characters).' };
  }

  let tokens: CalcToken[];
  try {
    tokens = tokenizeExpression(trimmed);
  } catch (err) {
    return { ok: false, value: null, formatted: '', error: err instanceof Error ? err.message : 'Invalid expression.' };
  }

  if (tokens.length === 0) {
    return { ok: false, value: null, formatted: '', error: 'Enter an expression to calculate.' };
  }

  let pos = 0;
  let depth = 0;
  const MAX_DEPTH = 32;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpression = (): number => {
    let left = parseTerm();
    while (pos < tokens.length) {
      const tok = peek();
      if (tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        consume();
        const right = parseTerm();
        left = tok.value === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseUnary();
    while (pos < tokens.length) {
      const tok = peek();
      if (tok.type === 'op' && (tok.value === '*' || tok.value === '/' || tok.value === '%')) {
        consume();
        const right = parseUnary();
        if ((tok.value === '/' || tok.value === '%') && right === 0) {
          throw new Error('Cannot divide by zero.');
        }
        if (tok.value === '*') left *= right;
        else if (tok.value === '/') left /= right;
        else left %= right;
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): number => {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression.');
    if (tok.type === 'op' && tok.value === '-') {
      consume();
      return -parseUnary();
    }
    if (tok.type === 'op' && tok.value === '+') {
      consume();
      return parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression.');
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'paren' && tok.value === '(') {
      depth += 1;
      if (depth > MAX_DEPTH) throw new Error('Parentheses nested too deeply.');
      consume();
      const val = parseExpression();
      const close = peek();
      if (!close || close.type !== 'paren' || close.value !== ')') {
        throw new Error('Missing closing parenthesis.');
      }
      consume();
      depth -= 1;
      return val;
    }
    throw new Error('Unexpected token in expression.');
  };

  try {
    const result = parseExpression();
    if (pos < tokens.length) {
      throw new Error('Unexpected trailing characters.');
    }
    if (!Number.isFinite(result)) {
      throw new Error('Result is out of numeric range.');
    }
    // Round floating-point noise like 0.1 + 0.2 = 0.30000000000000004
    const normalized = Math.abs(result) < 1e-12 ? 0 : Number(result.toPrecision(12));
    return {
      ok: true,
      value: normalized,
      formatted: String(normalized),
      error: null,
    };
  } catch (err) {
    return {
      ok: false,
      value: null,
      formatted: '',
      error: err instanceof Error ? err.message : 'Invalid expression.',
    };
  }
}

// =========================================================================
// UNIT CONVERTER (Length, Weight, Temperature, Time)
// =========================================================================

export type UnitCategory = 'length' | 'weight' | 'temperature' | 'time';

export interface UnitDefinition {
  id: string;
  label: string;
  symbol: string;
}

export const UNIT_CATEGORIES: Record<UnitCategory, { label: string; units: UnitDefinition[] }> = {
  length: {
    label: 'Length',
    units: [
      { id: 'mm', label: 'Millimetres', symbol: 'mm' },
      { id: 'cm', label: 'Centimetres', symbol: 'cm' },
      { id: 'm', label: 'Metres', symbol: 'm' },
      { id: 'km', label: 'Kilometres', symbol: 'km' },
      { id: 'in', label: 'Inches', symbol: 'in' },
      { id: 'ft', label: 'Feet', symbol: 'ft' },
      { id: 'yd', label: 'Yards', symbol: 'yd' },
      { id: 'mi', label: 'Miles', symbol: 'mi' },
    ],
  },
  weight: {
    label: 'Weight',
    units: [
      { id: 'mg', label: 'Milligrams', symbol: 'mg' },
      { id: 'g', label: 'Grams', symbol: 'g' },
      { id: 'kg', label: 'Kilograms', symbol: 'kg' },
      { id: 't', label: 'Metric tonnes', symbol: 't' },
      { id: 'oz', label: 'Ounces', symbol: 'oz' },
      { id: 'lb', label: 'Pounds', symbol: 'lb' },
    ],
  },
  temperature: {
    label: 'Temperature',
    units: [
      { id: 'c', label: 'Celsius', symbol: '°C' },
      { id: 'f', label: 'Fahrenheit', symbol: '°F' },
      { id: 'k', label: 'Kelvin', symbol: 'K' },
    ],
  },
  time: {
    label: 'Time',
    units: [
      { id: 'ms', label: 'Milliseconds', symbol: 'ms' },
      { id: 's', label: 'Seconds', symbol: 's' },
      { id: 'min', label: 'Minutes', symbol: 'min' },
      { id: 'hr', label: 'Hours', symbol: 'hr' },
      { id: 'day', label: 'Days', symbol: 'd' },
      { id: 'wk', label: 'Weeks', symbol: 'wk' },
    ],
  },
};

const LENGTH_TO_METERS: Record<string, number> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  km: 1000,
  in: 0.0254,
  ft: 0.3048,
  yd: 0.9144,
  mi: 1609.344,
};

const WEIGHT_TO_GRAMS: Record<string, number> = {
  mg: 0.001,
  g: 1,
  kg: 1000,
  t: 1_000_000,
  oz: 28.349523125,
  lb: 453.59237,
};

const TIME_TO_SECONDS: Record<string, number> = {
  ms: 0.001,
  s: 1,
  min: 60,
  hr: 3600,
  day: 86400,
  wk: 604800,
};

export function convertUnitValue(
  category: UnitCategory,
  value: number,
  fromUnit: string,
  toUnit: string
): number | null {
  if (!Number.isFinite(value)) return null;
  if (fromUnit === toUnit) return value;

  if (category === 'temperature') {
    let celsius: number;
    if (fromUnit === 'c') celsius = value;
    else if (fromUnit === 'f') celsius = (value - 32) * (5 / 9);
    else if (fromUnit === 'k') celsius = value - 273.15;
    else return null;

    if (toUnit === 'c') return Number(celsius.toPrecision(10));
    if (toUnit === 'f') return Number((celsius * (9 / 5) + 32).toPrecision(10));
    if (toUnit === 'k') return Number((celsius + 273.15).toPrecision(10));
    return null;
  }

  const table =
    category === 'length'
      ? LENGTH_TO_METERS
      : category === 'weight'
        ? WEIGHT_TO_GRAMS
        : TIME_TO_SECONDS;

  const fromFactor = table[fromUnit];
  const toFactor = table[toUnit];
  if (!fromFactor || !toFactor) return null;
  const converted = (value * fromFactor) / toFactor;
  if (!Number.isFinite(converted)) return null;
  return Number(converted.toPrecision(10));
}

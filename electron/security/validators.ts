import path from 'node:path';
import type {
  ActivityCategory,
  AIProviderId,
  NavRouteId,
  QuickActionId,
  TaskPriority,
} from '../../src/types/oracle';

export const ALLOWED_QUICK_ACTIONS = new Set<QuickActionId>([
  'open-task-manager',
  'open-downloads',
  'open-windows-settings',
  'open-device-manager',
]);

export const ALLOWED_ROUTES = new Set<NavRouteId>([
  'overview',
  'applications',
  'storage',
  'processes',
  'network',
  'files',
  'startup',
  'system',
  'workspace',
  'oracle-ai',
  'settings',
]);

const ALLOWED_PRIORITIES = new Set<TaskPriority>(['low', 'normal', 'high']);
const ALLOWED_CATEGORIES = new Set<ActivityCategory>(['system', 'workspace', 'ai', 'settings', 'action']);
const ALLOWED_PROVIDERS = new Set<AIProviderId>(['none', 'gemini', 'local']);

export function assertNonEmptyString(value: unknown, field: string, maxLength = 2000): string {
  if (typeof value !== 'string') throw new Error(`Invalid ${field}: expected string`);
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new Error(`Invalid ${field}: cannot be empty`);
  if (trimmed.length > maxLength) throw new Error(`Invalid ${field}: exceeds maximum length`);
  return trimmed;
}

export function assertBoundedString(value: unknown, field: string, maxLength = 20000): string {
  if (typeof value !== 'string') throw new Error(`Invalid ${field}: expected string`);
  if (value.length > maxLength) throw new Error(`Invalid ${field}: exceeds maximum length`);
  return value;
}

export function assertId(value: unknown, field = 'id'): string {
  const str = assertNonEmptyString(value, field, 128);
  if (!/^[a-zA-Z0-9_-]+$/.test(str)) {
    throw new Error(`Invalid ${field} format`);
  }
  return str;
}

export function assertQuickAction(value: unknown): QuickActionId {
  if (typeof value !== 'string' || !ALLOWED_QUICK_ACTIONS.has(value as QuickActionId)) {
    throw new Error('Quick action is not on the approved allowlist');
  }
  return value as QuickActionId;
}

export function assertTaskPriority(value: unknown): TaskPriority {
  if (typeof value !== 'string' || !ALLOWED_PRIORITIES.has(value as TaskPriority)) {
    throw new Error('Invalid task priority');
  }
  return value as TaskPriority;
}

export function assertActivityCategory(value: unknown): ActivityCategory {
  if (typeof value !== 'string' || !ALLOWED_CATEGORIES.has(value as ActivityCategory)) {
    throw new Error('Invalid activity category');
  }
  return value as ActivityCategory;
}

export function assertAIProvider(value: unknown): AIProviderId {
  if (typeof value !== 'string' || !ALLOWED_PROVIDERS.has(value as AIProviderId)) {
    throw new Error('Invalid AI provider');
  }
  return value as AIProviderId;
}

export function assertSafeExternalUrl(rawUrl: unknown): string {
  const value = assertNonEmptyString(rawUrl, 'url', 2048);
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Blocked unsafe URL protocol');
  }
  return parsed.toString();
}

export function assertContainedPath(candidate: string, allowedBaseDir: string): string {
  const base = path.resolve(allowedBaseDir);
  const resolved = path.resolve(base, candidate);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error('Access outside approved directory boundary is denied');
  }
  return resolved;
}

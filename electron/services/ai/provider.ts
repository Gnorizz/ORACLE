import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { redactSecrets } from '../../security/redact.js';
import type {
  ActionResult,
  AiConnectionTestResult,
  AiDispatchRequest,
  AiDispatchResult,
  AiModelCatalogResult,
  AIProviderId,
  AiRequestErrorCode,
  AiStreamEvent,
  ConversationMessage,
} from '../../../src/types/oracle';

const SECRET_FILE_NAME = 'ai-key.enc';

const DEFAULT_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.5-flash-lite',
];

const DEFAULT_TIMEOUT_MS = 45_000;
const TEST_TIMEOUT_MS = 12_000;

export interface SafeStorageAdapter {
  isEncryptionAvailable: () => boolean;
  encryptString: (plainText: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
}

function getDefaultSafeStorage(): SafeStorageAdapter | null {
  try {
    if (!process.versions?.electron) return null;
    const req = createRequire(import.meta.url);
    const electronMod = req('electron') as { safeStorage?: SafeStorageAdapter };
    return electronMod.safeStorage ?? null;
  } catch {
    return null;
  }
}

export class AISecretStore {
  private readonly secretPath: string;
  private readonly storageOverride?: SafeStorageAdapter;

  constructor(userDataDir: string, safeStorageAdapter?: SafeStorageAdapter) {
    const secureDir = path.join(userDataDir, 'secure');
    fs.mkdirSync(secureDir, { recursive: true });
    this.secretPath = path.join(secureDir, SECRET_FILE_NAME);
    this.storageOverride = safeStorageAdapter;
  }

  private getStorage(): SafeStorageAdapter | null {
    return this.storageOverride ?? getDefaultSafeStorage();
  }

  hasKey(): boolean {
    try {
      const stat = fs.statSync(this.secretPath);
      return stat.isFile() && stat.size > 0;
    } catch {
      return false;
    }
  }

  saveKey(apiKey: string): void {
    const storage = this.getStorage();
    if (!storage || !storage.isEncryptionAvailable()) {
      throw new Error('OS credential encryption is unavailable on this system');
    }
    const encrypted = storage.encryptString(apiKey.trim());
    const tempPath = `${this.secretPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(tempPath, encrypted, { mode: 0o600 });
      fs.renameSync(tempPath, this.secretPath);
    } catch (err) {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // Ignore cleanup failure
      }
      throw err;
    }
  }

  readKey(): string | null {
    const storage = this.getStorage();
    if (!this.hasKey() || !storage || !storage.isEncryptionAvailable()) {
      return null;
    }
    try {
      const buffer = fs.readFileSync(this.secretPath);
      return storage.decryptString(buffer);
    } catch {
      return null;
    }
  }

  clearKey(): void {
    if (fs.existsSync(this.secretPath)) {
      fs.unlinkSync(this.secretPath);
    }
  }
}

export function isLoopbackEndpoint(rawEndpoint: string): boolean {
  if (!rawEndpoint.trim()) return true;
  try {
    const parsed = new URL(rawEndpoint.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export interface ChatTurnInput {
  role: 'user' | 'model';
  content: string;
}

export function buildBoundedConversationContext(
  messages: ConversationMessage[],
  maxMessages = 14,
  maxTotalChars = 16_000
): ChatTurnInput[] {
  const filtered = messages.filter(
    (m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim().length > 0
  );
  const tail = filtered.slice(-Math.max(1, maxMessages));
  const selected: ChatTurnInput[] = [];
  let charBudget = maxTotalChars;

  for (let i = tail.length - 1; i >= 0; i--) {
    const msg = tail[i];
    const trimmed = msg.content.trim().slice(0, 6000);
    if (selected.length > 0 && trimmed.length > charBudget) {
      break;
    }
    charBudget -= trimmed.length;
    selected.unshift({
      role: msg.role === 'assistant' ? 'model' : 'user',
      content: trimmed,
    });
  }
  return selected;
}

export function classifyAiError(err: unknown): { code: AiRequestErrorCode; message: string; retryable: boolean } {
  if (err instanceof Error && err.name === 'AbortError') {
    return { code: 'ABORTED', message: 'Request cancelled.', retryable: false };
  }
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (lower.includes('401') || lower.includes('403') || lower.includes('api key') || lower.includes('unauthenticated') || lower.includes('permission')) {
    return {
      code: 'AUTH_ERROR',
      message: 'Authentication failed. Check that your API key is valid and active in Settings > AI.',
      retryable: false,
    };
  }
  if (lower.includes('429') || lower.includes('rate limit') || lower.includes('quota') || lower.includes('resource_exhausted')) {
    return {
      code: 'RATE_LIMITED',
      message: 'Provider rate limit or quota reached. Please wait briefly before trying again.',
      retryable: true,
    };
  }
  if (lower.includes('model') && (lower.includes('not found') || lower.includes('404') || lower.includes('pull'))) {
    return {
      code: 'MODEL_UNAVAILABLE',
      message: `Selected model is unavailable or not installed on the provider (${redactSecrets(msg, 200)}).`,
      retryable: false,
    };
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('etimedout')) {
    return {
      code: 'TIMEOUT',
      message: 'AI provider request timed out before a response finished.',
      retryable: true,
    };
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('502')) {
    return {
      code: 'NETWORK_ERROR',
      message: 'AI provider service is temporarily unavailable.',
      retryable: true,
    };
  }
  if (
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('fetch failed') ||
    lower.includes('network')
  ) {
    return {
      code: 'NETWORK_ERROR',
      message: 'Could not reach the configured AI endpoint. Verify connectivity or ensure Ollama is running.',
      retryable: false,
    };
  }
  return {
    code: 'NETWORK_ERROR',
    message: redactSecrets(msg, 320) || 'AI provider request failed.',
    retryable: false,
  };
}

function buildOracleSystemPrompt(systemContext?: { moduleRoute: string; summaryText: string } | null): string {
  const base = [
    'You are ORACLE, a careful, privacy-focused Windows desktop command-centre assistant.',
    'Rules:',
    '1. Never invent live CPU, RAM, disk, process, network, or event values. If telemetry or context is missing, explicitly state that you do not have sufficient information.',
    '2. Never claim you executed system commands directly; ORACLE strictly routes system actions through approved Action Registry previews.',
    '3. Separate clearly observed facts from plausible hypotheses and reversible recommendations.',
    '4. Be concise, practical, and technically accurate for Windows 11 desktop administration.',
  ].join('\n');

  if (!systemContext || !systemContext.summaryText.trim()) {
    return base;
  }

  return `${base}\n\nUser-approved context from module "${systemContext.moduleRoute}":\n${systemContext.summaryText.trim().slice(0, 5000)}`;
}

async function runWithTimeoutAndAbort<T>(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number,
  runner: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('Request timed out'));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason ?? new Error('Aborted'));
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    return await runner(controller.signal);
  } catch (err) {
    if (timedOut) {
      throw new Error('Request timed out');
    }
    if (externalSignal?.aborted) {
      throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export interface AIProviderServiceOptions {
  secretStore: {
    hasKey: () => boolean;
    readKey: () => string | null;
  };
  getSettings: () => {
    provider: AIProviderId;
    model: string;
    localEndpoint: string;
    localOnlyMode: boolean;
  };
  getConversationMessages?: (conversationId: string) => ConversationMessage[];
  emitStreamEvent?: (event: AiStreamEvent) => void;
  fetchImpl?: typeof fetch;
}

export class AIProviderService {
  private readonly secretStore: AIProviderServiceOptions['secretStore'];
  private readonly getSettings: AIProviderServiceOptions['getSettings'];
  private readonly getConversationMessages?: AIProviderServiceOptions['getConversationMessages'];
  private readonly emitStreamEvent?: AIProviderServiceOptions['emitStreamEvent'];
  private readonly fetchImpl: typeof fetch;
  private readonly activeRequests = new Map<string, AbortController>();
  private shuttingDown = false;

  constructor(options: AIProviderServiceOptions) {
    this.secretStore = options.secretStore;
    this.getSettings = options.getSettings;
    this.getConversationMessages = options.getConversationMessages;
    this.emitStreamEvent = options.emitStreamEvent;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  beginShutdown(): void {
    this.shuttingDown = true;
    for (const [, controller] of this.activeRequests) {
      controller.abort(new Error('Shutdown in progress'));
    }
    this.activeRequests.clear();
  }

  abortRequest(requestId: string): ActionResult {
    const controller = this.activeRequests.get(requestId);
    if (!controller) {
      return { ok: false, code: 'NOT_FOUND', message: 'No active AI request matches this identifier.' };
    }
    controller.abort(new Error('Cancelled by user'));
    this.activeRequests.delete(requestId);
    return { ok: true, code: 'ABORTED', message: 'AI request cancelled.' };
  }

  private validatePolicy(
    provider: AIProviderId,
    model: string,
    localEndpoint: string,
    localOnlyMode: boolean,
    explicitApiKey?: string
  ): { ok: true; apiKey?: string; normalizedEndpoint: string; effectiveModel: string } | { ok: false; code: AiRequestErrorCode; message: string } {
    if (this.shuttingDown) {
      return {
        ok: false,
        code: 'SHUTDOWN_IN_PROGRESS',
        message: 'ORACLE is shutting down; new AI requests are disabled.',
      };
    }

    if (provider === 'none') {
      return {
        ok: false,
        code: 'PROVIDER_NOT_CONFIGURED',
        message: 'No AI provider is configured. Choose Gemini or Local Ollama in Settings > AI.',
      };
    }

    if (provider === 'gemini') {
      if (localOnlyMode) {
        return {
          ok: false,
          code: 'LOCAL_ONLY_BLOCKED',
          message:
            'Local-only privacy mode is active. Cloud Gemini requests are strictly blocked until Local-only mode is disabled in Settings > Privacy, or switch to a loopback local model.',
        };
      }
      const key = explicitApiKey?.trim() || this.secretStore.readKey();
      if (!key) {
        return {
          ok: false,
          code: 'MISSING_API_KEY',
          message: 'Gemini API key is not stored in the desktop vault. Add one in Settings > AI.',
        };
      }
      const effectiveModel = model.trim() || 'gemini-2.5-flash';
      return { ok: true, apiKey: key, normalizedEndpoint: '', effectiveModel };
    }

    // provider === 'local'
    const normalizedEndpoint = (localEndpoint.trim() || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    if (localOnlyMode && !isLoopbackEndpoint(normalizedEndpoint)) {
      return {
        ok: false,
        code: 'LOCAL_ONLY_BLOCKED',
        message:
          'Local-only privacy mode allows only loopback endpoints (localhost / 127.0.0.1). Update your endpoint or disable Local-only mode.',
      };
    }
    const effectiveModel = model.trim() || 'llama3.2';
    return { ok: true, normalizedEndpoint, effectiveModel };
  }

  async testConnection(override?: {
    provider?: AIProviderId;
    model?: string;
    localEndpoint?: string;
    apiKey?: string;
  }): Promise<AiConnectionTestResult> {
    const cfg = this.getSettings();
    const provider = override?.provider ?? cfg.provider;
    const model = override?.model ?? cfg.model;
    const localEndpoint = override?.localEndpoint ?? cfg.localEndpoint;
    const checkedAt = new Date().toISOString();

    const policy = this.validatePolicy(
      provider,
      model,
      localEndpoint,
      cfg.localOnlyMode,
      override?.apiKey
    );
    if (!policy.ok) {
      return {
        ok: false,
        provider,
        code: policy.code,
        message: policy.message,
        availableModels: [],
        checkedAt,
        latencyMs: null,
      };
    }

    const startedAt = Date.now();
    try {
      if (provider === 'gemini') {
        const ai = new GoogleGenAI({ apiKey: policy.apiKey! });
        const listRes = await runWithTimeoutAndAbort(undefined, TEST_TIMEOUT_MS, async () => {
          const models: string[] = [];
          const pager = await ai.models.list({ config: { pageSize: 20 } });
          for await (const item of pager) {
            if (item.name) {
              models.push(item.name.replace(/^models\//, ''));
            }
            if (models.length >= 25) break;
          }
          return models;
        });
        const availableModels = listRes.length > 0 ? listRes : DEFAULT_GEMINI_MODELS;
        return {
          ok: true,
          provider,
          code: 'OK',
          message: `Connected to Gemini API (${availableModels.length} models discovered).`,
          availableModels,
          checkedAt: new Date().toISOString(),
          latencyMs: Date.now() - startedAt,
        };
      }

      // Local Ollama /api/tags check
      const models = await runWithTimeoutAndAbort(undefined, TEST_TIMEOUT_MS, async (signal) => {
        const resp = await this.fetchImpl(`${policy.normalizedEndpoint}/api/tags`, {
          method: 'GET',
          signal,
        });
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status} from local endpoint`);
        }
        const json = (await resp.json()) as { models?: Array<{ name?: string; model?: string }> };
        return (json.models ?? [])
          .map((m) => m.name || m.model || '')
          .filter((name) => name.length > 0);
      });

      const hasConfigured =
        models.length === 0
          ? false
          : models.some((m) => m === policy.effectiveModel || m.startsWith(`${policy.effectiveModel}:`));

      return {
        ok: true,
        provider,
        code: 'OK',
        message:
          models.length === 0
            ? 'Reached Ollama endpoint, but no models are currently pulled.'
            : hasConfigured
            ? `Connected to Ollama (${models.length} model${models.length === 1 ? '' : 's'} ready; "${policy.effectiveModel}" found).`
            : `Connected to Ollama (${models.length} model${models.length === 1 ? '' : 's'} found). Selected model "${policy.effectiveModel}" was not listed.`,
        availableModels: models,
        checkedAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      const classified = classifyAiError(err);
      return {
        ok: false,
        provider,
        code: classified.code,
        message: classified.message,
        availableModels: [],
        checkedAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
      };
    }
  }

  async listModels(override?: {
    provider?: AIProviderId;
    localEndpoint?: string;
    apiKey?: string;
  }): Promise<AiModelCatalogResult> {
    const test = await this.testConnection({
      provider: override?.provider,
      localEndpoint: override?.localEndpoint,
      apiKey: override?.apiKey,
    });
    return {
      ok: test.ok,
      provider: test.provider,
      code: test.code,
      models: test.availableModels.length > 0 ? test.availableModels : test.provider === 'gemini' ? DEFAULT_GEMINI_MODELS : [],
      message: test.message,
    };
  }

  async generateText(params: {
    prompt: string;
    systemInstruction?: string;
    conversationHistory?: ChatTurnInput[];
    maxOutputTokens?: number;
    temperature?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
    onDelta?: (delta: string, accumulated: string) => void;
    stream?: boolean;
  }): Promise<{
    ok: boolean;
    code: AiRequestErrorCode;
    message: string;
    text: string | null;
    provider: AIProviderId;
    model: string;
    aborted?: boolean;
  }> {
    const cfg = this.getSettings();
    const policy = this.validatePolicy(
      cfg.provider,
      cfg.model,
      cfg.localEndpoint,
      cfg.localOnlyMode
    );
    if (!policy.ok) {
      return {
        ok: false,
        code: policy.code,
        message: policy.message,
        text: null,
        provider: cfg.provider,
        model: cfg.model,
      };
    }

    const executeAttempt = async (): Promise<string> => {
      if (cfg.provider === 'gemini') {
        return this.invokeGemini({
          apiKey: policy.apiKey!,
          model: policy.effectiveModel,
          prompt: params.prompt,
          systemInstruction: params.systemInstruction,
          history: params.conversationHistory,
          maxOutputTokens: params.maxOutputTokens ?? 2048,
          temperature: params.temperature ?? 0.35,
          stream: Boolean(params.stream),
          timeoutMs: params.timeoutMs ?? DEFAULT_TIMEOUT_MS,
          signal: params.signal,
          onDelta: params.onDelta,
        });
      }

      return this.invokeOllama({
        endpoint: policy.normalizedEndpoint,
        model: policy.effectiveModel,
        prompt: params.prompt,
        systemInstruction: params.systemInstruction,
        history: params.conversationHistory,
        maxOutputTokens: params.maxOutputTokens ?? 2048,
        temperature: params.temperature ?? 0.35,
        stream: Boolean(params.stream),
        timeoutMs: params.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        signal: params.signal,
        onDelta: params.onDelta,
      });
    };

    try {
      const text = await executeAttempt();
      return {
        ok: true,
        code: 'OK',
        message: 'Response generated.',
        text,
        provider: cfg.provider,
        model: policy.effectiveModel,
      };
    } catch (err) {
      const classified = classifyAiError(err);
      // Bounded retry only on non-streaming or zero-delta transient errors when not aborted
      if (classified.retryable && !params.signal?.aborted && !this.shuttingDown) {
        await new Promise((resolve) => setTimeout(resolve, 650));
        if (!params.signal?.aborted && !this.shuttingDown) {
          try {
            const retriedText = await executeAttempt();
            return {
              ok: true,
              code: 'OK',
              message: 'Response generated.',
              text: retriedText,
              provider: cfg.provider,
              model: policy.effectiveModel,
            };
          } catch (retryErr) {
            const retryClassified = classifyAiError(retryErr);
            return {
              ok: false,
              code: retryClassified.code,
              message: retryClassified.message,
              text: null,
              provider: cfg.provider,
              model: policy.effectiveModel,
              aborted: retryClassified.code === 'ABORTED',
            };
          }
        }
      }

      return {
        ok: false,
        code: classified.code,
        message: classified.message,
        text: null,
        provider: cfg.provider,
        model: policy.effectiveModel,
        aborted: classified.code === 'ABORTED',
      };
    }
  }

  async dispatchConversationMessage(request: AiDispatchRequest): Promise<AiDispatchResult> {
    const controller = new AbortController();
    this.activeRequests.set(request.requestId, controller);
    const shouldStream = request.stream !== false;

    const history = this.getConversationMessages
      ? buildBoundedConversationContext(this.getConversationMessages(request.conversationId))
      : [];

    // Avoid duplicating the current prompt if the UI already stored it just before dispatch
    const normalizedHistory =
      history.length > 0 &&
      history[history.length - 1].role === 'user' &&
      history[history.length - 1].content.trim() === request.prompt.trim()
        ? history.slice(0, -1)
        : history;

    const systemInstruction = buildOracleSystemPrompt(request.systemContext);

    if (shouldStream) {
      this.emitStreamEvent?.({
        requestId: request.requestId,
        conversationId: request.conversationId,
        status: 'started',
      });
    }

    try {
      const result = await this.generateText({
        prompt: request.prompt,
        systemInstruction,
        conversationHistory: normalizedHistory,
        stream: shouldStream,
        signal: controller.signal,
        onDelta: (delta) => {
          if (shouldStream && delta.length > 0) {
            this.emitStreamEvent?.({
              requestId: request.requestId,
              conversationId: request.conversationId,
              status: 'delta',
              delta,
            });
          }
        },
      });

      if (result.ok && result.text !== null) {
        if (shouldStream) {
          this.emitStreamEvent?.({
            requestId: request.requestId,
            conversationId: request.conversationId,
            status: 'completed',
            fullText: result.text,
          });
        }
        return {
          ok: true,
          requestId: request.requestId,
          conversationId: request.conversationId,
          code: 'OK',
          message: 'Response received.',
          responseText: result.text,
          provider: result.provider,
          model: result.model,
        };
      }

      if (shouldStream) {
        this.emitStreamEvent?.({
          requestId: request.requestId,
          conversationId: request.conversationId,
          status: result.aborted ? 'aborted' : 'error',
          errorCode: result.code,
          message: result.message,
        });
      }
      return {
        ok: false,
        requestId: request.requestId,
        conversationId: request.conversationId,
        code: result.code,
        message: result.message,
        responseText: null,
        provider: result.provider,
        model: result.model,
        aborted: result.aborted,
      };
    } finally {
      this.activeRequests.delete(request.requestId);
    }
  }

  private async invokeGemini(params: {
    apiKey: string;
    model: string;
    prompt: string;
    systemInstruction?: string;
    history?: ChatTurnInput[];
    maxOutputTokens: number;
    temperature: number;
    stream: boolean;
    timeoutMs: number;
    signal?: AbortSignal;
    onDelta?: (delta: string, accumulated: string) => void;
  }): Promise<string> {
    const ai = new GoogleGenAI({ apiKey: params.apiKey });

    const historyText =
      params.history && params.history.length > 0
        ? params.history
            .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'}: ${h.content}`)
            .join('\n\n')
        : '';

    const compositeInput = historyText
      ? `Previous conversation turns:\n${historyText}\n\nCurrent user message:\n${params.prompt}`
      : params.prompt;

    return runWithTimeoutAndAbort(params.signal, params.timeoutMs, async (signal) => {
      if (params.stream) {
        const stream = await ai.interactions.create(
          {
            model: params.model,
            input: compositeInput,
            system_instruction: params.systemInstruction,
            stream: true,
            store: false,
            generation_config: {
              temperature: params.temperature,
              max_output_tokens: params.maxOutputTokens,
            },
          },
          { signal }
        );

        let fullText = '';
        for await (const event of stream) {
          if (signal.aborted) {
            throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
          }
          if (event.event_type === 'step.delta' && event.delta?.type === 'text' && typeof event.delta.text === 'string') {
            fullText += event.delta.text;
            params.onDelta?.(event.delta.text, fullText);
          } else if (event.event_type === 'error') {
            const errMsg = event.error?.message || 'Gemini stream error';
            throw new Error(errMsg);
          } else if (event.event_type === 'interaction.completed') {
            break;
          }
        }
        return fullText.trim();
      }

      const interaction = await ai.interactions.create(
        {
          model: params.model,
          input: compositeInput,
          system_instruction: params.systemInstruction,
          stream: false,
          store: false,
          generation_config: {
            temperature: params.temperature,
            max_output_tokens: params.maxOutputTokens,
          },
        },
        { signal }
      );
      return (interaction.output_text ?? '').trim();
    });
  }

  private async invokeOllama(params: {
    endpoint: string;
    model: string;
    prompt: string;
    systemInstruction?: string;
    history?: ChatTurnInput[];
    maxOutputTokens: number;
    temperature: number;
    stream: boolean;
    timeoutMs: number;
    signal?: AbortSignal;
    onDelta?: (delta: string, accumulated: string) => void;
  }): Promise<string> {
    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
    if (params.systemInstruction) {
      messages.push({ role: 'system', content: params.systemInstruction });
    }
    if (params.history) {
      for (const h of params.history) {
        messages.push({
          role: h.role === 'model' ? 'assistant' : 'user',
          content: h.content,
        });
      }
    }
    messages.push({ role: 'user', content: params.prompt });

    return runWithTimeoutAndAbort(params.signal, params.timeoutMs, async (signal) => {
      const response = await this.fetchImpl(`${params.endpoint}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: params.model,
          messages,
          stream: params.stream,
          options: {
            temperature: params.temperature,
            num_predict: params.maxOutputTokens,
          },
        }),
        signal,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        if (response.status === 404) {
          throw new Error(`Model "${params.model}" not found on Ollama endpoint`);
        }
        throw new Error(`HTTP ${response.status}: ${text.slice(0, 200)}`);
      }

      if (!params.stream || !response.body) {
        const data = (await response.json()) as { message?: { content?: string }; error?: string };
        if (data.error) throw new Error(data.error);
        return (data.message?.content ?? '').trim();
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (signal.aborted) {
          throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const parsed = JSON.parse(trimmed) as {
              message?: { content?: string };
              error?: string;
              done?: boolean;
            };
            if (parsed.error) {
              throw new Error(parsed.error);
            }
            const chunk = parsed.message?.content ?? '';
            if (chunk.length > 0) {
              fullText += chunk;
              params.onDelta?.(chunk, fullText);
            }
          } catch (e) {
            if (e instanceof Error && !e.message.includes('JSON')) {
              throw e;
            }
          }
        }
      }
      return fullText.trim();
    });
  }
}

export async function dispatchProviderMessage(params: {
  provider: AIProviderId;
  model: string;
  localEndpoint: string;
  localOnlyMode?: boolean;
  prompt: string;
  secretStore: Pick<AISecretStore, 'hasKey' | 'readKey'>;
}): Promise<ActionResult> {
  const svc = new AIProviderService({
    secretStore: params.secretStore,
    getSettings: () => ({
      provider: params.provider,
      model: params.model,
      localEndpoint: params.localEndpoint,
      localOnlyMode: Boolean(params.localOnlyMode),
    }),
  });
  const res = await svc.generateText({ prompt: params.prompt, stream: false });
  return {
    ok: res.ok,
    code: res.code,
    message: res.ok ? res.text ?? 'Response received.' : res.message,
  };
}

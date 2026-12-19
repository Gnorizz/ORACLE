import fs from 'node:fs';
import path from 'node:path';
import { safeStorage } from 'electron';
import type { ActionResult, AIProviderId } from '../../../src/types/oracle';

const SECRET_FILE_NAME = 'ai-key.enc';

export class AISecretStore {
  private readonly secretPath: string;

  constructor(userDataDir: string) {
    const secureDir = path.join(userDataDir, 'secure');
    fs.mkdirSync(secureDir, { recursive: true });
    this.secretPath = path.join(secureDir, SECRET_FILE_NAME);
  }

  hasKey(): boolean {
    return fs.existsSync(this.secretPath);
  }

  saveKey(apiKey: string): void {
    if (!safeStorage.isEncryptionAvailable()) {
      throw new Error('OS credential encryption is unavailable on this system');
    }
    const encrypted = safeStorage.encryptString(apiKey.trim());
    fs.writeFileSync(this.secretPath, encrypted, { mode: 0o600 });
  }

  readKey(): string | null {
    if (!fs.existsSync(this.secretPath) || !safeStorage.isEncryptionAvailable()) {
      return null;
    }
    try {
      const buffer = fs.readFileSync(this.secretPath);
      return safeStorage.decryptString(buffer);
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

export async function dispatchProviderMessage(params: {
  provider: AIProviderId;
  model: string;
  localEndpoint: string;
  prompt: string;
  secretStore: AISecretStore;
}): Promise<ActionResult> {
  if (params.provider === 'none') {
    return {
      ok: false,
      code: 'PROVIDER_NOT_CONFIGURED',
      message: 'No AI provider is configured. Choose a provider in Settings > AI to enable responses.',
    };
  }

  if (params.provider === 'gemini') {
    const key = params.secretStore.readKey();
    if (!key) {
      return {
        ok: false,
        code: 'MISSING_API_KEY',
        message: 'Gemini API key is not stored in the secure Windows vault. Add one in Settings > AI.',
      };
    }
    return {
      ok: false,
      code: 'PHASE_1_GUARD',
      message:
        'Credentials are stored securely in the desktop vault. Live Gemini network dispatch will be enabled in Phase 2 after review of the action approval pipeline.',
    };
  }

  return {
    ok: false,
    code: 'LOCAL_PROVIDER_PHASE_2',
    message:
      'Local model endpoint settings are saved. Direct loopback inference integration is scheduled for Phase 2.',
  };
}

const ENC_PREFIX = 'enc:v1:';

interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

function getSafeStorage(): SafeStorageLike | null {
  try {
    // Lazy require keeps core/db tests usable outside Electron runtime
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require('electron') as { safeStorage?: SafeStorageLike };
    const ss = electron?.safeStorage;
    if (ss && typeof ss.isEncryptionAvailable === 'function' && ss.isEncryptionAvailable()) {
      return ss;
    }
  } catch {
    // Running outside Electron (e.g. Vitest or Node CLI)
  }
  return null;
}

export const SECRET_SETTING_KEYS = new Set<string>([
  'openrouter_api_key',
  'telegram_bot_token',
  'webhook_url',
]);

export function encryptSecret(plain: string): string {
  const value = String(plain ?? '');
  if (!value || value.startsWith(ENC_PREFIX)) return value;
  const ss = getSafeStorage();
  if (!ss) return value;
  try {
    return `${ENC_PREFIX}${ss.encryptString(value).toString('base64')}`;
  } catch {
    return value;
  }
}

export function decryptSecret(stored: string): string {
  const value = String(stored ?? '');
  if (!value || !value.startsWith(ENC_PREFIX)) return value;
  const ss = getSafeStorage();
  if (!ss) return '';
  try {
    const buf = Buffer.from(value.slice(ENC_PREFIX.length), 'base64');
    return ss.decryptString(buf);
  } catch {
    return '';
  }
}

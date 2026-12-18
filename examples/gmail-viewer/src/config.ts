import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';

const schema = z.object({
  // The viewer shows setup instructions when OAuth credentials are absent.
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  SESSION_SECRET: z.string().optional(),
  BASE_URL: z.string().optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.string().default('development'),
});

async function readEnvFile(path: string) {
  try {
    return parseEnv(await readFile(path, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

async function readSecret(secretId: string) {
  const { SecretsManagerClient, GetSecretValueCommand } = await import('@aws-sdk/client-secrets-manager');
  const client = new SecretsManagerClient({});
  try {
    const response = await client.send(new GetSecretValueCommand({ SecretId: secretId }));
    return response.SecretString;
  } finally {
    client.destroy();
  }
}

export async function loadConfig(
  env = process.env,
  directory = process.cwd(),
  getSecret = readSecret,
) {
  // Only the process environment can opt into AWS. Keep the existing secret paths.
  const name = env.GMAIL_VIEWER_SECRET_NAME?.trim();
  const stage = env.APP_ENV || env.NODE_ENV || 'local';
  const local = {
    ...env,
    ...await readEnvFile(join(directory, '.env')),
    ...await readEnvFile(join(directory, '.env.local')),
  };
  if (!name || stage === 'local') return schema.parse(local);

  const prefix = new Map([
    ['development', '/dev'],
    ['test', '/test'],
    ['production', '/production'],
  ]).get(stage);
  if (!prefix) throw new Error('Unsupported environment for Gmail viewer secrets');

  const raw = await getSecret(prefix + name);
  let settings: unknown;
  try {
    settings = JSON.parse(raw ?? '');
  } catch {
    // JSON syntax errors can expose snippets of the secret.
    throw new Error('Expected a JSON object in the Gmail viewer secret');
  }
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new Error('Expected a JSON object in the Gmail viewer secret');
  }
  return schema.parse({ ...local, ...settings });
}

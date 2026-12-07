/** R2 settings from the environment. Pure, so the CSP and tests can use it too. */

export type R2Config = { accountId: string; accessKeyId: string; secretAccessKey: string; bucket: string };

const ACCOUNT_ID = /^[a-f0-9]{32}$/;
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

export function r2Config(env: Record<string, string | undefined> = process.env): R2Config | null {
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = env.R2_BUCKET?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  if (!ACCOUNT_ID.test(accountId) || !BUCKET.test(bucket)) return null;
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

export function r2Host(config: R2Config): string {
  return `${config.accountId}.r2.cloudflarestorage.com`;
}

/** Origin the browser talks to for uploads and playback, for the Content-Security-Policy. */
export function r2Origin(env: Record<string, string | undefined> = process.env): string | null {
  const config = r2Config(env);
  return config ? `https://${r2Host(config)}` : null;
}

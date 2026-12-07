import "server-only";

/**
 * Cloudflare R2 for tutor-uploaded videos. Server only: the secret key never reaches the
 * browser. When any of the four variables is missing, R2 is "not configured": video upload
 * is hidden and playback reports the video as unavailable, while everything else works.
 *
 * R2 stores and delivers files. It does not transcode or offer several qualities: students
 * receive the MP4 exactly as the tutor uploaded it.
 */
import { presignUrl } from "./sigv4";
import { r2Host, type R2Config } from "./r2-config";

export { r2Config, type R2Config } from "./r2-config";

type Signed = {
  method: "GET" | "PUT" | "HEAD" | "DELETE";
  key: string;
  expiresIn: number;
  contentType?: string;
  /** GET only: make the browser save the file under this name instead of showing it. */
  downloadAs?: string;
};

export function r2SignedUrl(config: R2Config, { method, key, expiresIn, contentType, downloadAs }: Signed): string {
  return presignUrl({
    method,
    host: r2Host(config),
    path: `/${config.bucket}/${key}`,
    region: "auto",
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    expiresIn,
    signedHeaders: contentType ? { "content-type": contentType } : undefined,
    query: downloadAs ? { "response-content-disposition": `attachment; filename="${downloadAs.replace(/["\\\r\n]/g, "")}"` } : undefined,
  });
}

/** Size and type of an object, or null when it does not exist. */
export async function r2Head(config: R2Config, key: string): Promise<{ size: number; contentType: string | null } | null> {
  const res = await fetch(r2SignedUrl(config, { method: "HEAD", key, expiresIn: 60 }), { method: "HEAD", cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`R2 HEAD failed (${res.status}).`);
  return { size: Number(res.headers.get("content-length") ?? 0), contentType: res.headers.get("content-type") };
}

/** First bytes of an object, to check what it really is. */
export async function r2ReadHead(config: R2Config, key: string, bytes = 16): Promise<Uint8Array> {
  const res = await fetch(r2SignedUrl(config, { method: "GET", key, expiresIn: 60 }), {
    headers: { range: `bytes=0-${bytes - 1}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`R2 GET failed (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer()).slice(0, bytes);
}

export async function r2Delete(config: R2Config, key: string): Promise<void> {
  const res = await fetch(r2SignedUrl(config, { method: "DELETE", key, expiresIn: 60 }), { method: "DELETE", cache: "no-store" });
  if (!res.ok && res.status !== 404) throw new Error(`R2 DELETE failed (${res.status}).`);
}

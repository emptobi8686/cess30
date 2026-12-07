/**
 * AWS Signature Version 4 query-string signing ("presigned URLs"), the scheme Cloudflare R2
 * speaks through its S3-compatible API. About sixty lines instead of the AWS SDK.
 *
 * How a presigned URL works: the server, which holds the secret key, signs a description of
 * one request (method, path, expiry, and any headers it wants to pin). The browser can then
 * make exactly that request without ever seeing the secret. Anyone holding the URL can use it
 * until it expires; it is not single-use.
 */
import { createHash, createHmac } from "node:crypto";

export type PresignInput = {
  method: "GET" | "PUT" | "HEAD" | "DELETE";
  host: string;
  /** Path starting with "/", not yet encoded. */
  path: string;
  region: string;
  service?: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Seconds the URL stays valid (1 to 604800). */
  expiresIn: number;
  /** Request time; defaults to now. */
  now?: Date;
  /** Extra headers the request must send exactly (lower-case names), e.g. content-type. */
  signedHeaders?: Record<string, string>;
  /** Extra query parameters to sign, e.g. response-content-disposition for a download name. */
  query?: Record<string, string>;
};

/** RFC 3986 encoding as SigV4 requires: everything but A-Z a-z 0-9 - _ . ~ */
function encode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodePath(path: string): string {
  return path.split("/").map(encode).join("/");
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hmac(key: Buffer | string, value: string): Buffer {
  return createHmac("sha256", key).update(value, "utf8").digest();
}

function amzDate(now: Date): { stamp: string; day: string } {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return { stamp, day: stamp.slice(0, 8) };
}

export function presignUrl(input: PresignInput): string {
  const service = input.service ?? "s3";
  if (!Number.isInteger(input.expiresIn) || input.expiresIn < 1 || input.expiresIn > 604800) {
    throw new Error("expiresIn must be between 1 and 604800 seconds.");
  }
  const { stamp, day } = amzDate(input.now ?? new Date());
  const scope = `${day}/${input.region}/${service}/aws4_request`;

  const headers: Record<string, string> = { host: input.host };
  for (const [name, value] of Object.entries(input.signedHeaders ?? {})) headers[name.toLowerCase()] = value.trim();
  const headerNames = Object.keys(headers).sort();
  const signedHeaders = headerNames.join(";");

  const query: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${input.accessKeyId}/${scope}`,
    "X-Amz-Date": stamp,
    "X-Amz-Expires": String(input.expiresIn),
    "X-Amz-SignedHeaders": signedHeaders,
    ...input.query,
  };
  const canonicalQuery = Object.keys(query).sort().map((k) => `${encode(k)}=${encode(query[k])}`).join("&");
  const canonicalHeaders = headerNames.map((name) => `${name}:${headers[name]}\n`).join("");
  const canonicalPath = encodePath(input.path);

  const canonicalRequest = [input.method, canonicalPath, canonicalQuery, canonicalHeaders, signedHeaders, "UNSIGNED-PAYLOAD"].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256Hex(canonicalRequest)].join("\n");

  const kDate = hmac(`AWS4${input.secretAccessKey}`, day);
  const kRegion = hmac(kDate, input.region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");

  return `https://${input.host}${canonicalPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { presignUrl } from "../sigv4";
import { r2Config, r2Origin } from "../r2-config";

describe("presignUrl", () => {
  it("matches the AWS documentation example for a presigned GET", () => {
    // https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
    const url = presignUrl({
      method: "GET",
      host: "examplebucket.s3.amazonaws.com",
      path: "/test.txt",
      region: "us-east-1",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      expiresIn: 86400,
      now: new Date("2013-05-24T00:00:00Z"),
    });
    assert.equal(url,
      "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256"
      + "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request"
      + "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host"
      + "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
  });

  it("pins extra headers such as the content type", () => {
    const url = presignUrl({
      method: "PUT", host: "h.example", path: "/b/a b.mp4", region: "auto",
      accessKeyId: "k", secretAccessKey: "s", expiresIn: 900, now: new Date("2026-01-01T00:00:00Z"),
      signedHeaders: { "Content-Type": "video/mp4" },
    });
    assert.match(url, /^https:\/\/h\.example\/b\/a%20b\.mp4\?/);
    assert.match(url, /X-Amz-SignedHeaders=content-type%3Bhost/);
  });

  it("refuses silly expiries", () => {
    assert.throws(() => presignUrl({ method: "GET", host: "h", path: "/x", region: "auto", accessKeyId: "k", secretAccessKey: "s", expiresIn: 0 }));
    assert.throws(() => presignUrl({ method: "GET", host: "h", path: "/x", region: "auto", accessKeyId: "k", secretAccessKey: "s", expiresIn: 604801 }));
  });
});

describe("r2Config", () => {
  const ok = { R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef", R2_ACCESS_KEY_ID: "id", R2_SECRET_ACCESS_KEY: "secret", R2_BUCKET: "blueprint-videos" };
  it("is off until every variable is set", () => {
    assert.equal(r2Config({}), null);
    assert.equal(r2Config({ ...ok, R2_BUCKET: "" }), null);
    assert.deepEqual(r2Config(ok), { accountId: ok.R2_ACCOUNT_ID, accessKeyId: "id", secretAccessKey: "secret", bucket: "blueprint-videos" });
  });
  it("rejects malformed account ids and bucket names", () => {
    assert.equal(r2Config({ ...ok, R2_ACCOUNT_ID: "evil.example.com/" }), null);
    assert.equal(r2Config({ ...ok, R2_BUCKET: "Bad_Bucket" }), null);
  });
  it("gives the origin for the security policy", () => {
    assert.equal(r2Origin(ok), "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
    assert.equal(r2Origin({}), null);
  });
});

describe("presignUrl extra query", () => {
  it("signs extra parameters in sorted order", () => {
    const base = { method: "GET" as const, host: "h.example", path: "/b/x.pdf", region: "auto", accessKeyId: "k", secretAccessKey: "s", expiresIn: 60, now: new Date("2026-01-01T00:00:00Z") };
    const plain = presignUrl(base);
    const download = presignUrl({ ...base, query: { "response-content-disposition": 'attachment; filename="notes.pdf"' } });
    assert.match(download, /&response-content-disposition=attachment%3B%20filename%3D%22notes.pdf%22&X-Amz-Signature=/);
    assert.notEqual(plain.split("X-Amz-Signature=")[1], download.split("X-Amz-Signature=")[1], "the parameter is covered by the signature");
  });
});

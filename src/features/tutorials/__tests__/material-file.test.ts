import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  checkMaterialFile, claimedImageMime, contentTypeFor, imagePathMime, isMaterialPath, looksLikeMp4, looksLikePdf, planImagePath, planMaterialPath, sniffImageMime,
} from "../material-file";

const ID = "11111111-1111-4111-8111-111111111111";
const F = "22222222-2222-4222-8222-222222222222";

describe("material files", () => {
  it("accepts only PDFs and MP4s within the limits", () => {
    assert.deepEqual(checkMaterialFile("pdf", { type: "application/pdf", size: 10 }), { ok: true });
    assert.equal(checkMaterialFile("pdf", { type: "image/png", size: 10 }).ok, false);
    assert.equal(checkMaterialFile("pdf", { type: "application/pdf", size: 51 * 1024 * 1024 }).ok, false);
    assert.equal(checkMaterialFile("pdf", { type: "application/pdf", size: 0 }).ok, false);
    assert.deepEqual(checkMaterialFile("video_file", { type: "video/mp4", size: 500 * 1024 * 1024 }), { ok: true });
    assert.equal(checkMaterialFile("video_file", { type: "video/quicktime", size: 10 }).ok, false);
    assert.equal(checkMaterialFile("video_file", { type: "video/mp4", size: 2 * 1024 * 1024 * 1024 }).ok, false);
    assert.deepEqual(checkMaterialFile("pdf", { type: "", size: 10, name: "Notes.PDF" }), { ok: true }, "some phones send no type");
  });
  it("recognises the real bytes", () => {
    assert.ok(looksLikePdf(new TextEncoder().encode("%PDF-1.7\n")));
    assert.ok(!looksLikePdf(new TextEncoder().encode("<html>")));
    assert.ok(looksLikeMp4(new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d])));
    assert.ok(!looksLikeMp4(new TextEncoder().encode("%PDF-1.7 nope")));
  });
  it("plans and checks file names inside the tutorial's folder", () => {
    assert.equal(planMaterialPath(ID, "pdf", () => F), `${ID}/${F}.pdf`);
    assert.ok(isMaterialPath(ID, "pdf", `${ID}/${F}.pdf`));
    assert.ok(!isMaterialPath(ID, "video_file", `${ID}/${F}.pdf`));
    assert.ok(!isMaterialPath(F, "pdf", `${ID}/${F}.pdf`), "another tutorial's folder");
    assert.ok(!isMaterialPath(ID, "pdf", `${ID}/../${F}.pdf`));
  });
  it("accepts JPG, PNG and WebP images up to 10 MB", () => {
    assert.deepEqual(checkMaterialFile("image", { type: "image/jpeg", size: 10 }), { ok: true });
    assert.deepEqual(checkMaterialFile("image", { type: "image/webp", size: 10 * 1024 * 1024 }), { ok: true });
    assert.equal(checkMaterialFile("image", { type: "image/gif", size: 10 }).ok, false);
    assert.equal(checkMaterialFile("image", { type: "image/heic", size: 10, name: "IMG_1.HEIC" }).ok, false, "HEIC is not accepted");
    assert.equal(checkMaterialFile("image", { type: "image/png", size: 10 * 1024 * 1024 + 1 }).ok, false);
    assert.equal(checkMaterialFile("image", { type: "image/png", size: 0 }).ok, false);
    assert.equal(claimedImageMime({ type: "", name: "Board.JPEG" }), "image/jpeg", "some phones send no type");
    assert.equal(claimedImageMime({ type: "image/jpg" }), "image/jpeg");
    assert.equal(claimedImageMime({ type: "application/pdf", name: "x.png" }), null, "a stated type wins over the name");
    assert.equal(contentTypeFor("image"), "images");
    assert.equal(contentTypeFor("pdf"), "pdf");
  });
  it("recognises real image bytes", () => {
    assert.equal(sniffImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])), "image/jpeg");
    assert.equal(sniffImageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])), "image/png");
    assert.equal(sniffImageMime(new TextEncoder().encode("RIFF\x00\x00\x00\x00WEBPVP8 ")), "image/webp");
    assert.equal(sniffImageMime(new TextEncoder().encode("RIFF....WAVEfmt ")), null, "a RIFF file that is not WebP");
    assert.equal(sniffImageMime(new TextEncoder().encode("%PDF-1.7")), null);
    assert.equal(sniffImageMime(new TextEncoder().encode("<svg xmlns")), null, "SVG (can carry script) is refused");
  });
  it("plans image names that carry their type", () => {
    assert.equal(planImagePath(ID, "image/png", () => F), `${ID}/${F}.png`);
    assert.equal(imagePathMime(ID, `${ID}/${F}.jpg`), "image/jpeg");
    assert.equal(imagePathMime(ID, `${ID}/${F}.webp`), "image/webp");
    assert.equal(imagePathMime(ID, `${ID}/${F}.pdf`), null);
    assert.equal(imagePathMime(F, `${ID}/${F}.jpg`), null, "another tutorial's folder");
    assert.equal(imagePathMime(ID, `${ID}/${F}.jpeg`), null, "only the names we plan");
  });
});

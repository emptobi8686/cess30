import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { RETIRED_ROUTE_REDIRECTS } from "@/config/redirects";

describe("retired routes (decision 0005)", () => {
  const find = (source: string) => RETIRED_ROUTE_REDIRECTS.find((r) => r.source === source);

  test("every Library address lands on Learn or the workspace", () => {
    assert.equal(find("/library")?.destination, "/tutorials");
    assert.equal(find("/library/:path*")?.destination, "/tutorials");
    assert.equal(find("/admin/library")?.destination, "/admin");
    assert.equal(find("/admin/library/:path*")?.destination, "/admin");
    assert.equal(find("/api/library/:path*")?.destination, "/tutorials");
  });

  test("retirement is permanent", () => {
    assert.ok(RETIRED_ROUTE_REDIRECTS.every((r) => r.permanent === true));
  });
});

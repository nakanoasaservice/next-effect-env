import { describe, expect, test, vi } from "vite-plus/test";

import { checkClient } from "../src/config.ts";

describe("checkClient", () => {
  test("passes when every file loads", async () => {
    await checkClient("test/fixtures/*.env.ts");
  });

  test("reports every file that throws", async () => {
    const error = await checkClient(["test/fixtures/*.env.ts", "test/fixtures/*.bad.ts"]).catch(
      (e: Error) => e.message,
    );
    expect(error).toContain("first.bad.ts: first is invalid");
    expect(error).toContain("second.bad.ts: second is invalid");
  });

  test("loads the files as part of a build, and restores the phase", async () => {
    vi.stubEnv("NEXT_PHASE", undefined);
    await expect(checkClient("test/fixtures/*.phase.ts")).rejects.toThrow("phase-production-build");
    expect(process.env.NEXT_PHASE).toBeUndefined();
    vi.unstubAllEnvs();
  });

  test("fails when nothing matches, instead of checking nothing", async () => {
    await expect(checkClient("test/fixtures/*.none.ts")).rejects.toThrow("no file matches");
  });
});

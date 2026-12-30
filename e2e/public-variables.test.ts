import { describe, expect, test } from "vite-plus/test";

import { build, createApp, publicEnv } from "./harness.ts";

describe.concurrent("public variables", () => {
  // The only page that uses the variable is dynamic, so prerendering never sees it.
  test("an invalid value fails the build", async () => {
    const dir = await createApp("invalid-public");
    const { code, output } = await build(dir, { NEXT_PUBLIC_MAP_ZOOM: "x" });
    expect(code).toBe(1);
    expect(output).toContain("NEXT_PUBLIC_MAP_URL: missing");
    expect(output).toContain("NEXT_PUBLIC_MAP_ZOOM: Expected");
  });

  test("a value taken from another variable fails the build", async () => {
    const dir = await createApp("mismatch", {
      "app/map/map.env.ts": `import { Config } from "effect";
import { client } from "next-effect-env";
export const env = client({
  NEXT_PUBLIC_MAP_URL: [process.env.NEXT_PUBLIC_OTHER_URL, Config.URL()],
  NEXT_PUBLIC_MAP_ZOOM: [process.env.NEXT_PUBLIC_MAP_ZOOM, Config.Int().pipe(Config.withDefault(1))],
});
`,
    });
    const { code, output } = await build(dir, {
      ...publicEnv,
      NEXT_PUBLIC_OTHER_URL: "https://other.example.com",
    });
    expect(code).toBe(1);
    expect(output).toContain("the value passed is not process.env.NEXT_PUBLIC_MAP_URL");
  });
});

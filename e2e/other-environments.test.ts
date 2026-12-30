import { describe, expect, test } from "vite-plus/test";

import { missing } from "./bundler-suite.ts";
import { build, createApp, publicVars, serverVars, until, withServer } from "./harness.ts";

describe.concurrent("other environments", () => {
  test("next dev logs problems and keeps running", async () => {
    const dir = await createApp("dev");
    await withServer(dir, "dev", publicVars, async ({ url, output }) => {
      await until(() => missing.every((line) => output().includes(line)));
      expect((await fetch(`${url}/map`)).status).toBe(200);
    });
  });

  test("serverEnv() works in the Edge runtime", async () => {
    const dir = await createApp("edge", {
      "app/edge/route.ts": `import { Config, Effect } from "effect";
import { serverEnv } from "@nakanoaas/next-effect-env/server";
export const runtime = "edge";
const env = serverEnv({ EDGE_PORT: Config.Port() });
export const GET = async () => Response.json(await Effect.runPromise(env));
`,
    });
    const built = await build(dir, publicVars);
    expect(built.code, built.output).toBe(0);
    await withServer(dir, "start", { ...serverVars, EDGE_PORT: "8080" }, async ({ url }) => {
      expect(await (await fetch(`${url}/edge`)).json()).toEqual({ EDGE_PORT: 8080 });
    });
  });
});

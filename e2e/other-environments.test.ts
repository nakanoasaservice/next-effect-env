import { describe, expect, test } from "vite-plus/test";

import { missing } from "./bundler-suite.ts";
import { build, createApp, publicEnv, serverEnv, until, withServer } from "./harness.ts";

describe.concurrent("other environments", () => {
  test("next dev logs problems and keeps running", async () => {
    const dir = await createApp("dev");
    await withServer(dir, "dev", publicEnv, async ({ url, output }) => {
      await until(() => missing.every((line) => output().includes(line)));
      expect((await fetch(`${url}/map`)).status).toBe(200);
    });
  });

  test("server() works in the Edge runtime", async () => {
    const dir = await createApp("edge", {
      "app/edge/route.ts": `import { Config, Effect } from "effect";
import { server } from "next-effect-env/server";
export const runtime = "edge";
const env = server({ EDGE_PORT: Config.Port() });
export const GET = async () => Response.json(await Effect.runPromise(env));
`,
    });
    const built = await build(dir, publicEnv);
    expect(built.code, built.output).toBe(0);
    await withServer(dir, "start", { ...serverEnv, EDGE_PORT: "8080" }, async ({ url }) => {
      expect(await (await fetch(`${url}/edge`)).json()).toEqual({ EDGE_PORT: 8080 });
    });
  });
});

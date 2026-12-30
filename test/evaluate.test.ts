import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";

import { type EnvSource, evaluate } from "../src/evaluate.ts";

const fixture = (name: string) => join(import.meta.dirname, "fixtures", `${name}.env.ts`);

/** The exports of the generated module. */
const run = async (name: string, source: Partial<EnvSource>, dir = ".") => {
  const { outcomes } = await evaluate(
    [fixture(name)],
    dir,
    { values: {}, overrides: {}, ...source },
    true,
  );
  const [outcome] = outcomes;
  if (outcome === undefined || "error" in outcome) throw new Error(outcome?.error);
  return import(`data:text/javascript,${encodeURIComponent(outcome.code)}`);
};

describe("evaluate", () => {
  test("turns the exports into code that needs no library", async () => {
    const module = await run("values", {
      values: { NEXT_PUBLIC_URL: "https://a.example/x?y=%20" },
    });
    expect({ ...module }).toEqual({
      env: { NEXT_PUBLIC_URL: new URL("https://a.example/x?y=%20"), NEXT_PUBLIC_SIZE: 20 },
      other: [new Date(0), { "a-b": null, on: true, none: undefined }, 'quote " \n'],
      default: 1.5,
    });
  });

  test("reports every problem in every file", async () => {
    const files = [fixture("values"), fixture("values")];
    const source = { values: { NEXT_PUBLIC_SIZE: "x" }, overrides: {} };
    const { outcomes } = await evaluate(files, ".", source, false);
    expect(outcomes).toHaveLength(2);
    for (const outcome of outcomes) {
      expect(outcome).toMatchObject({
        error: expect.stringMatching(/NEXT_PUBLIC_URL: missing\n.*NEXT_PUBLIC_SIZE: Expected/),
      });
    }
  });

  test("rejects an export that is not a plain value, and names it", async () => {
    await expect(run("option", {})).rejects.toThrow("env.zoom cannot be inlined");
    const { outcomes } = await evaluate(
      [fixture("option")],
      ".",
      { values: {}, overrides: {} },
      false,
    );
    expect(outcomes).toEqual([{ code: "" }]);
  });

  test("lists the local files that were loaded", async () => {
    const source = { values: {}, overrides: {} };
    const { dependencies } = await evaluate([fixture("values")], ".", source, true);
    expect(dependencies).toContain(fixture("values"));
    expect(dependencies).toContain(join(import.meta.dirname, "../src/index.ts"));
    expect(dependencies.filter((path) => path.includes("node_modules"))).toEqual([]);
  });

  test("does not hang when a file ends its thread", async () => {
    await expect(run("exit", {})).rejects.toThrow("exit.env.ts stopped its thread");
  });

  test("next.config `env` wins over process.env, as in Next.js", async () => {
    const { env } = await run("values", {
      values: { NEXT_PUBLIC_URL: "https://a.example", NEXT_PUBLIC_SIZE: "1" },
      overrides: { NEXT_PUBLIC_SIZE: "2" },
    });
    expect(env.NEXT_PUBLIC_SIZE).toBe(2);
  });
});

describe("evaluate under next dev", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "next-effect-env-"));
    vi.stubEnv("HOST", "a.example");
    vi.stubEnv("NEXT_PUBLIC_SIZE", "1");
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true });
  });

  test("reads the .env files again, and expands them", async () => {
    // As Next.js left it after reading an earlier .env file.
    vi.stubEnv("NEXT_PUBLIC_URL", "https://stale.example");
    await writeFile(join(dir, ".env"), "NEXT_PUBLIC_URL=https://$HOST\nNEXT_PUBLIC_SIZE=2\n");
    const external = ["HOST"];
    const { env } = await run("values", { external }, dir);
    expect(env).toEqual({ NEXT_PUBLIC_URL: new URL("https://a.example"), NEXT_PUBLIC_SIZE: 2 });
  });

  test("a variable from outside wins over the .env files", async () => {
    await writeFile(join(dir, ".env"), "NEXT_PUBLIC_URL=https://a.example\nNEXT_PUBLIC_SIZE=2\n");
    const { env } = await run("values", { external: ["NEXT_PUBLIC_SIZE"] }, dir);
    expect(env.NEXT_PUBLIC_SIZE).toBe(1);
  });
});

describe("a server variable", () => {
  afterEach(() => vi.unstubAllEnvs());

  test.each([
    ["next build", undefined],
    ["next dev", ["DATABASE_URL"]],
  ])("is not visible to the files under %s", async (_, external) => {
    vi.stubEnv("DATABASE_URL", "hunter2");
    const { secret, names } = await run("secret", {
      values: { NEXT_PUBLIC_A: "a" },
      overrides: {},
      ...(external && { external }),
    });
    expect(secret).toBeUndefined();
    expect(names.filter((name: string) => !name.startsWith("NEXT_PUBLIC_"))).toEqual([
      "NEXT_PHASE",
      "NODE_ENV",
    ]);
  });
});

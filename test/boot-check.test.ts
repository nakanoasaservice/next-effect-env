import { Config, ConfigProvider, Effect, Layer } from "effect";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";

class Exited extends Error {}

const providing = (env: Record<string, string>) =>
  ConfigProvider.layer(ConfigProvider.fromEnv({ env }));

describe("bootCheck", () => {
  // Declarations are collected per module instance, so every test gets a new one.
  let lib: typeof import("../src/server.ts");
  const exit = vi.spyOn(process, "exit");
  const log = vi.spyOn(console, "error");

  beforeEach(async () => {
    vi.resetModules();
    lib = await import("../src/server.ts");
    exit.mockReset().mockImplementation((code) => {
      throw new Exited(String(code));
    });
    log.mockReset().mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  const logged = () => log.mock.calls.flat().map(String).join("\n");

  test("lists the problems of every declaration once and exits", async () => {
    const load = async () => {
      lib.serverEnv({ A: Config.String(), SHARED: Config.String() });
      lib.serverEnv({ B: Config.Int(), SHARED: Config.String() });
    };
    await expect(lib.bootCheck(load, providing({ B: "x" }))).rejects.toThrow(Exited);
    expect(exit).toHaveBeenCalledWith(1);
    expect(logged()).toContain("- A: missing");
    expect(logged()).toContain("- B: Expected");
    expect(logged().match(/SHARED/g)).toHaveLength(1);
  });

  test("passes when everything is valid", async () => {
    lib.serverEnv({ A: Config.String() });
    await lib.bootCheck(async () => {}, providing({ A: "a" }));
    expect(exit).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  test("reads process.env by default", async () => {
    vi.stubEnv("NEXT_EFFECT_ENV_TEST", "a");
    lib.serverEnv({ NEXT_EFFECT_ENV_TEST: Config.String() });
    await lib.bootCheck(async () => {});
    expect(exit).not.toHaveBeenCalled();
  });

  test("does not build layers", async () => {
    const connect = vi.fn();
    await lib.bootCheck(
      async () => {
        const env = lib.serverEnv({ A: Config.String() });
        return Layer.effectDiscard(Effect.andThen(env, Effect.sync(connect)));
      },
      providing({ A: "a" }),
    );
    expect(connect).not.toHaveBeenCalled();
  });

  test("exits when the modules or the provider cannot be loaded", async () => {
    const boom = () => Promise.reject(new Error("boom"));
    await expect(lib.bootCheck(boom)).rejects.toThrow(Exited);
    const sealed = Layer.effectDiscard(Effect.fail("sealed"));
    await expect(lib.bootCheck(async () => {}, sealed)).rejects.toThrow(Exited);
    expect(logged()).toContain("boom");
    expect(logged()).toContain("sealed");
  });

  test("throws on Cloudflare Workers, which has no process to exit", async () => {
    vi.stubGlobal("navigator", { userAgent: "Cloudflare-Workers" });
    lib.serverEnv({ A: Config.String() });
    await expect(lib.bootCheck(async () => {}, providing({}))).rejects.toThrow("bootCheck failed");
    expect(exit).not.toHaveBeenCalled();
    expect(logged()).toContain("- A: missing");
  });

  test("only logs under next dev", async () => {
    vi.stubEnv("NODE_ENV", "development");
    lib.serverEnv({ A: Config.String() });
    await lib.bootCheck(async () => {}, providing({}));
    expect(exit).not.toHaveBeenCalled();
    expect(logged()).toContain("- A: missing");
  });
});

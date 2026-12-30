import { Config } from "effect";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";

import { publicEnv } from "../src/index.ts";

describe("publicEnv", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("returns plain decoded values", () => {
    const env = publicEnv({
      NEXT_PUBLIC_URL: ["https://a.example/x", Config.URL()],
      NEXT_PUBLIC_SIZE: [undefined, Config.Int().pipe(Config.withDefault(20))],
      NEXT_PUBLIC_NAMED: ["1", Config.Int("NEXT_PUBLIC_NAMED")],
    });
    expect(env.NEXT_PUBLIC_URL.host).toBe("a.example");
    expect(env).toMatchObject({ NEXT_PUBLIC_SIZE: 20, NEXT_PUBLIC_NAMED: 1 });
  });

  test("throws every problem at once", () => {
    const declare = () =>
      publicEnv({
        NEXT_PUBLIC_A: [undefined, Config.String()],
        NEXT_PUBLIC_B: ["x", Config.Int()],
      });
    expect(declare).toThrow(/NEXT_PUBLIC_A: missing\n.*NEXT_PUBLIC_B: Expected/);
  });

  describe("a variable declared without its value", () => {
    const declare = () => publicEnv({ NEXT_PUBLIC_A: Config.String() });
    const provided = Symbol.for("next-effect-env/public");
    afterEach(() => void Reflect.deleteProperty(globalThis, provided));

    test("is read from process.env in plain Node.js", () => {
      vi.stubEnv("NEXT_PUBLIC_A", "a");
      expect(declare()).toEqual({ NEXT_PUBLIC_A: "a" });
    });

    test("is read from what withEnv provides in a bundle", () => {
      vi.stubEnv("NEXT_RUNTIME", "");
      Reflect.set(globalThis, provided, { NEXT_PUBLIC_A: "b" });
      expect(declare()).toEqual({ NEXT_PUBLIC_A: "b" });
      Reflect.set(globalThis, provided, { NEXT_PUBLIC_A: undefined });
      expect(declare).toThrow("NEXT_PUBLIC_A: missing");
    });

    test.each(["", "nodejs", "edge"])("needs withEnv in a bundle (%j)", (runtime) => {
      vi.stubEnv("NEXT_RUNTIME", runtime);
      vi.stubEnv("NEXT_PUBLIC_A", "a");
      expect(declare).toThrow("NEXT_PUBLIC_A: wrap next.config with withEnv()");
    });
  });

  describe("a value that belongs to another variable", () => {
    const declare = () => publicEnv({ NEXT_PUBLIC_A: ["b", Config.String()] });

    test("is rejected during next build", () => {
      vi.stubEnv("NEXT_PHASE", "phase-production-build");
      vi.stubEnv("NEXT_PUBLIC_A", "a");
      expect(declare).toThrow("NEXT_PUBLIC_A: the value passed is not process.env.NEXT_PUBLIC_A");
    });

    // Set through `env` in next.config, so it never reaches process.env.
    test("is accepted when process.env does not have the key", () => {
      vi.stubEnv("NEXT_PHASE", "phase-production-build");
      expect(declare()).toEqual({ NEXT_PUBLIC_A: "b" });
    });

    test("is not checked at runtime, where the environment may differ", () => {
      vi.stubEnv("NEXT_PUBLIC_A", "a");
      expect(declare()).toEqual({ NEXT_PUBLIC_A: "b" });
    });
  });
});

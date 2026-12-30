import { Config, ConfigProvider, Effect, Exit, Layer, Redacted, Schema } from "effect";
import { describe, expect, test } from "vite-plus/test";

import { serverEnv } from "../src/server.ts";

const read = <A>(config: Config.Config<A>, env: Record<string, string>) =>
  Effect.runSync(config.parse(ConfigProvider.fromEnv({ env })));

const messageOf = (config: Config.Config<unknown>, env: Record<string, string>) =>
  Effect.runSync(Effect.flip(config.parse(ConfigProvider.fromEnv({ env })))).message;

describe("serverEnv", () => {
  test("decodes every field", () => {
    const env = serverEnv({
      TOKEN: Config.Redacted(),
      PORT: Config.Port(),
      URL: Config.URL(),
      MODE: Config.Literals(["a", "b"]),
    });
    const values = read(env, { TOKEN: "t", PORT: "80", URL: "https://a.example", MODE: "b" });
    expect(Redacted.value(values.TOKEN)).toBe("t");
    expect(values).toMatchObject({ PORT: 80, MODE: "b" });
    expect(values.URL.host).toBe("a.example");
  });

  test("reports every problem, not only the first", () => {
    const env = serverEnv({ A: Config.String(), B: Config.Int(), C: Config.Port() });
    const message = messageOf(env, { B: "x", C: "99999999" });
    expect(message).toContain("- A: missing");
    expect(message).toContain("- B: Expected");
    expect(message).toContain("- C: Expected");
  });

  test("keeps rejected values out of the message", () => {
    const secret = "hunter2";
    const env = serverEnv({
      INT: Config.Int(),
      NUMBER: Config.Number(),
      BOOLEAN: Config.Boolean(),
      PORT: Config.Port(),
      URL: Config.URL(),
      LITERALS: Config.Literals(["a", "b"]),
      DURATION: Config.Duration(),
      DATE: Config.Date(),
      LOG_LEVEL: Config.LogLevel(),
      JSON: Config.schema(Schema.fromJsonString(Schema.Struct({ a: Schema.String }))),
      SECRET: Config.schema(Schema.Redacted(Schema.String.check(Schema.isMinLength(20)))),
    });
    const keys = [
      "INT",
      "NUMBER",
      "BOOLEAN",
      "PORT",
      "URL",
      "LITERALS",
      "DURATION",
      "DATE",
      "LOG_LEVEL",
      "JSON",
      "SECRET",
    ];
    const message = messageOf(env, Object.fromEntries(keys.map((key) => [key, secret])));
    for (const key of keys) expect(message).toContain(`- ${key}: `);
    expect(message).not.toContain(secret);
  });

  describe("names", () => {
    test("a config that names itself keeps the name", () => {
      const env = serverEnv({ url: Config.String("DATABASE_URL"), port: Config.Port("DB_PORT") });
      expect(read(env, { DATABASE_URL: "u", DB_PORT: "1" })).toEqual({ url: "u", port: 1 });
      expect(messageOf(env, {})).toContain("- DATABASE_URL: missing");
    });

    // Nesting blindly would read DB_POOL_DB_POOL and fall back to the default.
    test("a default never hides a variable that is set", () => {
      const env = serverEnv({ DB_POOL: Config.Int("DB_POOL").pipe(Config.withDefault(10)) });
      expect(read(env, { DB_POOL: "99" })).toEqual({ DB_POOL: 99 });
      expect(read(env, {})).toEqual({ DB_POOL: 10 });
    });

    test("nested configs and structs read the joined name", () => {
      const env = serverEnv({
        host: Config.nested(Config.String("HOST"), "DB"),
        REDIS: Config.schema(Schema.Struct({ HOST: Schema.String, PORT: Schema.FiniteFromString })),
      });
      expect(read(env, { DB_HOST: "h", REDIS_HOST: "r", REDIS_PORT: "6379" })).toEqual({
        host: "h",
        REDIS: { HOST: "r", PORT: 6379 },
      });
      expect(messageOf(env, { DB_HOST: "h", REDIS_HOST: "r" })).toContain("REDIS");
    });
  });

  test("optional and constant fields", () => {
    const env = serverEnv({
      OPT: Config.option(Config.String()),
      DEF: Config.Int().pipe(Config.withDefault(1)),
      CONST: Config.succeed("c"),
    });
    expect(read(env, {})).toMatchObject({ OPT: { _tag: "None" }, DEF: 1, CONST: "c" });
    expect(messageOf(env, { DEF: "x" })).toContain("- DEF: Expected");
  });

  test("an empty value counts as missing", () => {
    const env = serverEnv({ A: Config.Redacted(), B: Config.Int().pipe(Config.withDefault(1)) });
    expect(messageOf(env, { A: "", B: "" })).toMatch(/- A: missing$/);
    expect(read(env, { A: "a", B: "" }).B).toBe(1);
  });

  test("a default outside serverEnv() does not hide problems", () => {
    const env = serverEnv({ A: Config.String() }).pipe(Config.withDefault({ A: "fallback" }));
    expect(messageOf(env, {})).toContain("- A: missing");
  });

  test("reads the ConfigProvider of the running effect", async () => {
    const env = serverEnv({ PORT: Config.Port() });
    const provide = (PORT: string) =>
      Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: { PORT } })));
    expect(await Effect.runPromise(env.pipe(provide("1")))).toEqual({ PORT: 1 });
    expect(await Effect.runPromise(env.pipe(provide("2")))).toEqual({ PORT: 2 });
  });

  test("fails a layer with a typed ConfigError", async () => {
    const env = serverEnv({ A: Config.String() });
    const layer = Layer.effectDiscard(env).pipe(
      Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env: {} }))),
    );
    const exit = await Effect.runPromiseExit(Effect.void.pipe(Effect.provide(layer)));
    expect(Exit.isFailure(exit)).toBe(true);
    const error = await Effect.runPromise(Effect.flip(Effect.void.pipe(Effect.provide(layer))));
    expect(error).toBeInstanceOf(Config.ConfigError);
  });

  test("reports a failing provider for the variable it was asked for", () => {
    const broken = ConfigProvider.make(() =>
      Effect.fail(new ConfigProvider.SourceError({ message: "vault is sealed" })),
    );
    const error = Effect.runSync(Effect.flip(serverEnv({ A: Config.String() }).parse(broken)));
    expect(error.message).toContain("- A: vault is sealed");
  });
});

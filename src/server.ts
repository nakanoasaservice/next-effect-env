import { Config, ConfigProvider, Effect, Layer, Result } from "effect";

import { type Fields, format, inspect, type Values } from "./fields.ts";

type ServerFields<F> = {
  readonly [K in keyof F]: K extends `NEXT_PUBLIC_${string}`
    ? `${K} is public: declare it with publicEnv()`
    : F[K];
};

const declared = new Set<Config.Config<Result.Result<unknown, ReadonlyArray<string>>>>();

/**
 * Declares server-only environment variables next to the code that uses them.
 *
 * The result is an ordinary `Config`: `yield*` it, compose it, or swap the
 * `ConfigProvider` in tests. Unlike `Config.all` it reports every problem, not
 * just the first, and {@link bootCheck} can validate it before it is used.
 *
 * A config without a name is read from its key; a config with a name keeps it.
 *
 * @example
 * ```ts
 * const env = serverEnv({
 *   DATABASE_URL: Config.Redacted(),
 *   DB_POOL: Config.Int().pipe(Config.withDefault(10)),
 * });
 * ```
 */
export const serverEnv = <const F extends Fields>(
  fields: F & ServerFields<F>,
): Config.Config<Values<F>> => {
  const inspected = inspect<F>(fields);
  declared.add(inspected);
  return Config.flatMap(
    inspected,
    Result.match({
      onSuccess: (values) => Config.succeed(values),
      onFailure: (problems) =>
        Config.fail(
          new ConfigProvider.SourceError({
            message: format("Invalid environment variables", problems),
          }),
        ),
    }),
  );
};

/**
 * Validates every {@link serverEnv} declaration reachable from the modules `load`
 * imports, and exits the process if any variable is missing or invalid. Layers
 * are not built, so nothing connects anywhere.
 *
 * Call it from `register()` in `instrumentation.ts`. Throwing there is not
 * enough: Next.js keeps the process alive and answers every request with a 500.
 * Under `next dev` problems are only logged, so the server survives an edit.
 * Cloudflare Workers has no process to exit, so there it does throw.
 *
 * @param load Imports the module that composes your layers.
 * @param provider The `ConfigProvider` layer your runtime uses, if not the default.
 */
export const bootCheck = async (
  load: () => Promise<unknown>,
  provider: Layer.Layer<never, unknown> = Layer.empty,
): Promise<void> => {
  try {
    await load();
    const results = await Effect.runPromise(
      Effect.all([...declared]).pipe(Effect.provide(provider)),
    );
    const problems = new Set(results.flatMap((r) => (Result.isFailure(r) ? r.failure : [])));
    if (problems.size === 0) return;
    console.error(format("Invalid environment variables", [...problems]));
  } catch (error) {
    console.error("Could not check environment variables:", error);
  }
  if (process.env.NODE_ENV === "development") return;
  // There, process.exit() ends the request that called it. Some versions of the runtime
  // then leave `register()` pending, and every later request waits for it.
  if (globalThis.navigator?.userAgent === "Cloudflare-Workers") {
    throw new Error("bootCheck failed. The log says why.");
  }
  process.exit(1);
};

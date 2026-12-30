import { Config, ConfigProvider, Effect, Option, Result } from "effect";

export type Fields = Readonly<Record<string, Config.Config<any>>>;

export type Values<F> = {
  readonly [K in keyof F]: F[K] extends Config.Config<infer A> ? A : never;
};

/** The first path a config reads: `[]` when it has no name of its own. */
const firstPath = (config: Config.Config<unknown>): ConfigProvider.Path | undefined => {
  let first: ConfigProvider.Path | undefined;
  const recorder = ConfigProvider.make((path) => {
    first ??= path;
    return Effect.succeed(undefined);
  });
  Effect.runSyncExit(config.parse(recorder));
  return first;
};

/**
 * `Config.Int()` is read from its key, `Config.Int("DB_POOL")` from "DB_POOL".
 *
 * Nesting a config that already has a name would look up DB_POOL_DB_POOL, and
 * `Config.withDefault` would then silently hide the variable that is set.
 */
const resolveName = (key: string, config: Config.Config<unknown>) => {
  const path = firstPath(config);
  return path?.length === 0
    ? { name: key, config: Config.nested(config, key) }
    : { name: path?.join("_") ?? key, config };
};

const describe = (error: Config.ConfigError): string =>
  error.cause.message.replace(/\s+/g, " ").trim();

/**
 * Decodes every field and reports every problem. `Config.all` and
 * `Config.schema` stop at the first one.
 */
export const inspect = <F extends Fields>(
  fields: F,
): Config.Config<Result.Result<Values<F>, ReadonlyArray<string>>> => {
  const settled = Object.entries(fields).map(([key, field]) => {
    const { name, config } = resolveName(key, field);
    return Config.option(config).pipe(
      // `Config.option` is None only for absent data; invalid data still fails.
      Config.map(
        Option.match({
          onNone: () => Result.fail(`${name}: missing`),
          onSome: (value): Result.Result<readonly [string, unknown], string> =>
            Result.succeed([key, value]),
        }),
      ),
      Config.orElse((error) => Config.succeed(Result.fail(`${name}: ${describe(error)}`))),
    );
  });
  return Config.map(Config.all(settled), (results) => {
    const problems = results.filter(Result.isFailure).map((result) => result.failure);
    return problems.length > 0
      ? Result.fail(problems)
      : Result.succeed(
          Object.fromEntries(results.filter(Result.isSuccess).map((r) => r.success)) as Values<F>,
        );
  });
};

export const format = (title: string, problems: ReadonlyArray<string>): string =>
  [title, ...problems.map((problem) => `  - ${problem}`)].join("\n");

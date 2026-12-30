import { type Config, ConfigProvider, Effect, Result } from "effect";

import { format, inspect } from "./fields.ts";

type Pair = readonly [value: string | undefined, config: Config.Config<any>];
type Entry = Config.Config<any> | Pair;

type PublicFields<F> = {
  readonly [K in keyof F]: K extends `NEXT_PUBLIC_${string}`
    ? F[K]
    : `${K & string} must start with NEXT_PUBLIC_`;
};

type PublicValues<F> = {
  readonly [K in keyof F]: F[K] extends
    | Config.Config<infer A>
    | readonly [unknown, Config.Config<infer A>]
    ? A
    : never;
};

/**
 * Declares public environment variables. Next.js inlines them at build time, so
 * they are constants: this returns plain values and throws if any is invalid.
 *
 * With `withEnv` in next.config a `Config` is enough. Without it, pair the config
 * with its value, and write `process.env.NEXT_PUBLIC_…` out in full: Next.js only
 * inlines the literal expression.
 *
 * @example
 * ```ts
 * export const env = publicEnv({
 *   NEXT_PUBLIC_API_URL: Config.URL(),
 *   NEXT_PUBLIC_MAP_URL: [process.env.NEXT_PUBLIC_MAP_URL, Config.URL()],
 * });
 * ```
 */
export const publicEnv = <const F extends Readonly<Record<string, Entry>>>(
  fields: F & PublicFields<F>,
): PublicValues<F> => {
  const pairs = Object.entries<Entry>(fields).map(
    ([key, entry]) => [key, isPair(entry) ? entry : ([read(key), entry] as const)] as const,
  );
  const values = Object.fromEntries(pairs.map(([key, [value]]) => [key, value]));
  const configs = Object.fromEntries(pairs.map(([key, [, config]]) => [key, config]));
  const result = Effect.runSync(inspect(configs).parse(ConfigProvider.fromEnvRecord(values)));
  const problems = [...mismatches(values), ...(Result.isFailure(result) ? result.failure : [])];
  if (problems.length > 0)
    throw new Error(format("Invalid public environment variables", problems));
  return Result.getOrThrow(result) as PublicValues<F>;
};

/**
 * Finds keys paired with another variable's value. Only during `next build`:
 * later the real environment may differ from what was inlined.
 */
const mismatches = (values: Record<string, string | undefined>): Array<string> => {
  if (typeof window !== "undefined" || process.env.NEXT_PHASE !== "phase-production-build") {
    return [];
  }
  return Object.entries(values).flatMap(([key, value]) => {
    const actual = process.env[key];
    return actual === undefined || actual === value
      ? []
      : [`${key}: the value passed is not process.env.${key}`];
  });
};

const isPair = (entry: Entry): entry is Pair => Array.isArray(entry);

/** The value of a variable declared without one. */
const read = (key: string): string | undefined => {
  // Set by the loader that `withEnv` registers.
  const values = (globalThis as { [provided]?: Record<string, string | undefined> })[provided];
  if (values !== undefined && key in values) return values[key];
  // Next.js defines this in everything it runs or bundles, for the browser as "".
  if (process.env.NEXT_RUNTIME === undefined) return process.env[key];
  throw new Error(
    `${key}: wrap next.config with withEnv(), or with Vite add the nextEffectEnv() plugin, ` +
      `and declare it in a file that matches. Or write [process.env.${key}, …]`,
  );
};

const provided = Symbol.for("next-effect-env/public");

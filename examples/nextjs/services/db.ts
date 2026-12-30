import { Config, Context, Effect, Layer, Redacted } from "effect";
import { serverEnv } from "@nakanoaas/next-effect-env/server";

const env = serverEnv({
  DATABASE_URL: Config.Redacted(),
  DB_POOL: Config.Int().pipe(Config.withDefault(10)),
});

export class Db extends Context.Service<Db, { readonly describe: string }>()("Db") {
  static readonly layer = Layer.effect(
    Db,
    Effect.gen(function* () {
      const { DATABASE_URL, DB_POOL } = yield* env;
      console.log("Connecting to the database");
      const { host } = new URL(Redacted.value(DATABASE_URL));
      return { describe: `${host}, pool of ${DB_POOL}` };
    }),
  );
}

import { Config, Context, Effect, Layer } from "effect";
import { serverEnv } from "@nakanoaas/next-effect-env/server";

// Configs that already have a name keep it, so the keys can be anything.
const env = serverEnv({
  token: Config.Redacted("MAIL_TOKEN"),
  port: Config.Port("MAIL_PORT"),
});

export class Mail extends Context.Service<Mail, { readonly describe: string }>()("Mail") {
  static readonly layer = Layer.effect(
    Mail,
    Effect.map(env, ({ port, token }) => ({ describe: `port ${port}, token ${token}` })),
  );
}

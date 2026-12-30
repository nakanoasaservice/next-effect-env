import { Effect } from "effect";
import { connection } from "next/server";

import { runtime } from "../runtime";
import { Db } from "../services/db";
import { Mail } from "../services/mail";

const program = Effect.gen(function* () {
  const db = yield* Db;
  const mail = yield* Mail;
  return { db: db.describe, mail: mail.describe };
});

export default async function Page() {
  await connection(); // render per request, so the build needs no server variables
  const { db, mail } = await runtime.runPromise(program);
  return (
    <ul>
      <li>{`db: ${db}`}</li>
      <li>{`mail: ${mail}`}</li>
    </ul>
  );
}

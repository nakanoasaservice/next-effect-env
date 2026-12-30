import { connection } from "next/server";

import { Map } from "./map";

export default async function Page() {
  await connection();
  return <Map />;
}

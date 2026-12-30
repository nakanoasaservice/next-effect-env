import { Config } from "effect";
import { publicEnv } from "@nakanoaas/next-effect-env";

export const env = publicEnv({
  NEXT_PUBLIC_MAP_URL: Config.URL(),
  NEXT_PUBLIC_MAP_ZOOM: Config.Int().pipe(Config.withDefault(10)),
});

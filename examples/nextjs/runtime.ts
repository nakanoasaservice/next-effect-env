import { Layer, ManagedRuntime } from "effect";

import { Db } from "./services/db";
import { Mail } from "./services/mail";

export const runtime = ManagedRuntime.make(Layer.mergeAll(Db.layer, Mail.layer));

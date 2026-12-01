import { toNextJsHandler } from "better-auth/next-js";

import { auth } from "~/server/auth";
import { withFlush } from "~/server/observability/sdk/flush";

const handlers = toNextJsHandler(auth.handler);

export const GET = withFlush(handlers.GET);
export const POST = withFlush(handlers.POST);

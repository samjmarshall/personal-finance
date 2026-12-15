import { services } from "~/server/api/services";
import { auth } from "~/server/auth";

/**
 * No raw DB handle: procedures reach data only through `services` (adr022).
 *
 * @see https://trpc.io/docs/server/context
 */
export const createTRPCContext = async (opts: { headers: Headers }) => {
	const session = await auth.api.getSession({
		headers: opts.headers,
	});

	return {
		session,
		services: services(),
		...opts,
	};
};

export type Context = Awaited<ReturnType<typeof createTRPCContext>>;

import { env } from "~/env";

/** Offers users this deployment's source, as AGPL section 13 asks of changed copies (adr034). */
export function SourceLink() {
	return (
		<a
			className="inline-block scroll-mb-2 rounded px-2 py-1 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
			href={env.SOURCE_CODE_URL}
			rel="noreferrer"
			target="_blank"
		>
			Source code <span className="sr-only">(opens in new tab)</span>
		</a>
	);
}

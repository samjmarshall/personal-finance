/**
 * Lazy singleton: `build` runs on the first call, never at definition. A throw
 * caches nothing, so the next call retries.
 */
export function once<T>(build: () => T): () => T {
	// Boxed so a built `undefined` / `null` still counts as built.
	let built: { value: T } | undefined;

	return () => {
		built ??= { value: build() };

		return built.value;
	};
}

import { describe, expect, it, vi } from "vitest";
import { once } from "./once";

describe("once", () => {
	it("never builds at definition", () => {
		const build = vi.fn(() => ({}));
		once(build);
		expect(build).not.toHaveBeenCalled();
	});

	it("builds on the first call and returns the same reference after", () => {
		const build = vi.fn(() => ({}));
		const get = once(build);
		const first = get();
		expect(get()).toBe(first);
		expect(get()).toBe(first);
		expect(build).toHaveBeenCalledTimes(1);
	});

	it("caches a falsy value", () => {
		const build = vi.fn(() => null);
		const get = once(build);
		get();
		expect(get()).toBeNull();
		expect(build).toHaveBeenCalledTimes(1);
	});

	it("caches nothing when build throws, so the next call builds again", () => {
		const build = vi
			.fn<() => string>()
			.mockImplementationOnce(() => {
				throw new Error("boom");
			})
			.mockImplementationOnce(() => "built");
		const get = once(build);
		expect(get).toThrow("boom");
		expect(get()).toBe("built");
		expect(get()).toBe("built");
		expect(build).toHaveBeenCalledTimes(2);
	});
});

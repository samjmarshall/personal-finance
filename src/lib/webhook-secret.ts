// No imports: src/env.ts loads this file outside the app's module resolution.

/**
 * A Svix signing secret Resend's verifier can decode: `whsec_` + base64 (padding
 * optional, at least 4 chars). A well-formed but wrong secret still passes.
 */
export const WEBHOOK_SECRET_PATTERN = /^whsec_[A-Za-z0-9+/]{4,}={0,2}$/;

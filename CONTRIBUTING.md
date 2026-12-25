# Contributing

Thanks for helping. Only the maintainer pushes to `main`. Everyone else works through pull requests:

1. Fork the repo and create a branch.
2. Make your change. Keep the existing style and folder layout.
3. Add or update tests in `tests/` and run `npm test` (Node 20+).
4. Open a pull request with what changed and why.

Rules:
- Never commit personal data. Your details go in `knowledge.local.js` / `sheets.local.js` (git ignored).
- Never commit secrets (API keys, tokens, `.pem` files).
- The agent must never solve CAPTCHAs, type passwords, accept terms, or click the final Submit.
- Deterministic logic for anything checkable; the on-device model only for messy language.

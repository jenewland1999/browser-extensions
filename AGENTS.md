# Agent Instructions

## Package Management

- Use pnpm. Do not use npm or Yarn.
- Keep dependencies pinned to exact versions.
- Use pnpm workspaces and Turborepo for extension packages and tasks.
- Keep each extension under `extensions/<extension-name>`.
- Avoid runtime dependencies unless extension cannot reasonably work without
  them.

## Validation

- Run `pnpm validate` after code or documentation changes.
- Before making any commit, run `pnpm validate` and confirm it passes.
- Do not commit generated `dist/` or browser-generated `_metadata/` files.

## Commits

- Use Conventional Commits.
- Format: `<type>(optional-scope): <description>`.
- Common types: `feat`, `fix`, `docs`, `test`, `build`, `ci`, `chore`, and
  `refactor`.
- Keep descriptions concise, imperative, and lowercase.
- Do not amend or create commits unless user explicitly requests it.

## Extension Security

- Keep host permissions limited to exact hosts required by each extension.
- Do not add remote code, telemetry, analytics, or network fetches.
- Write extension runtime code in strict TypeScript and compile it to readable,
  unminified JavaScript.
- Keep store distribution unlisted and approval-gated. Never publish from a push or pull request.

## Engineering principles

- Always use braces for control flow, including single statements. Write new tests in TypeScript.

- Use a kebab-case slug for the folder, package suffix, artefacts and internal identifiers. Use the manifest name in user-facing text. Preserve Tessera’s independent branding.
- Treat imported files, messages and persisted data as untrusted. Bound work before allocation, validate at entry and keep sensitive data out of logs.
- Preserve keyboard access, visible focus, accessible names, status feedback and recovery from interrupted operations. Use British English.
- Measure shipped JavaScript and ZIP size. Prefer native APIs and small shared helpers. Justify dependencies with measured benefit, permissions, licensing and cost.
- Test error paths, offline operation and unexpected requests. Keep automatic canaries separate from owner-approved production releases. Never submit the single-instance ServiceNow integration to the store.

# AGENTS.md

Guidelines for AI agents and contributors working in this repository.

## Project

- Monorepo managed with **pnpm workspaces** and **Turborepo**.
- `apps/` contains deployable applications. `packages/` contains shared code consumed by apps.
- `DESIGN_SYSTEM.md` is the visual source of truth for any UI work. Read it before building or changing interfaces.
- Package manager: `pnpm` only. Never use `npm` or `yarn`, and never commit other lockfiles.

## Language

- All code is written in **English**: identifiers, file names, commit messages, comments, and logs.
- User-facing copy is in **Rioplatense Spanish** with `es-AR` formatting, as defined in `DESIGN_SYSTEM.md`.

## Code style

- Code must be **self-explanatory**. Prefer clear names and small functions over comments.
- Comments explain **why**, never **what**. Only add them for non-obvious decisions, workarounds, or business rules. No commented-out code.
- Names are descriptive and unabbreviated: `fetchPortfolioBalance`, not `getBal`. Booleans read as questions: `isLoading`, `hasError`.
- Keep functions focused on one responsibility. Prefer early returns over nested conditionals.
- Prefer pure functions and immutable data. Isolate side effects (I/O, network, storage) at the edges.
- TypeScript in `strict` mode. No `any`; use `unknown` and narrow it. Avoid non-null assertions (`!`) and type casts unless unavoidable.
- Do not add dependencies without a clear need. Prefer the platform and existing packages first.
- Match the conventions of surrounding code over personal preference.

## Module architecture

Organize code by **feature/domain**, not by technical type.

```
apps/<app>/src/
├── modules/
│   └── <feature>/
│       ├── components/
│       ├── hooks/
│       ├── services/
│       ├── types.ts
│       └── index.ts      # public API of the module
├── shared/               # app-wide utilities, not tied to a feature
└── ...
```

- Each module exposes its public API through `index.ts`. Other modules import only from there, never from internal paths.
- Modules must not have circular dependencies. If two modules need the same code, move it to `shared/` or to a package.
- Code used by more than one app goes into `packages/<name>` and is imported by its package name (e.g. `@iol/ui`), never through relative paths across workspace boundaries.
- Packages are scoped under `@iol/`, and each one has a single clear purpose.
- Keep business logic out of UI components; put it in services or hooks inside the module.

## Quality checks

Before considering a task done, run from the repo root:

```sh
pnpm lint
pnpm typecheck
pnpm build
```

- All checks must pass with no errors. Fix the root cause; do not silence rules with `eslint-disable`, `@ts-ignore`, or `@ts-expect-error` unless there is a justified, commented reason.
- Do not reformat unrelated code or change linter/formatter configuration without being asked.
- To scope a check to one workspace: `pnpm turbo run <task> --filter=<package>`.

## Testing

- **Do not over-test.** Add tests only where they add real value: business logic, calculations (amounts, rates, dates), parsing, and critical flows.
- Do not write tests for trivial code, simple rendering, getters, or third-party behavior.
- Prefer a few meaningful tests over many shallow ones. Test behavior, not implementation details.
- When fixing a bug in non-trivial logic, add a test that reproduces it.
- Run `pnpm test` if the changed code has tests.

## Git

- Before starting any change, run `git pull origin main` to work on the latest code and avoid merge conflicts.
- Multiple sessions may be working on this repository in parallel. Do each change in its own git worktree and branch, created from an up-to-date `origin/main`, so it never touches another session's uncommitted work. Remove the worktree once the change is merged.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`, `test:`.
- Keep commits small and focused on a single change.
- Never commit secrets, `.env` files, or build artifacts.

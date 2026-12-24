## Code style

Within each scope, keep statements that serve the same purpose together.
Separate groups with a blank line when the purpose changes, such as between validation, data preparation, and persistence.

Before editing code, read the code you’ll change, its callers, and the closest implementation of similar behavior in the same package. Follow the relevant conventions for naming, module boundaries, state ownership, and error handling. Reuse an existing helper when it already owns the behavior you need.

Before finishing, compare your diff with the reference implementation. In your summary, name the file or symbol you used as a reference and explain any intentional departure from its conventions. If you found no suitable precedent, say where you looked.

## React and UI

- Declare React components as named functions with a single `props` parameter. Define the props type inline, as in `function Component(props: { title: string })`. If the inline type makes the signature hard to read, define a named type and use it in `function Component(props: ComponentProps)`. Access props through `props` and never destructure the parameter.
- Prefer native HTML semantics and add `aria-*` props only when needed for accessibility.
- Use `<div>` for generic wrappers. Reserve `<span>` for cases that require an inline wrapper, and use other elements or components where appropriate.

## Agent skills

### Version control

Before branch operations, creating or editing commits, or syncing with a remote, read `docs/agents/version-control.md`.

### Issue tracker

Track issues and specs in GitHub Issues for `WerdoxDev/Huginn`. Before reading or publishing tickets, read `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default triage labels. Before triaging issues, read `docs/agents/triage-labels.md`.

### Domain docs

Use a single-context layout: root `GLOSSARY.md` and `docs/adr/`. Before exploring the codebase, read `docs/agents/domain.md`.

### Tests

Write or modify tests only when the user explicitly requests tests for the feature or fix being worked on.

Run server tests that exercise database behavior or depend on a database, directly or indirectly, only when the user explicitly asks you to run them.

Before writing, modifying, or running tests, read `docs/agents/testing.md`.

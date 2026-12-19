# Pieceglade

Edit shared project instructions here. Claude Code and Gemini CLI import this file.

## Product and design

Use [spec #1](https://github.com/smartalex32/Pieceglade/issues/1) for v1.0 scope and behaviour. Use the [final design screens](docs/design/pieceglade-final-design-screens.pdf) for visual references. Page numbers in the spec count the cover as page 1.

## Agent skills

### Choosing skills

Read each skill’s `SKILL.md` before using it. Choose only the skills relevant to the task.

- Use `ponytail` for every coding task. Reuse existing code and make the smallest complete change that preserves validation, accessibility and test coverage.
- Use `caveman` for concise internal notes and handoffs. Keep user-facing copy, docs and PRs clear and complete.
- Prefer Matt Pocock’s `implement` for tickets, `tdd` for behavioural tests, `diagnosing-bugs` for fixes, `codebase-design` and `domain-modeling` for design decisions, and `code-review` and `pr` for delivery.
- Use specialist skills for UI, accessibility, animation, performance or Cloudflare when relevant. Compare UI changes with the corresponding design screens.

### Issue tracker

Pieceglade tracks issues and specs in GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default Matt Pocock triage labels. See `docs/agents/triage-labels.md`.

### Domain docs

Pieceglade uses a single context with a root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.

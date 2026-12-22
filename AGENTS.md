# Project context tools

Graphify is installed for this project; its skill is in `.agents/skills/graphify/SKILL.md`.

- For architecture, dependency tracing or impact analysis, query the existing graph first: `npm run graph -- query "RealtimeController GameStore"` or `npm run graph -- explain "GameStore"`.
- After source/schema changes, refresh with `npm run graph:build`. If the graph does not exist, build it before a broad architecture investigation; a targeted lookup may use `rg` directly.
- Always verify graph findings against source and tests. Inferred edges are navigation hints, not proof of runtime behavior.
- The project launcher uses `.tools/graphify`, not a global CLI. Run `npm run graph:setup` once after checkout. The default build is local code-only extraction; semantic document extraction is not enabled.
- Keep dependencies, generated build files, local environment files and test database data out of the graph. See the exclusions in `scripts/graphify.mjs`.
- Graphify is developer tooling. Game build/test/server commands must not require Python or Graphify.

## Close out every change

When a task changes project files, update `HANDOFF.md` before finishing. Record what changed, what was verified, and what remains or should happen next. Review the diff, commit the scoped work and push it to the project's GitHub remote. The current target is `origin/main` at `maihoangdanh/game-xach`. Verify the remote received the commit. If GitHub rejects the push, retain the local commit and report the cause and commit ID.

Keep local secrets, PostgreSQL dumps, generated dependencies and unrelated work out of the commit. Use a normal push and preserve remote history. See the checklist in `HANDOFF.md`.

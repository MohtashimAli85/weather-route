@AGENTS.md

Read README.md first: it holds the requirements, risk rules, API details (HeiGIT base URLs changed), design decisions and what is already built.

- Next.js is 16: check the relevant guide in node_modules/next/dist/docs/ before writing Next.js code instead of relying on memory.
- No code comments unless essential.
- Never add Co-Authored-By or any Claude attribution to commits or PRs.
- Never commit .env.local or any API key. The key is ORS_API_KEY.
- The modules in backend/engine are tested and own the risk, sampling and ranking logic. Call them, don't reimplement them. Add tests with any change.
- Delegate coding to subagents with model haiku, escalate to sonnet only if haiku falls short.

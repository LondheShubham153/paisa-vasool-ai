# Agent instructions

- Read [BEST_PRACTICES.md](BEST_PRACTICES.md) before designing or changing billing, AI, authentication, or deployment behavior. Use [README.md](README.md) for setup and rehearsal.
- Default to sample mode for development and tests. Use live billing only for authorized checks. Keep live billing scope and credentials server-side. Publish fictional data only.
- Preserve the direct Cost Explorer path and the verified-report requirement for AI cost figures. Use the report's recorded month, metric, and charge filter when comparing results.

| Check | Command |
| --- | --- |
| TypeScript | `npm run check` |
| Tests | `npm test` |
| Production build | `npm run build` |

@BEST_PRACTICES.md

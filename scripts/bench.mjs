import { spawnSync } from 'node:child_process'
const result = spawnSync(
  process.execPath,
  ['node_modules/@playwright/test/cli.js', 'test', 'tests/bench.spec.ts'],
  { stdio: 'inherit', env: { ...process.env, BENCH: '1' } },
)
process.exitCode = result.status ?? 1

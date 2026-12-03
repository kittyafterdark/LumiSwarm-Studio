import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { frontendSources } from './frontend-sources.mjs'

// Check the same compilation units as build.mjs, not the shared-scope fragments.
const temporary = await mkdtemp(join(resolve('.'), '.swarm-types-'))
try {
  for (const [name, paths] of [['frontend', frontendSources], ['backend', ['src/updates/notice.ts', 'src/updates/backend.ts', 'src/state/prompt-families.ts', 'src/state/recipes.ts', 'src/state/finalize.ts', 'src/state/reference-adapters.ts', 'src/state/tool-settings.ts', 'src/state/expression-set.ts', 'src/state/cast-presentations.ts', 'src/state/cast.ts', 'src/state/stage-cues.ts', 'src/academy/catalog.ts', 'src/academy/payload.generated.ts', 'src/academy/backend.ts', 'src/inline/packets.ts', 'src/backend.ts', 'src/workflows/postproduction.ts', 'src/workflows/reference-adapters.ts', 'src/workflows/tool-settings.ts']]]) {
    await writeFile(join(temporary, `${name}.ts`), (await Promise.all(paths.map(path => readFile(resolve(path), 'utf8')))).join('\n'))
  }
  const compiler = process.env.STUDIO_TSC || resolve('node_modules/typescript/bin/tsc')
  const result = spawnSync(process.execPath, [compiler, '--ignoreConfig', '--noEmit', '--strict', '--skipLibCheck', '--target', 'ESNext', '--module', 'ESNext', '--moduleResolution', 'bundler', '--lib', 'ESNext,DOM,DOM.Iterable', join(temporary, 'frontend.ts'), join(temporary, 'backend.ts')], { stdio: 'inherit', cwd: temporary })
  process.exitCode = result.status ?? 1
} finally {
  await rm(temporary, { recursive: true, force: true })
}


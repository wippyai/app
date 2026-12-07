// Prepare the pure Wippy CLI harness under .local. No app state is copied.
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const target = path.join(root, '.local', 'tmp', 'tmp-ultraviolet-tests')
// Use the active local module when present, otherwise its installed sources.
const workspace = await readFile(path.join(root, '.wippy.workspace.yaml'), 'utf8').catch(error => {
  if (error.code === 'ENOENT') return ''
  throw error
})
const scalar = workspace.match(/^\s*wippy\/dashboards:[ \t]*(.+)$/m)?.[1]?.trim()
// Match make.ps1: quoted values end at the closing quote; plain values
// end before a whitespace-prefixed YAML comment. Inner spaces stay.
const replacement = scalar?.match(/^"([^"]*)"|^'([^']*)'/)?.slice(1).find(value => value !== undefined)
  ?? scalar?.replace(/\s+#.*$/, '').trim()
const moduleRoot = path.resolve(root, process.env.DASHBOARDS_DIR || replacement || path.join(root, '.wippy', 'vendor', 'wippy', 'dashboards'))
console.log(`Ultraviolet test module: ${moduleRoot}`)
const files = [
  ['test/demo_ultraviolet/wippy.lock', 'wippy.lock'],
  ['test/demo_ultraviolet/_index.yaml', 'src/tests/_index.yaml'],
  ['test/demo_ultraviolet/dataset_test.lua', 'src/tests/dataset_test.lua'],
  ['src/demo_actor/ultraviolet.lua', 'src/tests/ultraviolet.lua'],
  ['src/demo_actor/specs.lua', 'src/tests/specs.lua'],
  ['src/demo_actor/build.lua', 'src/tests/build.lua'],
  ['test/demo_ultraviolet/publish_stub.lua', 'src/tests/publish_stub.lua'],
  ...['seed.lua', 'dataset.lua', 'points.lua', '_index.yaml'].map(name =>
    [`src/demo_ultraviolet/${name}`, `src/demo_ultraviolet/${name}`]),
  ...['board.lua', 'claims.lua', 'shape.lua', 'frame.lua', 'layout.lua', 'check/util.lua', 'check/layout.lua'].map(name =>
    [path.join(moduleRoot, 'src', name), `src/module/${name}`]),
  [path.join(moduleRoot, 'src/components/_index.yaml'), 'src/components/_index.yaml'],
]
// Read every prerequisite before writing the harness.
const inputs = await Promise.all(files.map(async ([source, destination]) => {
  const input = path.resolve(root, source)
  return { input, destination, bytes: await readFile(input) }
}))
for (const { input, destination, bytes } of inputs) {
  const output = path.join(target, destination)
  await mkdir(path.dirname(output), { recursive: true })
  await copyFile(input, output)
  if (!bytes.equals(await readFile(output))) throw new Error(`Test harness copy differs: ${destination}`)
}
console.log(`Prepared ${files.length} byte-verified inputs in .local/tmp/tmp-ultraviolet-tests`)

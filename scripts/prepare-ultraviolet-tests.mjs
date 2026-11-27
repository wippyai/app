// Prepare the pure Wippy CLI harness under .local. No app state is copied.
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const target = path.join(root, '.local', 'tmp', 'tmp-ultraviolet-tests')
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
]
for (const [source, destination] of files) {
  const output = path.join(target, destination)
  await mkdir(path.dirname(output), { recursive: true })
  await copyFile(path.join(root, source), output)
  const [original, copied] = await Promise.all([readFile(path.join(root, source)), readFile(output)])
  if (!original.equals(copied)) throw new Error(`Test harness copy differs: ${destination}`)
}
console.log(`Prepared ${files.length} byte-verified inputs in .local/tmp/tmp-ultraviolet-tests`)

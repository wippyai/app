const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')

/** The vendor digest identifies the exact published version pinned by the lock. */
function assertLockedVendor(module, root = resolve(__dirname, '..')) {
  if (!['session', 'agent'].includes(module))
    throw new Error('Expected module name: session or agent')
  const remedy = `Run wippy install in ${root} before launching this cell.`
  const lock = readFileSync(resolve(root, 'wippy.lock'), 'utf8')
  const entries = [...lock.matchAll(new RegExp(`^    - name: wippy/${module}\\r?\\n      version: ([^\\r\\n]+)\\r?\\n      hash: ([a-f0-9]{64})$`, 'gm'))]
  const directories = [...lock.matchAll(/^    modules: ([^\r\n]+)$/gm)]
  if (entries.length !== 1 || directories.length !== 1)
    throw new Error(`Cannot identify wippy/${module} and its vendor directory in wippy.lock. ${remedy}`)
  const [, version, hash] = entries[0]
  const metadataPath = resolve(root, directories[0][1].trim(), 'vendor', 'wippy', module, '.wippy-module.yaml')
  let metadata
  try { metadata = readFileSync(metadataPath, 'utf8') }
  catch (error) {
    throw new Error(`Cannot read unpacked wippy/${module} ${version} metadata. ${remedy}`, { cause: error })
  }
  const digests = [...metadata.matchAll(/^digest: ([a-f0-9]{64})$/gm)]
  if (digests.length !== 1 || digests[0][1] !== hash)
    throw new Error(`Unpacked wippy/${module} does not match wippy.lock version ${version}. ${remedy}`)
  return version
}

module.exports = { assertLockedVendor }

if (require.main === module) {
  const modules = process.argv.slice(2)
  if (!modules.length)
    throw new Error('Usage: node e2e/check-vendor.cjs session|agent [session|agent]')
  for (const module of modules)
    console.log(`Verified wippy/${module} ${assertLockedVendor(module)} against its unpacked vendor digest.`)
}

const { existsSync, readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const process = require('node:process')

/** Returns the version and hash of wippy/<module> in a lock file, and its vendor directory. */
function lockedEntry(lock, module, remedy, file) {
  const entries = [...lock.matchAll(new RegExp(`^    - name: wippy/${module}\\r?\\n      version: ([^\\r\\n]+)\\r?\\n      hash: ([a-f0-9]{64})$`, 'gm'))]
  const directories = [...lock.matchAll(/^ {4}modules: ([^\r\n]+)$/gm)]
  if (entries.length !== 1 || directories.length !== 1)
    throw new Error(`Cannot identify wippy/${module} and its vendor directory in ${file}. ${remedy}`)
  return { version: entries[0][1], hash: entries[0][2], directory: directories[0][1].trim() }
}

/** The vendor digest identifies the exact published version pinned by the lock. */
function assertLockedVendor(module, root = resolve(__dirname, '..')) {
  if (!['session', 'agent'].includes(module))
    throw new Error('Expected module name: session or agent')
  const remedy = `Run wippy install in ${root} before launching this cell.`
  const { version, hash, directory } = lockedEntry(readFileSync(resolve(root, 'wippy.lock'), 'utf8'), module, remedy, 'wippy.lock')
  // The runtime starts from .local/e2e-runtime-tmp and reads the copy of the lock that prepare-e2e writes there.
  const copyPath = resolve(root, '.local', 'e2e-runtime-tmp', 'wippy.lock')
  if (existsSync(copyPath)) {
    const prepare = `Run make.bat prepare-e2e in ${root} before launching this cell.`
    const copy = lockedEntry(readFileSync(copyPath, 'utf8'), module, prepare, '.local/e2e-runtime-tmp/wippy.lock')
    if (copy.version !== version || copy.hash !== hash)
      throw new Error(`.local/e2e-runtime-tmp/wippy.lock names wippy/${module} ${copy.version}, but wippy.lock names ${version}. ${prepare}`)
  }
  const metadataPath = resolve(root, directory, 'vendor', 'wippy', module, '.wippy-module.yaml')
  let metadata
  try {
    metadata = readFileSync(metadataPath, 'utf8')
  }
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
    process.stdout.write(`Verified wippy/${module} ${assertLockedVendor(module)} against its unpacked vendor digest.\n`)
}

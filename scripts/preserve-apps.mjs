import { cp, access, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

// Reads the existing apps and copies them to the deploy artifact. Never writes
// to the repository copies of impo/, pdf/ or ripkit/.
const protectedApps = ['impo', 'pdf', 'ripkit']
const output = join(process.cwd(), '.output/public')
const required = process.env.REQUIRE_EXISTING_APPS === 'true'
async function digestFiles(directory, prefix = '') {
  const files = []
  for(const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    const relative = join(prefix, entry.name)
    if(entry.isDirectory()) files.push(...await digestFiles(path, relative))
    else if(entry.isFile()) files.push([relative, createHash('sha256').update(await readFile(path)).digest('hex')])
    else throw new Error(`Cannot safely preserve a non-regular app file: ${path}`)
  }
  return files.sort(([a], [b]) => a.localeCompare(b))
}
for(const name of protectedApps) {
  const source = join(process.cwd(), name)
  try { await access(join(source, 'index.html')) } catch {
    if(required) throw new Error(`Deployment stopped: required existing app ${name}/index.html is missing.`)
    console.log(`${name}/ not present in standalone source; no app files changed.`)
    continue
  }
  const before = await digestFiles(source)
  await cp(source, join(output, name), { recursive: true, force: false, errorOnExist: true })
  const after = await digestFiles(join(output, name))
  if(JSON.stringify(before)!==JSON.stringify(after)) throw new Error(`Deployment stopped: ${name}/ does not match the original.`)
  console.log(`Preserved ${name}/: ${before.length} files, SHA-256 hashes match.`)
}
try { await access('CNAME'); await cp('CNAME', join(output, 'CNAME')); console.log('Preserved existing custom-domain configuration.') } catch(error) { if(error.code!=='ENOENT') throw error }

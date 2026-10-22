import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const contractPath = new URL('../contracts/play-pair-api.yaml', import.meta.url)
const checksumPath = new URL('../contracts/openapi.sha256', import.meta.url)
const backendCommitPath = new URL('../contracts/backend-commit.txt', import.meta.url)
const generatedPath = new URL('../src/api/openapi.d.ts', import.meta.url)

const [contract, checksumFile, backendCommit, generatedBefore] = await Promise.all([
  readFile(contractPath),
  readFile(checksumPath, 'utf8'),
  readFile(backendCommitPath, 'utf8'),
  readFile(generatedPath),
])
const checksum = checksumFile.match(/^([a-f0-9]{64})\s+/m)?.[1]
if (!/^[a-f0-9]{40}\s*$/.test(backendCommit)) {
  throw new Error('contracts/backend-commit.txt must contain one backend commit SHA')
}
const normalizedContract = Buffer.from(contract.toString('utf8').replace(/\r\n/g, '\n'), 'utf8')
const actualChecksum = createHash('sha256').update(normalizedContract).digest('hex')
if (actualChecksum !== checksum) throw new Error('OpenAPI snapshot checksum does not match contracts/openapi.sha256')

const run = (scriptPath, args) => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL(scriptPath, import.meta.url)), ...args], { stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run('../node_modules/openapi-typescript/bin/cli.js', ['contracts/play-pair-api.yaml', '-o', 'src/api/openapi.d.ts'])
const generatedAfter = await readFile(generatedPath)
const normalizeLineEndings = (value) => value.toString('utf8').replace(/\r\n/g, '\n')
if (normalizeLineEndings(generatedBefore) !== normalizeLineEndings(generatedAfter)) {
  throw new Error('Generated API types are stale. Review src/api/openapi.d.ts and update it from the pinned contract.')
}
run('../node_modules/typescript/bin/tsc', ['-b'])
console.log(`API snapshot matches backend ${backendCommit.trim()}`)

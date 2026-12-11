// Stage each native build under unique names, then assemble one complete static Tauri feed.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [mode, platform, root] = process.argv.slice(2)
const version = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).version
const tag = `v${version}`
const platforms = ['darwin-aarch64', 'darwin-x86_64', 'windows-x86_64']
const out = 'release-assets'
if (process.env.GITHUB_REF_NAME !== tag) throw Error(`릴리즈 태그는 ${tag}여야 해요`)
mkdirSync(out, { recursive: true })
const payload = (key) => `RIG-${version}-${key}${key.startsWith('windows') ? '-setup.exe' : '.app.tar.gz'}`

function artifact(dir, suffix) {
  const matches = readdirSync(dir).filter(name => name.endsWith(suffix))
  if (matches.length !== 1) throw Error(`expected one ${suffix} under ${dir}, got ${matches}`)
  return join(dir, matches[0])
}

if (mode === 'stage' && platforms.includes(platform)) {
  const windows = platform.startsWith('windows')
  const source = windows ? artifact(join(root, 'nsis'), '-setup.exe') : artifact(join(root, 'macos'), '.app.tar.gz')
  const dest = join(out, payload(platform))
  copyFileSync(source, dest)
  copyFileSync(source + '.sig', dest + '.sig')
  if (!windows) copyFileSync(artifact(join(root, 'dmg'), '.dmg'), join(out, `RIG-${version}-${platform}.dmg`))
} else if (mode === 'manifest') {
  const feed = { version, pub_date: new Date().toISOString(), platforms: {} }
  for (const key of platforms) {
    const name = payload(key)
    const path = join(out, name)
    if (!existsSync(path) || !statSync(path).size) throw Error(`missing ${name}`)
    const signature = readFileSync(path + '.sig', 'utf8').trim()
    if (!signature) throw Error(`missing signature for ${name}`)
    feed.platforms[key] = { signature, url: `https://github.com/3x-haust/rig/releases/download/${tag}/${name}` }
  }
  writeFileSync(join(out, 'latest.json'), JSON.stringify(feed, null, 2))
} else {
  throw Error('expected stage <platform> <bundle-dir> or manifest')
}

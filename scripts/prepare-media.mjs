import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chmodSync, createReadStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const macYt = ['yt-dlp_macos', '1f5896e8d8f6a29c97ce1b9831923284cbe852d086a52b9d7286065e5bbed619']
const builds = {
  'aarch64-apple-darwin': {
    yt: macYt,
    js: ['qjs-darwin-arm64', '91fe89916d3b0a6c01c4dc8382a99c3c1fd91ecfc214aa81ca051902bcce590d'],
    ff: ['darwin-arm64', 'a90e3db6a3fd35f6074b013f948b1aa45b31c6375489d39e572bea3f18336584',
      'cb48bf09a11f5fb576cddb0431c8f5ed0a60157a9ec942adffc13907cbe083f2', '05ba4b92c96605434b1aaae3eedf5a2c280c9607bf78ffca9a5b536d9af2dc6a'],
  },
  'x86_64-apple-darwin': {
    yt: macYt,
    js: ['qjs-darwin-x86_64', 'fa2c5dc78095daff566b32fab995ced12927875253b84216b91b834af2ef2b74'],
    ff: ['darwin-x64', 'ebdddc936f61e14049a2d4b549a412b8a40deeff6540e58a9f2a2da9e6b18894',
      '2e1d16c72fd74e12063776371da757322f8b77589386532f4fd8634bde7de1af', 'e88a0325f8e5b75210355e37341824f074d3cd82def2125be54c914b62848a36'],
  },
  'x86_64-pc-windows-msvc': {
    yt: ['yt-dlp.exe', '4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6'],
    js: ['qjs-windows-x86_64.exe', 'ff03398d74ea6e6bd3a8e58058f7003225abcac229d7d57775b7aaae812a49c7'],
    ff: ['win32-x64', '04e1307997530f9cf2fe35cba2ca7e8875ca91da02f89d6c7243df819c94ad00',
      '8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903', 'a636a7183c58006351acbaf35303c0ed85c6e1320fd4e80de453ba6157de6311'],
  },
}

const target = process.env.TAURI_ENV_TARGET_TRIPLE || execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/^host: (.+)$/m)?.[1].trim()
if (!Object.hasOwn(builds, target)) throw new Error('지원하지 않는 미디어 도구 빌드 대상 ' + target)
const { yt, js, ff } = builds[target]
const ext = target.includes('windows') ? '.exe' : ''
const dir = fileURLToPath(new URL('../src-tauri/media/bin/', import.meta.url))
mkdirSync(dir, { recursive: true })

async function sha256(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

async function install(name, url, digest, executable = false) {
  const path = join(dir, name + (executable ? ext : ''))
  if (!existsSync(path) || await sha256(path) !== digest) {
    console.log('Preparing ' + name + ' for ' + target)
    const tmp = path + '.' + process.pid + '.tmp'
    try {
      execFileSync('curl', ['-q', '--proto', '=https', '-fsSL', '--retry', '3', '--max-time', '180', '-o', tmp, url], { stdio: 'inherit' })
      if (await sha256(tmp) !== digest) throw new Error('SHA-256 mismatch for ' + name)
      renameSync(tmp, path)
    } finally {
      rmSync(tmp, { force: true })
    }
  }
  if (executable) {
    chmodSync(path, 0o755)
    rmSync(join(dir, name + (ext ? '' : '.exe')), { force: true })
  }
}

const github = 'https://github.com/'
const raw = 'https://raw.githubusercontent.com/'
const ffmpeg = github + 'eugeneware/ffmpeg-static/releases/download/b6.1.1/'
await install('yt-dlp', github + 'yt-dlp/yt-dlp/releases/download/2026.12.12/' + yt[0], yt[1], true)
await install('qjs', github + 'quickjs-ng/quickjs/releases/download/v0.18.0/' + js[0], js[1], true)
await install('ffmpeg', ffmpeg + 'ffmpeg-' + ff[0], ff[1], true)
await install('ffmpeg.LICENSE', ffmpeg + ff[0] + '.LICENSE', ff[2])
await install('ffmpeg.README', ffmpeg + ff[0] + '.README', ff[3])
await install('qjs.LICENSE', raw + 'quickjs-ng/quickjs/v0.18.0/LICENSE', '96f73f9d2a16c21a36b418f06073be26e7d6d5e7c1bc99756b21a4f2c74ef171')
await install('yt-dlp.LICENSE', raw + 'yt-dlp/yt-dlp/2026.12.12/LICENSE', '7e12e5df4bae12cb21581ba157ced20e1986a0508dd10d0e8a4ab9a4cf94e85c')
await install('yt-dlp.THIRD_PARTY_LICENSES.txt', raw + 'yt-dlp/yt-dlp/2026.12.12/THIRD_PARTY_LICENSES.txt', '510233b06ab5222b087d3384ac82ee3f369fde9991fb71e08175d88b72383584')
await install('GPL-3.0.txt', raw + 'eugeneware/ffmpeg-static/b6.1.1/LICENSE', '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986')

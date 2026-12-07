import type { BlockState, AssetStatus } from '../audio/rig'
import type { AssetRef } from '../audio/library'
import { getModel } from '../audio/models'
import { Knob } from './Knob'

interface AmpSkin {
  tolex: string
  panel: string
  panelInk: string
  knob: 'gold' | 'black' | 'chrome' | 'cream' | 'white' | 'chicken'
  logoFont: string
  logoInk: string
  grille: string
  piping?: string
}

const SKINS: Record<string, AmpSkin> = {
  Marshall: { tolex: '#141414', panel: 'linear-gradient(180deg,#e2c46e,#b8963c)', panelInk: '#1b1408', knob: 'gold', logoFont: 'script', logoInk: '#f4ecd6', grille: 'weave-salt', piping: '#cfc6b0' },
  Fender: { tolex: '#1c1c1c', panel: 'linear-gradient(180deg,#2a2a2a,#151515)', panelInk: '#e8e8e8', knob: 'white', logoFont: 'script', logoInk: '#e9e9e9', grille: 'weave-silver' },
  Vox: { tolex: '#1a1a1a', panel: 'linear-gradient(180deg,#c37b3e,#8e5222)', panelInk: '#1d120a', knob: 'chicken', logoFont: 'block', logoInk: '#f1ece4', grille: 'weave-diamond', piping: '#b9905a' },
  Dumble: { tolex: '#101010', panel: 'linear-gradient(180deg,#232323,#0f0f0f)', panelInk: '#d9cfb4', knob: 'chrome', logoFont: 'serif', logoInk: '#d9cfb4', grille: 'weave-oxblood' },
  Ampeg: { tolex: '#16181c', panel: 'linear-gradient(180deg,#c9cdd2,#9ea3a9)', panelInk: '#13213f', knob: 'black', logoFont: 'italic', logoInk: '#e6e9ee', grille: 'weave-black' },
  EVH: { tolex: '#0f0f0f', panel: 'linear-gradient(180deg,#2b2b2b,#111)', panelInk: '#e7e7e7', knob: 'black', logoFont: 'stencil', logoInk: '#f1f1f1', grille: 'weave-black' },
  Roland: { tolex: '#191919', panel: 'linear-gradient(180deg,#d5d7d9,#a9adb1)', panelInk: '#141414', knob: 'black', logoFont: 'mono', logoInk: '#e4e4e4', grille: 'weave-black' },
  'Mesa/Boogie': { tolex: '#121212', panel: 'linear-gradient(180deg,#bfc2c5,#8d9195)', panelInk: '#111', knob: 'black', logoFont: 'block', logoInk: '#e2e2e2', grille: 'mesh' },
  Celestion: { tolex: '#141414', panel: '', panelInk: '', knob: 'black', logoFont: 'serif', logoInk: '#cfc6b0', grille: 'weave-salt', piping: '#cfc6b0' },
  Eminence: { tolex: '#171717', panel: '', panelInk: '', knob: 'black', logoFont: 'block', logoInk: '#e9e9e9', grille: 'weave-silver' },
  EMT: { tolex: '#1a1a1a', panel: '', panelInk: '', knob: 'black', logoFont: 'mono', logoInk: '#ddd', grille: 'weave-black' },
}

const fallback: AmpSkin = { tolex: '#161616', panel: 'linear-gradient(180deg,#3a3a3a,#1d1d1d)', panelInk: '#eaeaea', knob: 'black', logoFont: 'block', logoInk: '#ececec', grille: 'weave-black' }

export const skinOf = (maker?: string) => (maker && SKINS[maker]) || fallback

function statusText(s?: AssetStatus) {
  if (!s) return null
  if (s.state === 'loading') return '불러오는 중…'
  if (s.state === 'error') return s.message ?? '오류'
  return null
}

export function AmpHead({
  b,
  asset,
  status,
  powered,
  onParam,
  onToggle,
  onPick,
}: {
  b: BlockState
  asset?: AssetRef
  status?: AssetStatus
  powered: boolean
  onParam: (id: string, v: number) => void
  onToggle: () => void
  onPick: () => void
}) {
  const def = getModel(b.model)!
  const maker = asset?.maker
  const skin = skinOf(maker)
  const st = statusText(status)
  return (
    <div className={`amp${b.on ? '' : ' standby'}`} style={{ '--tolex': skin.tolex, '--piping': skin.piping ?? '#333' } as React.CSSProperties}>
      <div className="amp-handle" />
      <div className="amp-box">
        <button className={`amp-logo logo-${skin.logoFont}`} style={{ color: skin.logoInk }} onClick={onPick} title="앰프 바꾸기">
          {asset ? (
            <>
              <span className="amp-maker">{maker ?? 'NAM'}</span>
              <span className="amp-model">{asset.name}</span>
            </>
          ) : (
            <span className="amp-model">＋ 앰프 고르기</span>
          )}
        </button>
        <div className="amp-panel" style={{ background: skin.panel || fallback.panel, color: skin.panelInk || fallback.panelInk }}>
          <div className="amp-jacks">
            <span className="jack" />
            <span className="jack" />
          </div>
          <div className="amp-knobs">
            {def.params.map((p) => (
              <Knob key={p.id} p={p} value={b.params[p.id]} onChange={(v) => onParam(p.id, v)} look={skin.knob} size={40} ink={skin.panelInk} />
            ))}
            {(status?.info?.params ?? []).map((mp, i) => {
              const p = { id: `m${i}`, label: (asset?.conditioning?.[i] ?? mp.name).toUpperCase().slice(0, 10), min: 0, max: 10, default: mp.default * 10, step: 0.1 }
              return (
                <Knob key={p.id} p={p} value={b.params[p.id] ?? p.default} onChange={(v) => onParam(p.id, v)} look={skin.knob} size={40} ink={skin.panelInk} />
              )
            })}
          </div>
          <div className="amp-switches">
            <button className={`rocker${b.on ? ' up' : ''}`} onClick={onToggle} title="앰프 켜기/끄기 (끄면 소리가 그대로 지나가요)">
              <span />
            </button>
            <div className="rocker-label">STANDBY</div>
            <div className={`jewel${powered && b.on ? ' lit' : ''}`} />
          </div>
        </div>
      </div>
      {st && <div className={`amp-status${status?.state === 'error' ? ' bad' : ''}`}>{st}</div>}
      {asset?.source === 'tone3000' && (
        <a className="credit" href={asset.toneUrl} target="_blank" rel="noreferrer">
          TONE3000 · {asset.author}
        </a>
      )}
      {asset?.source === 'library' && (
        <a className="credit" href={asset.sourceUrl} target="_blank" rel="noreferrer" title={asset.attribution}>
          {asset.format} · {asset.author} · {asset.license}
        </a>
      )}
    </div>
  )
}

export function Cabinet({
  b,
  asset,
  status,
  onParam,
  onToggle,
  onPick,
}: {
  b: BlockState
  asset?: AssetRef
  status?: AssetStatus
  onParam: (id: string, v: number) => void
  onToggle: () => void
  onPick: () => void
}) {
  const def = getModel(b.model)!
  const skin = skinOf(asset?.maker)
  const st = statusText(status)
  return (
    <div className={`cab${b.on ? '' : ' off'}`} style={{ '--tolex': skin.tolex, '--piping': skin.piping ?? '#2a2a2a' } as React.CSSProperties}>
      <div className={`cab-grille ${skin.grille}`}>
        <div className="cab-speakers" data-bass={asset?.id === 'builtin:ir:ampeg' ? '1' : undefined}>
          <span />
          <span />
          <span />
          <span />
        </div>
        <button className={`cab-plate logo-${skin.logoFont}`} style={{ color: skin.logoInk }} onClick={onPick} title="캐비닛 바꾸기">
          {asset ? (
            <>
              <span className="cab-maker">{asset.maker ?? 'IR'}</span>
              <span className="cab-model">{asset.name}</span>
            </>
          ) : (
            <span className="cab-model">＋ 캐비닛 고르기</span>
          )}
        </button>
      </div>
      <div className="cab-strip">
        <button className={`mini-switch${b.on ? ' on' : ''}`} onClick={onToggle} title="캐비닛 켜기/끄기 (앰프+캐비닛 통째 캡처를 쓸 땐 꺼요)">
          CAB {b.on ? 'ON' : 'OFF'}
        </button>
        {def.params.map((p) => (
          <Knob key={p.id} p={p} value={b.params[p.id]} onChange={(v) => onParam(p.id, v)} look="black" size={26} ink="#cfcfcf" />
        ))}
      </div>
      {st && <div className={`amp-status${status?.state === 'error' ? ' bad' : ''}`}>{st}</div>}
      {asset?.source === 'tone3000' && (
        <a className="credit" href={asset.toneUrl} target="_blank" rel="noreferrer">
          TONE3000 · {asset.author}
        </a>
      )}
      {asset?.source === 'library' && (
        <a className="credit" href={asset.sourceUrl} target="_blank" rel="noreferrer" title={asset.attribution}>
          IR · {asset.author} · {asset.license?.replace('LicenseRef-Voxengo-IR', 'Voxengo')}
        </a>
      )}
    </div>
  )
}

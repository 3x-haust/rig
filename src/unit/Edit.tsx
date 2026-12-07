import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { BlockState, AssetStatus } from '../audio/rig'
import type { AssetRef } from '../audio/library'
import { getModel } from '../audio/models'
import { capturesOf } from '../audio/catalog'
import { PhotoPedal, sourceLabel } from '../ui/PhotoPedal'
import { Pedal } from '../ui/Pedal'
import { AmpHead, Cabinet } from '../ui/Amp'
import { blockInfo } from './blocks'
import type { T3kLink } from '../t3k/links'
import t3kMark from '../t3k/logo/t3k-mark.svg'

function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setBox({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])
  return [ref, box] as const
}

function Fit({ children, max = 1.6, pad = 24 }: { children: ReactNode; max?: number; pad?: number }) {
  const [outer, box] = useBox<HTMLDivElement>()
  const inner = useRef<HTMLDivElement>(null)
  const [nat, setNat] = useState({ w: 1, h: 1 })
  useLayoutEffect(() => {
    const el = inner.current
    if (!el) return
    const ro = new ResizeObserver(() => setNat({ w: el.offsetWidth || 1, h: el.offsetHeight || 1 }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const s = Math.max(0.2, Math.min(max, (box.w - pad * 2) / nat.w, (box.h - pad * 2) / nat.h))
  return (
    <div className="fit" ref={outer}>
      <div className="fit-inner" ref={inner} style={{ transform: `translate(-50%, -50%) scale(${s})` }}>
        {children}
      </div>
    </div>
  )
}

export interface EditProps {
  b: BlockState
  asset?: AssetRef
  status?: AssetStatus
  powered: boolean
  link?: T3kLink
  t3kOn: boolean
  t3kBusy: boolean
  siblings: AssetRef[]
  onToggle: () => void
  onParam: (id: string, v: number) => void
  onSound: () => void
  onReplace: () => void
  onRemove?: () => void
  onT3k: () => void
  onRelink: () => void
  onAsset: (id: string) => void
}

export function EditHead(props: Omit<EditProps, 'powered' | 'siblings' | 'onParam' | 'onAsset' | 'onRelink'> & { onZoom?: () => void; zoomed?: boolean }) {
  const { b, asset, status } = props
  const def = getModel(b.model)
  if (!def) return null
  const info = blockInfo(b, asset)
  const p = def.pedal
  const src = p
    ? sourceLabel(def, b, asset, status)
    : status?.state === 'loading'
      ? '불러오는 중…'
      : status?.state === 'error'
        ? (status.message ?? '오류')
        : asset
          ? `${asset.format ?? (asset.kind === 'ir' ? 'IR' : 'NAM')}`
          : ''
  const caps = p ? capturesOf(p).length : 0
  return (
    <div className="edit-head">
      <span className="edit-chip" style={{ background: info.color }} />
      <span className="edit-sub">{info.subKo}</span>
      <span className="edit-name">
        {info.brand && <small>{info.brand}</small>}
        {info.name}
      </span>
      <span className={`edit-state${b.on ? ' on' : ''}`}>{b.on ? '켜짐' : '꺼짐'}</span>
      <span className={`edit-src${status?.state === 'error' ? ' bad' : ''}`}>{src}</span>
      <div className="edit-keys">
        <button onClick={props.onToggle}>{b.on ? '끄기' : '켜기'}</button>
        {def.asset && <button onClick={props.onSound}>{info.kind === 'cab' ? 'IR 바꾸기' : p ? `소리${caps ? ` · 캡처 ${caps}` : ''}` : info.kind === 'amp' ? '캡처 바꾸기' : '파일 바꾸기'}</button>}
        <button onClick={props.onReplace}>{info.kind === 'amp' ? '다른 앰프' : info.kind === 'cab' ? '다른 캐비닛' : '다른 장비'}</button>
        {props.t3kOn && (
          <button className="t3k-key" onClick={props.onT3k} disabled={props.t3kBusy}>
            <img src={t3kMark} alt="" />
            {props.t3kBusy ? '고르는 중…' : 'TONE3000에서 고르기'}
          </button>
        )}
        {props.onZoom && <button onClick={props.onZoom}>{props.zoomed ? '체인으로' : '크게 보기'}</button>}
        {props.onRemove && (
          <button className="danger" onClick={props.onRemove}>
            빼기
          </button>
        )}
      </div>
    </div>
  )
}

export function Edit(props: EditProps & { onZoom?: () => void }) {
  const { b, asset, status, powered, link, siblings } = props
  const def = getModel(b.model)
  const [stage, box] = useBox<HTMLDivElement>()
  if (!def) return null
  const info = blockInfo(b, asset)
  const p = def.pedal
  const t3k = asset?.source === 'tone3000'
  let ppi = 60
  if (p) {
    const hIn = (p.widthIn * p.px[1]) / p.px[0]
    const native = (p.px[0] / p.widthIn) * 1.35
    ppi = Math.max(4, Math.min(native, (box.w - 40) / p.widthIn, (box.h - 26) / hIn))
  }
  const authLost = t3k && status?.state === 'error'

  return (
    <div className={`edit${b.on ? '' : ' bypassed'}`}>
      <EditHead {...props} zoomed />
      <div className="edit-stage" ref={stage}>
        {p ? (
          <div className="edit-photo">
            <PhotoPedal b={b} def={def} ppi={ppi} asset={asset} status={status} onToggle={props.onToggle} onParam={props.onParam} onPickAsset={props.onSound} bare />
          </div>
        ) : info.kind === 'amp' ? (
          <Fit max={1.5}>
            <AmpHead b={b} asset={asset} status={status} powered={powered} onParam={props.onParam} onToggle={props.onToggle} onPick={props.onSound} />
          </Fit>
        ) : info.kind === 'cab' ? (
          <Fit max={1.3}>
            <Cabinet b={b} asset={asset} status={status} onParam={props.onParam} onToggle={props.onToggle} onPick={props.onSound} />
          </Fit>
        ) : (
          <Fit max={1.8}>
            <Pedal b={b} def={def} asset={asset} status={status} onToggle={props.onToggle} onParam={props.onParam} onPickAsset={props.onSound} />
          </Fit>
        )}
        {t3k && asset && (
          <div className="t3k-credit">
            <a className="t3k-pow" href="https://www.tone3000.com" target="_blank" rel="noreferrer">
              <img src={t3kMark} alt="T3K" />
              Powered by TONE3000
            </a>
            <div className="t3k-tone">
              {asset.image && <img src={asset.image} alt="" />}
              <span>
                <a href={asset.toneUrl ?? link?.url} target="_blank" rel="noreferrer">
                  {link?.title ?? asset.name}
                </a>
                <small>
                  {(link?.gear ?? asset.group) === 'pedal' ? '페달' : info.kind === 'cab' ? '캐비닛' : '앰프'} · {asset.kind === 'ir' ? 'IR' : 'NAM'} · 만든 사람{' '}
                  <a href={link?.creatorUrl ?? `https://www.tone3000.com/${asset.author ?? ''}`} target="_blank" rel="noreferrer">
                    {asset.author ?? link?.creator}
                  </a>
                  {asset.license ? ` · ${asset.license}` : ''}
                </small>
              </span>
            </div>
            {siblings.length > 1 && (
              <select className="lcd-select" value={asset.id} onChange={(e) => props.onAsset(e.target.value)} aria-label="모델">
                {siblings.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name.split(' · ').slice(-1)[0]}
                  </option>
                ))}
              </select>
            )}
            {link && link.models.length > 1 && p && <small className="dim">노브 위치에 따라 가까운 모델끼리 섞여요</small>}
            {authLost && (
              <button className="lcd-btn" onClick={props.onRelink}>
                TONE3000 다시 연결
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

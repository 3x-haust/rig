import { useEffect, useRef, useState } from 'react'
import * as A from '../app/actions'
import { getState, setState, setUi, useApp, currentPreset, isEmptySlot, type T3kPick } from '../app/store'
import { setAudio } from '../app/audio'
import { defaultBuffer } from '../engine/devices'
import { persist } from '../app/persist'
import { call } from '../engine/bridge'
import type { DeviceInfo, HostInfo } from '../engine/contract'
import { frame, toDb } from '../engine/frames'
import { presetNo, USER_SLOTS } from '../model/types'
import { isMac, isWin } from '../platform'
import { placeDrop } from '../app/files'
import { cancelT3k, reopenBrowser, applyT3k, openExternal } from '../app/t3k'
import { playClip, DI_CLIPS, switchToLiveInput } from './InputPopover'
import { Knob } from './Knob'
import type { ParamDef } from '../gear/types'
import t3kLogo from '../t3k/logo/tone3000.svg'

export function Sheets() {
  const sheet = useApp((s) => s.ui.sheet)
  if (!sheet) return null
  let body: React.ReactNode = null
  switch (sheet.kind) {
    case 'firstRun':
      body = <FirstRun step={sheet.step} />
      break
    case 'saveAs':
      body = <SaveAs factory={Boolean(sheet.factory)} />
      break
    case 'shortcuts':
      body = <Shortcuts />
      break
    case 't3kWait':
      body = <T3kWait />
      break
    case 't3kConfirm':
      body = <T3kConfirm blockId={sheet.blockId} tone={sheet.tone} />
      break
    case 'dropWhere':
      body = <DropWhere />
      break
    default:
      return null
  }
  return (
    <div className="scrim" onPointerDown={(e) => e.target === e.currentTarget && sheet.kind !== 'firstRun' && setUi({ sheet: null })}>
      {body}
    </div>
  )
}

export function Sheet({ title, children, width = 520, foot, label }: { title: string; children: React.ReactNode; width?: number; foot?: React.ReactNode; label?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const el = ref.current?.querySelector<HTMLElement>('[autofocus], input, .btn.primary, button')
    el?.focus()
    return () => prev?.focus?.()
  }, [])
  return (
    <div
      ref={ref}
      className="sheet"
      role="dialog"
      aria-modal="true"
      aria-label={label ?? title}
      style={{ width }}
      onKeyDown={(e) => {
        if (e.key !== 'Tab') return
        const els = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, [tabindex="0"]') ?? [])]
        if (!els.length) return
        const i = els.indexOf(document.activeElement as HTMLElement)
        if (e.shiftKey && i <= 0) {
          e.preventDefault()
          els[els.length - 1].focus()
        } else if (!e.shiftKey && i === els.length - 1) {
          e.preventDefault()
          els[0].focus()
        }
      }}
    >
      <h2 className="sheet-title">{title}</h2>
      <div className="sheet-body">{children}</div>
      {foot && <div className="sheet-foot">{foot}</div>}
    </div>
  )
}

const STEPS = ['장치', '입력 채널', '입력 게인', '테스트 톤']
const TRIM: ParamDef = { id: 'trim', label: '입력 게인', min: -24, max: 24, default: 0, step: 0.5, unit: 'dB' }

function FirstRun({ step }: { step: number }) {
  const audio = useApp((s) => s.settings.audio)
  const status = useApp((s) => s.engine.status)
  const inst = useApp((s) => s.instrument)
  const [hosts, setHosts] = useState<HostInfo[]>([])
  const [devices, setDevices] = useState<DeviceInfo[]>([])
  const go = async (n: number) => {
    if (step === 0 && n === 1) {
      if (getState().player.source === 'player') await switchToLiveInput()
      if (audio.noInput) await setAudio({ noInput: false })
      if (getState().ui.sheet?.kind !== 'firstRun') return
    }
    setUi({ sheet: { kind: 'firstRun', step: n } })
  }

  useEffect(() => {
    void call('engine_hosts').then(setHosts).catch(() => undefined)
  }, [])
  useEffect(() => {
    void call('engine_devices', { host: audio.host }).then(setDevices).catch(() => undefined)
  }, [audio.host])

  const finish = (noInput = false) => {
    const s = getState()
    setState({ settings: { ...s.settings, firstRunDone: true } })
    persist('settings', true)
    setUi({ sheet: null })
    if (noInput && s.instrument === 'keys') void setAudio({ noInput: true })
    else if (noInput) {
      void setAudio({ noInput: true }).then(() => playClip(DI_CLIPS.find((c) => c.bass === (getState().instrument === 'bass'))!.id))
    }
  }

  const inputs = devices.filter((d) => d.inputChannels > 0)
  const outputs = devices.filter((d) => d.outputChannels > 0)
  const host = audio.host ?? hosts.find((h) => h.default)?.id ?? null
  const asio = host === 'asio'
  const inDev = devices.find((d) => d.id === (audio.inputDevice ?? status?.config?.input?.id)) ?? inputs.find((d) => d.defaultInput)
  const outDev = devices.find((d) => d.id === audio.outputDevice) ?? outputs.find((d) => d.defaultOutput)
  const builtIn = Boolean(inDev?.builtIn && outDev?.builtIn)

  let content: React.ReactNode
  if (step === 0)
    content = (
      <div className="form">
        {isWin && hosts.length > 0 && (
          <Field label="드라이버">
            <select className="select" value={host ?? ''} onChange={(e) => void setAudio({ host: e.target.value || null, inputDevice: null, outputDevice: null })}>
              {hosts.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                  {h.id === 'asio' ? ' (권장)' : ''}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={asio ? '장치' : '입력 장치'}>
          <select className="select" value={inDev?.id ?? ''} onChange={(e) => void setAudio({ inputDevice: e.target.value, inputChannel: 0, ...(asio ? { outputDevice: e.target.value, outputChannels: [0, 1] } : {}) })}>
            {inputs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </Field>
        {!asio && (
          <Field label="출력 장치">
            <select className="select" value={outDev?.id ?? ''} onChange={(e) => void setAudio({ outputDevice: e.target.value, outputChannels: [0, 1] })}>
              {outputs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="샘플레이트 · 버퍼">
          <span className="dim">
            {(status?.config?.sampleRate ?? audio.sampleRate ?? 48000) / 1000} kHz · {status?.config?.bufferSize ?? audio.bufferSize ?? defaultBuffer((outDev ?? inDev)?.bufferSizes, !audio.noInput && !!inDev && inDev.id === outDev?.id && inDev.bufferSizes.includes(64))} 샘플
          </span>
        </Field>
        <Field label="">
          <button className="btn" onClick={() => void call('engine_test_tone')}>
            테스트 톤 재생
          </button>
        </Field>
        {isMac && status?.micPermission === 'denied' && (
          <div className="note warn">
            기타 입력을 받으려면 마이크 권한이 필요해요.
            <button className="btn small" onClick={() => void openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone')}>
              시스템 설정 열기
            </button>
          </div>
        )}
        {builtIn && (
          <div className="note warn">
            내장 마이크·스피커는 장치 자체 지연이 70~80 ms라 치는 소리가 늦게 들려요. 오디오 인터페이스에 기타를 꽂고 그 장치를 고르세요.
          </div>
        )}
      </div>
    )
  else if (step === 1) content = <ChannelPick inDev={inDev} />
  else if (step === 2)
    content = (
      <div className="form">
        <BigMeter />
        <div className="trim-row">
          <Knob def={TRIM} value={audio.inputTrimDb} onChange={(v) => void setAudio({ inputTrimDb: v }, false).then(() => call('engine_set_input_gain', { db: v }))} name="입력" size={44} />
          <AutoTrim />
        </div>
        <p className="faint">
          {status?.config ? `${status.config.input?.name ?? '입력 없음'} · ${status.config.sampleRate / 1000} kHz · ${status.config.bufferSize} 샘플 · ${status.latency?.totalMs.toFixed(1) ?? '—'} ms${status.latency?.deviceMs != null && status.latency.rigMs != null ? ` (장치 ${status.latency.deviceMs.toFixed(1)} + RIG ${status.latency.rigMs.toFixed(1)})` : ''}` : '오디오가 꺼져 있어요'}
        </p>
      </div>
    )
  else
    content = (
      <div className="form">
        <Field label="악기">
          <div className="seg" role="radiogroup">
            <button role="radio" aria-checked={inst === 'guitar'} onClick={() => A.setInstrument('guitar')}>
              기타
            </button>
            <button role="radio" aria-checked={inst === 'bass'} onClick={() => A.setInstrument('bass')}>
              베이스
            </button>
            <button role="radio" aria-checked={inst === 'keys'} onClick={() => A.setInstrument('keys')}>
              건반
            </button>
          </div>
        </Field>
        <p className="note">헤드폰을 쓰면 볼륨을 줄이고 시작하세요.</p>
      </div>
    )

  return (
    <Sheet
      title="RIG 오디오 설정"
      width={584}
      foot={
        <>
          <button className="btn ghost" onClick={() => finish(true)}>
            기타 없이 둘러보기
          </button>
          <span className="grow" />
          {step > 0 && (
            <button className="btn big" onClick={() => go(step - 1)}>
              이전
            </button>
          )}
          {step < 3 ? (
            <button className="btn big primary" onClick={() => go(step + 1)}>
              다음
            </button>
          ) : (
            <button className="btn big primary" onClick={() => finish()}>
              시작하기
            </button>
          )}
        </>
      }
    >
      <ol className="steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? 'cur' : i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>
            <span className="step-n num">{i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
      <p className="step-guide">{['기타를 연결한 장치와 소리를 들을 장치를 골라 주세요.', '기타를 치면서 신호가 들어오는 채널을 고르세요.', '가장 세게 연주할 때의 입력 크기를 맞춰 주세요.', '사용할 악기를 고르고 소리를 확인하세요.'][step]}</p>
      {content}
    </Sheet>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="field-row">
      <span className="field-label">{label}</span>
      <div className="field-ctl">{children}</div>
    </div>
  )
}

function ChannelPick({ inDev }: { inDev?: DeviceInfo }) {
  const ch = useApp((s) => s.settings.audio.inputChannel)
  const bars = useRef<(HTMLSpanElement | null)[]>([])
  const n = inDev?.inputChannels ?? 2
  useEffect(() => {
    let raf = 0
    const peaks = Array(n).fill(0)
    let picked = false
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const lv = frame.current.channels ?? []
      lv.forEach((v, i) => {
        peaks[i] = Math.max(v, (peaks[i] ?? 0) * 0.92)
        const el = bars.current[i]
        if (el) el.style.width = `${Math.max(0, Math.min(1, (toDb(peaks[i]) + 60) / 60)) * 100}%`
      })
      const loud = lv.findIndex((v) => toDb(v) > -30)
      if (!picked && loud >= 0 && loud !== getState().settings.audio.inputChannel) {
        picked = true
        void setAudio({ inputChannel: loud })
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [n])
  return (
    <div className="form">
      <div className="channels" role="radiogroup" aria-label="입력 채널">
        {Array.from({ length: n }, (_, i) => (
          <button key={i} role="radio" aria-checked={ch === i} className="channel" onClick={() => void setAudio({ inputChannel: i })}>
            <span className="num">입력 {i + 1}</span>
            <span className="ch-meter disp">
              <span ref={(el) => void (bars.current[i] = el)} />
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

function BigMeter() {
  const bar = useRef<HTMLSpanElement>(null)
  const peak = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let raf = 0
    let hold = -120
    let at = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const db = toDb(frame.current.input.peak)
      const now = performance.now()
      if (db > hold || now - at > 1500) {
        hold = db
        at = now
      }
      const x = (d: number) => `${Math.max(0, Math.min(1, (d + 48) / 48)) * 100}%`
      if (bar.current) bar.current.style.width = x(db)
      if (peak.current) peak.current.style.left = x(hold)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <div className="big-meter">
      <div className="bm-track disp">
        <span className="bm-good" />
        <span ref={bar} className="bm-bar" />
        <span ref={peak} className="bm-peak" />
      </div>
      <div className="bm-scale num faint">
        <span>−48</span>
        <span>−24</span>
        <span>−12</span>
        <span>−6</span>
        <span>0 dBFS</span>
      </div>
    </div>
  )
}

export function AutoTrim() {
  const [busy, setBusy] = useState(false)
  return (
    <button
      className="btn"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        let max = -120
        const end = performance.now() + 5000
        while (performance.now() < end) {
          max = Math.max(max, toDb(frame.current.input.peak))
          await new Promise((r) => setTimeout(r, 50))
        }
        setBusy(false)
        if (max < -70) return A.toast('소리가 안 들어왔어요. 줄을 튕기면서 다시 해 보세요')
        const trim = getState().settings.audio.inputTrimDb
        const next = Math.max(-24, Math.min(24, Math.round((trim + (-9 - max)) * 2) / 2))
        await setAudio({ inputTrimDb: next }, false)
        await call('engine_set_input_gain', { db: next })
        A.toast(next > 12 ? `입력 게인을 +${next} dB로 맞췄어요. 잡음도 같이 커지니 인터페이스 게인을 올리는 게 좋아요` : `입력 게인을 ${next > 0 ? '+' : ''}${next} dB로 맞췄어요`)
      }}
    >
      {busy ? '줄을 튕기세요…' : '자동'}
    </button>
  )
}

function SaveAs({ factory }: { factory: boolean }) {
  const s = useApp((x) => x)
  const p = currentPreset(s)
  const [slot, setSlot] = useState(A.firstEmptySlot)
  const [chooseSlot, setChooseSlot] = useState(slot < 0)
  const [name, setName] = useState(p.name)
  const overwrite = slot >= 0 && !isEmptySlot(s, `u:${slot}`)
  return (
    <Sheet
      title={factory ? '내 프리셋에 저장' : '새 프리셋으로 저장'}
      width={440}
      foot={
        <>
          {!chooseSlot && <button className="btn ghost" onClick={() => setChooseSlot(true)}>저장 위치 변경</button>}
          <span className="grow" />
          <button className="btn big" onClick={() => setUi({ sheet: null })}>
            취소
          </button>
          <button className="btn big primary" disabled={slot < 0} onClick={() => A.saveAs(slot, name)}>
            {overwrite ? '덮어쓰기' : '저장'}
          </button>
        </>
      }
    >
      <div className="form">
        <Field label="이름">
          <input
            autoFocus
            aria-label="프리셋 이름"
            className="field wide"
            value={name}
            maxLength={32}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 && !overwrite && slot >= 0) A.saveAs(slot, name)
              if (e.key === 'Escape') setUi({ sheet: null })
            }}
          />
        </Field>
        {(chooseSlot || overwrite) && (
          <Field label="저장 위치">
            <select className="select" aria-label="저장 위치" value={slot} onChange={(e) => setSlot(Number(e.target.value))}>
              {slot < 0 && <option value={-1} disabled>덮어쓸 프리셋 선택</option>}
              {Array.from({ length: USER_SLOTS }, (_, i) => {
                const key = `u:${i}`
                const existing = s.edits[key] ?? s.user[i]
                return <option key={i} value={i}>{presetNo(key)} · {existing ? existing.name : '빈칸'}</option>
              })}
            </select>
          </Field>
        )}
      </div>
      {overwrite && <p className="dim">선택한 프리셋의 기존 설정이 사라져요.</p>}
    </Sheet>
  )
}

const M = isMac ? '⌘' : 'Ctrl+'
const SH = isMac ? '⇧' : 'Shift+'
const SHORTCUTS: [string, [string, string][]][] = [
  [
    '프리셋',
    [
      ['저장', `${M}S`],
      ['새 프리셋으로 저장', `${SH}${M}S`],
      ['새 프리셋', `${M}N`],
      ['프리셋 이동', '← →'],
      ['목록에 표시된 프리셋 바로 선택', '1–6'],
      ['프리셋 목록에서 이동', '↑ ↓'],
      ['내 프리셋 이름 바꾸기', '두 번 클릭 · F2'],
      ['이전/다음 프리셋', `${M}↑ / ${M}↓ · PgUp / PgDn`],
      ['가져오기 · 내보내기', `${M}O · ${M}E`],
    ],
  ],
  [
    '장비 편집',
    [
      ['열린 창 닫기', 'Esc'],
      ['켜기/끄기', 'B'],
      ['넣기 (고른 블록 뒤)', 'I'],
      ['장비 바꾸기', 'R'],
      ['신호 순서에서 장비 선택', '← → · Home / End'],
      ['선택한 페달 옮기기', isMac ? '⌥← / ⌥→' : 'Alt+← / Alt+→'],
      ['빼기', isMac ? '⌫' : 'Delete'],
      ['복사 · 잘라내기 · 붙여넣기', `${M}C · ${M}X · ${M}V`],
      ['설정만 붙여넣기', `${SH}${M}V`],
      ['복제', `${M}D`],
      ['되돌리기 · 다시 하기', isMac ? '⌘Z · ⇧⌘Z' : 'Ctrl+Z · Ctrl+Y'],
      ['노브 페이지', '[ ]'],
    ],
  ],
  [
    '연습',
    [
      ['발판이 보일 때 스위치 A–F', '1–6'],
      ['장면 1–6', `${SH}1–6`],
      ['탭 템포 · 길게 = 튜너', 'T'],
      ['발판 보이기 · 숨기기', 'F'],
      ['유튜브 주소로 톤 맞추기', `${M}V`],
      ['튜너', `${M}T`],
      ['메트로놈', 'M · Space'],
    ],
  ],
  [
    '보기',
    [
      ['사이드바', isMac ? '⌃⌘S' : 'Ctrl+B'],
      ['프리셋 · 장비', `${M}1 · ${M}2`],
      ['열린 목록에서 찾기', `${M}F`],
      ['크게 · 작게 · 원래 크기', `${M}= · ${M}− · ${M}0`],
      ['구역 돌기', 'F6 · Shift+F6'],
      ['설정', `${M},`],
    ],
  ],
]

function Shortcuts() {
  return (
    <Sheet
      title="단축키"
      width={720}
      foot={
        <>
          <span className="grow" />
          <button className="btn big primary" onClick={() => setUi({ sheet: null })}>
            닫기
          </button>
        </>
      }
    >
      <div className="shortcut-grid">
        {SHORTCUTS.map(([group, rows]) => (
          <div key={group}>
            <h3 className="sc-head">{group}</h3>
            <dl className="sc-list">
              {rows.map(([a, k]) => (
                <div key={a}>
                  <dt>{a}</dt>
                  <dd className="num">{k}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </Sheet>
  )
}

function T3kWait() {
  return (
    <Sheet
      title="브라우저에서 고르는 중…"
      foot={
        <>
          <img src={t3kLogo} alt="Powered by TONE3000" className="t3k-logo" />
          <span className="grow" />
          <button className="btn big" onClick={() => void reopenBrowser()}>
            브라우저 다시 열기
          </button>
          <button className="btn big" onClick={cancelT3k}>
            취소
          </button>
        </>
      }
    >
      <p className="dim">TONE3000에서 톤을 고르면 이 앱으로 돌아와요.</p>
    </Sheet>
  )
}

function T3kConfirm({ blockId, tone }: { blockId: string; tone: T3kPick }) {
  return (
    <Sheet
      title={tone.title}
      label="TONE3000 톤 쓰기"
      foot={
        <>
          <img src={t3kLogo} alt="Powered by TONE3000" className="t3k-logo" />
          <span className="grow" />
          <button className="btn big" onClick={cancelT3k}>
            취소
          </button>
          <button className="btn big primary" onClick={() => void applyT3k(blockId, tone)}>
            쓰기
          </button>
        </>
      }
    >
      <div className="t3k-confirm">
        {tone.image && <img src={tone.image} alt="" className="t3k-img" />}
        <div className="form">
          <Field label="만든 사람">
            <button className="link" onClick={() => tone.authorUrl && void openExternal(tone.authorUrl)}>
              {tone.author ?? '알 수 없음'} (프로필 열기)
            </button>
          </Field>
          <Field label="형식">
            <span>{tone.format}</span>
          </Field>
          {tone.license && (
            <Field label="라이선스">
              <span>{tone.license}</span>
            </Field>
          )}
        </div>
      </div>
    </Sheet>
  )
}

function DropWhere() {
  return (
    <Sheet
      title="어디에 넣을까요?"
      foot={
        <>
          <span className="grow" />
          <button className="btn big" onClick={() => setUi({ sheet: null })}>
            취소
          </button>
        </>
      }
    >
      <div className="drop-where">
        <button className="btn big" onClick={() => placeDrop('amp')}>
          앰프 자리
        </button>
        <button className="btn big" onClick={() => placeDrop('pre')}>
          페달로 앰프 앞
        </button>
        <button className="btn big" onClick={() => placeDrop('post')}>
          앰프 뒤
        </button>
      </div>
    </Sheet>
  )
}


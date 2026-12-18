import { call } from '../engine/bridge'
import { isMac, isTauri } from '../platform'

export function PasteYoutube({ disabled, onLink, onError, primary }: {
  disabled: boolean; primary?: boolean; onLink: (url: string) => void; onError: (msg: string) => void
}) {
  async function paste() {
    try {
      const text = isMac && isTauri ? await call('reference_clipboard_url', { allowBlocks: false }) : await navigator.clipboard.readText()
      if (!text.trim()) throw Error('클립보드가 비어 있어요.')
      onLink(text.trim())
    } catch (e) {
      onError(isMac && isTauri ? String(e) : '클립보드를 읽을 수 없어요. 링크 입력란에 직접 붙여넣어 주세요.')
    }
  }
  return <button type="button" className={primary ? 'btn primary' : 'btn'} disabled={disabled} onClick={() => void paste()}>링크 붙여넣기</button>
}

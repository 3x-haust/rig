const P: Record<string, string> = {
  save: 'M2.5 2.5h8l3 3v8h-11z M5.5 2.5v4h5v-4 M5.5 13v-4h5v4',
  power: 'M8 1.8v6 M4.5 3.8a5.5 5.5 0 1 0 7 0',
  wave: 'M1.5 7v2 M4.75 4v8 M8 2v12 M11.25 5v6 M14.5 6.5v3',
  tune: 'M2 5h3m3 0h6 M2 11h6m3 0h3 M5 3v4h3V3z M8 9v4h3V9z',
  swap: 'M2 5h11l-3-3 M14 11H3l3 3',
  gear: 'M8 5.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8z M6.9 1.8h2.2l.4 1.8 1.3.7 1.7-.6 1.1 1.9-1.3 1.3v1.4l1.3 1.3-1.1 1.9-1.7-.6-1.3.7-.4 1.8H6.9l-.4-1.8-1.3-.7-1.7.6-1.1-1.9 1.3-1.3V6.9L2.4 5.6l1.1-1.9 1.7.6 1.3-.7z',
  trash: 'M3 4.5h10 M6 4.5v-2h4v2 M4.5 4.5l.5 9h6l.5-9 M8 7v4',
  redo: 'M11.5 6.5h-5a3.5 3.5 0 0 0 0 7H10 M9.5 4l2.5 2.5L9.5 9',
  pedal: 'M3 2h10v12H3z M6 5h.05 M10 5h.05 M6 9h4v2H6z',
  keys: 'M1 3.5h14v9H1z M4 6.5h.2 M7.9 6.5h.2 M11.8 6.5h.2 M5.5 9.5h5',
  settings: 'M2 5h12 M2 11h12 M5 3v4 M11 9v4',
  sidebar: 'M2.5 3.5h11v9h-11z M6.5 3.5v9',
  prev: 'M10 4L5.5 8 10 12z',
  next: 'M6 4l4.5 4L6 12z',
  down: 'M5 6.5l3 3 3-3',
  star: 'M8 2.6l1.6 3.4 3.7.4-2.8 2.5.8 3.7L8 10.7l-3.3 1.9.8-3.7-2.8-2.5 3.7-.4z',
  search: 'M7 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8z M10 10l3.5 3.5',
  close: 'M4 4l8 8 M12 4l-8 8',
  plus: 'M8 3v10 M3 8h10',
  more: 'M3.5 8h.01 M8 8h.01 M12.5 8h.01',
  fork: 'M6 2.5v6a2 2 0 0 0 4 0v-6 M8 10.5v3.5',
  metronome: 'M6 2.5h4l2.5 11h-9z M8 11l3-6',
  loop: 'M3 7.5a4 4 0 0 1 4-4h4 M9.5 1.5l2 2-2 2 M13 8.5a4 4 0 0 1-4 4H5 M6.5 14.5l-2-2 2-2',
  rec: 'M8 4.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z',
  play: 'M5 3.5l7 4.5-7 4.5z',
  stop: 'M4.5 4.5h7v7h-7z',
  undo: 'M4.5 6.5h5a3.5 3.5 0 0 1 0 7H6 M6.5 4l-2.5 2.5L6.5 9',
  warn: 'M8 2.5l6 11H2z M8 7v3 M8 11.8v.2',
  folder: 'M2.5 4.5h4l1.5 1.5h5.5v6.5h-11z',
  audio: 'M2.5 6.5h3l3-3v9l-3-3h-3z M11 5.5a3.5 3.5 0 0 1 0 5',
  screen: 'M2.5 3.5h11v7h-11z M6 13.5h4 M8 10.5v3',
  library: 'M3 3v10 M6 3v10 M9.5 3.3l2.8 9.4',
  account: 'M8 3a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z M3 13.5a5 5 0 0 1 10 0',
  min: 'M3.5 8.5h9',
  max: 'M3.5 3.5h9v9h-9z',
  restore: 'M5.5 5.5h7v7h-7z M3.5 10.5v-7h7',
  check: 'M3.5 8.5l3 3 6-7',
  grip: 'M6 4h.01 M10 4h.01 M6 8h.01 M10 8h.01 M6 12h.01 M10 12h.01',
}

export type IconName = keyof typeof P

export function Icon({ name, size = 16, fill = false, className }: { name: IconName; size?: number; fill?: boolean; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d={P[name]} fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.5} strokeLinecap="square" strokeLinejoin="miter" />
    </svg>
  )
}

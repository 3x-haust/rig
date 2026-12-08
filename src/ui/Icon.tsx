const P: Record<string, string> = {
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
  midi: 'M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11z M5.5 8h.01 M10.5 8h.01 M8 5.5h.01 M6.3 6.2h.01 M9.7 6.2h.01',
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

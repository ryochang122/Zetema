const D = {
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  pdf: 'M6 3h8l4 4v14H6zM14 3v4h4',
  web: 'M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18M12 3a9 9 0 100 18 9 9 0 000-18',
  folder: 'M3 6h6l2 2h10v11H3z',
  file: 'M6 3h8l4 4v14H6zM9 12h6M9 16h6',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
  up: 'M12 19V5M6 11l6-6 6 6',
  stop: 'M7 7h10v10H7z',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  close: 'M6 6l12 12M18 6L6 18',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14M16 16l4 4',
  undo: 'M9 7l-5 5 5 5M4 12h10a5 5 0 010 10',
  redo: 'M15 7l5 5-5 5M20 12H10a5 5 0 000 10',
  check: 'M5 12l5 5 9-10',
  minus: 'M5 12h14',
  down: 'M12 5v14M6 13l6 6 6-6',
  board: 'M3 5h7v6H3zM14 13h7v6h-7zM10 8h3a3 3 0 013 3v2',
  columns: 'M4 4h4v16H4zM10 4h4v11h-4zM16 4h4v14h-4z',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  solid: 'M3 12h18',
  dashed: 'M3 12h4M10 12h4M17 12h4',
  toward: 'M3 12h17M14 6l6 6-6 6',
  mutual: 'M4 12h16M9 7l-5 5 5 5M15 7l5 5-5 5',
  swap: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  key: 'M3 7h18v11H3zM7 11h.01M11 11h.01M15 11h.01M8 15h8',
} as const

export type IconName = keyof typeof D

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' || name === 'grip' ? 2.6 : 2} strokeLinecap="round" strokeLinejoin="round">
      <path d={D[name]} />
    </svg>
  )
}

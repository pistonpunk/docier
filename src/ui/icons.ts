const PATHS = {
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'm15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  paint: 'M5 4h12a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1M18 6h2v5a2 2 0 0 1-2 2h-6v2M11 15h2v5h-2z',
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z',
  italic: 'M10 5h7M7 19h7M14 5l-4 14',
  underline: 'M7 4v7a5 5 0 0 0 10 0V4M5 20h14',
  strike: 'M4 12h16M16.5 7.5C16 5.6 14.200 4.500 12 4.500c-2.600 0-4.500 1.300-4.500 3.400 0 .8.3 1.500.9 2.100M7.300 16c.5 2.200 2.300 3.500 4.800 3.500 2.700 0 4.600-1.400 4.600-3.600 0-.5-.1-1-.3-1.400',
  subscript: 'm4 6 8 9M12 6l-8 9M20 20h-4c0-1.500.5-2 1.800-2.600C19 16.800 20 16.300 20 15.200c0-.9-.8-1.700-2-1.700-.9 0-1.700.5-2 1.200',
  superscript: 'm4 10 8 9M12 10l-8 9M20 11h-4c0-1.500.5-2 1.800-2.600C19 7.800 20 7.300 20 6.200c0-.9-.8-1.700-2-1.700-.9 0-1.700.5-2 1.200',
  textColor: 'M7 15l5-12 5 12M8.700 11h6.600',
  highlight: 'm9 11-4 4v3h3l4-4M9 11l7-7 4 4-7 7zM13 7l4 4',
  link: 'M10 13.500a4 4 0 0 0 6 .4l2.500-2.500a4 4 0 0 0-5.700-5.700L11.500 7M14 10.500a4 4 0 0 0-6-.4l-2.500 2.500a4 4 0 0 0 5.700 5.700l1.300-1.300',
  unlink: 'M17 13l1.500-1.600a4 4 0 0 0-5.700-5.700L11.500 7M7 11l-1.500 1.600a4 4 0 0 0 5.700 5.700l1.300-1.300M8 3v3M3 8h3M16 21v-3M21 16h-3',
  image: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1M9 10.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3M20 15l-4-4L6 20',
  table: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1M4 9.500h16M4 14.500h16M12 4v16',
  alignLeft: 'M4 6h16M4 10h10M4 14h16M4 18h10',
  alignCenter: 'M4 6h16M7 10h10M4 14h16M7 18h10',
  alignRight: 'M4 6h16M10 10h10M4 14h16M10 18h10',
  alignJustify: 'M4 6h16M4 10h16M4 14h16M4 18h16',
  spacing: 'M11 6h9M11 12h9M11 18h9M6 5v14M3.500 7.500 6 5l2.500 2.500M3.500 16.500 6 19l2.500-2.500',
  bullets: 'M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01',
  numbers: 'M10 6h10M10 12h10M10 18h10M4 5l1.500-1v5M4 9h3M4 14.500c.2-.6.8-1 1.500-1 .9 0 1.500.5 1.500 1.300 0 1-3 2.200-3 3.700h3',
  multilevel: 'M8 6h12M12 12h8M16 18h4M4 6h.01M8 12h.01M12 18h.01',
  outdent: 'M4 5h16M11 10h9M11 14h9M4 19h16M7 9l-3 3 3 3',
  indent: 'M4 5h16M11 10h9M11 14h9M4 19h16M4 9l3 3-3 3',
  clear: 'M6 5h12M12 5l-3 14M7 19h5M15 14l5 5M20 14l-5 5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  down: 'm7 10 5 5 5-5',
  up: 'm7 14 5-5 5 5',
  right: 'm10 7 5 5-5 5',
  left: 'm14 7-5 5 5 5',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'm5 12.500 4.500 4.500L19 7.500',
  close: 'm6 6 12 12M18 6 6 18',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M20 20l-4-4',
  page: 'M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M14 3v5h5',
  header: 'M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M5 8h14M8.500 5.500h7',
  footer: 'M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M5 16h14M8.500 18.500h7',
  pageBreak: 'M6 3h12v6H6zM6 21h12v-6H6zM3 12h2M8 12h2M14 12h2M19 12h2',
  print: 'M7 8V4h10v4M7 17H5a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2M7 14h10v6H7z',
  download: 'M12 4v11M7.500 11l4.500 4.500L16.500 11M5 20h14',
  upload: 'M12 16V5M7.500 9 12 4.500 16.500 9M5 20h14',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10.500 11v5M13.500 11v5',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1M16 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3',
  cut: 'M6.500 9a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M6.500 20a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5M8.500 8 20 18M8.500 16 20 6',
  paste: 'M9 4h6v3H9zM15 5.500h3a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6.500a1 1 0 0 1 1-1h3',
  rowAbove: 'M4 13h16v7H4zM12 13v7M12 3v6M9 6h6',
  rowBelow: 'M4 4h16v7H4zM12 4v7M12 15v6M9 18h6',
  columnLeft: 'M13 4h7v16h-7zM13 12h7M3 12h6M6 9v6',
  columnRight: 'M4 4h7v16H4zM4 12h7M15 12h6M18 9v6',
  deleteRow: 'M4 4h16v6H4zM8 14l8 6M16 14l-8 6',
  deleteColumn: 'M4 4h6v16H4zM14 8l6 8M20 8l-6 8',
  merge: 'M4 5h16v14H4zM4 12h4M16 12h4M9.500 9.500 12 12l-2.500 2.500M14.500 9.500 12 12l2.500 2.500',
  split: 'M4 5h16v14H4zM12 5v14M7 12h.01M17 12h.01',
  borders: 'M4 4h16v16H4zM4 12h16M12 4v16',
  fill: 'm5 12 7-7 7 7-6 6a1.500 1.500 0 0 1-2 0zM5 12h14M9.500 7.500 7 5M20 16c.8 1.200 1.300 2 1.300 2.700a1.300 1.300 0 0 1-2.600 0c0-.7.500-1.500 1.300-2.700',
  top: 'M4 4h16M12 20V8M8.500 11.500 12 8l3.500 3.500',
  middle: 'M4 12h16M12 3v5M9.500 6 12 8.500 14.500 6M12 21v-5M9.500 18 12 15.500l2.500 2.500',
  bottom: 'M4 20h16M12 4v12M8.500 12.500 12 16l3.500-3.500',
  wrapInline: 'M4 5h16M4 19h16M5 9h6v6H5zM14 15h6',
  wrapSquare: 'M4 5h16M4 19h16M4 9h6v6H4zM13 9h7M13 12h7M13 15h7',
  wrapTop: 'M4 4h16M4 20h16M8 8h8v8H8z',
  wrapBehind: 'M4 6h16M4 10h16M4 14h16M4 18h16',
  wrapFront: 'M4 5h16M4 19h16M7 8h10v8H7zM9 12h6',
  repeat: 'M17 3l3 3-3 3M4 12V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 12v3a3 3 0 0 1-3 3H4',
  condition: 'M6 4v9a3 3 0 0 0 3 3h10M16 12.500l3.500 3.500-3.500 3.500M6 4l-2.500 2.500M6 4l2.500 2.500',
  placeholder: 'M8 4c-2 0-2.500 1-2.500 2.500v2.700c0 1.600-.6 2.800-2 2.800 1.400 0 2 1.200 2 2.800v2.700C5.500 19 6 20 8 20M16 4c2 0 2.500 1 2.500 2.500v2.700c0 1.600.6 2.800 2 2.800-1.400 0-2 1.200-2 2.800v2.700c0 1.500-.5 2.500-2.500 2.500M9.500 12h5',
  text: 'M5 6V4.500h14V6M12 4.500v15M9.500 19.500h5',
  calendar: 'M5 6h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1M4 10.500h16M8 4v4M16 4v4',
  number: 'M5 9h14M5 15h14M10 4 8 20M16 4l-2 16',
  toggle: 'M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7M16 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  eye: 'M3 12s3.300-6 9-6 9 6 9 6-3.300 6-9 6-9-6-9-6M12 14.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5',
  edit: 'M5 16l10-10 3 3L8 19H5zM13.500 7.500l3 3',
  external: 'M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4',
  symbol: 'M5 19h4v-2.500A6.500 6.500 0 0 1 12 4.500a6.500 6.500 0 0 1 3 12V19h4',
  line: 'M4 12h16M7 7h10M7 17h10',
  settings: 'M4 7h9M17 7h3M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4M4 17h3M11 17h9M9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  panel: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1M14.500 4v16',
  replace: 'M4 8h12l-3-3M20 16H8l3 3',
  columns: 'M5 5h5v14H5zM14 5h5v14h-5z',
  watermark: 'M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M9 17l6-6',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
} as const;

export type IconName = keyof typeof PATHS;

const DOTTED: ReadonlySet<string> = new Set(['more', 'grip']);

export const icon = (name: IconName, size = 18): SVGSVGElement => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'dx-icon');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[name]);
  if (DOTTED.has(name)) path.setAttribute('stroke-width', '2.6');
  svg.append(path);
  return svg;
};

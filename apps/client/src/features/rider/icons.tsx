// The frames' own icons (docs/design/handoff/12r), 24 × 24 stroke paths; `.ico` is the staff kit's.
const PATHS = {
  wifi: ['M2.5 8.5a14 14 0 0 1 19 0', 'M5.5 12a9.5 9.5 0 0 1 13 0', 'M8.5 15.5a5 5 0 0 1 7 0', 'M12 19v.01'],
  phone_device: ['M8 3h8a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', 'M11 18h2'],
  bike: ['M5.5 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M18.5 18a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M5.5 15h5l3-6h3', 'M14 5h3l1.5 10'],
  shield: ['M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z', 'M9 12l2 2 4-4'],
  bell: ['M6 10a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7z', 'M10 20a2 2 0 0 0 4 0'],
  battery: ['M3 8h15v8H3z', 'M21 11v2', 'M6 11v2', 'M9 11v2'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3.5 2'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  done: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M8 12.5l2.8 2.8L16 10'],
  cash: ['M3 7h18v10H3z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M6 10v.01', 'M18 14v.01'],
  undo: ['M9 14L4 9l5-5', 'M4 9h11a5 5 0 0 1 0 10h-3'],
  info: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 11v5', 'M12 8v.01'],
  call: ['M6 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5l1.5-2 4 1.5v3a2 2 0 0 1-2 2A15.5 15.5 0 0 1 4 5.5a2 2 0 0 1 2-2z'],
  del: ['M9 6h11v12H9l-6-6z', 'M12 10l4 4', 'M16 10l-4 4'],
  back: ['M15 6l-6 6 6 6'],
  card: ['M3 6h18v12H3z', 'M3 10h18'],
  picture: ['M4 5h16v14H4z', 'M4 16l5-5 4 4 3-3 4 4', 'M15 9v.01'],
  camera: ['M4 8h3l2-3h6l2 3h3v11H4z', 'M12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  bag: ['M5 8h14l-1 12H6z', 'M9 8V6a3 3 0 0 1 6 0v2'],
  place: ['M12 21c4-5 6-8 6-11a6 6 0 1 0-12 0c0 3 2 6 6 11z', 'M12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
  place_off: ['M4 4l16 16', 'M12 21c4-5 6-8 6-11a6 6 0 0 0-9-5', 'M6.3 8.5C5.500 12.500 8.500 16.500 12 21'],
  download: ['M12 4v11', 'M7 11l5 5 5-5', 'M5 20h14'],
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className={name === 'back' ? 'ico ico--dir' : 'ico'} viewBox="0 0 24 24" aria-hidden="true">
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

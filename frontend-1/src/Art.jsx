// Decorative illustrations and icons. They carry no text, so they are hidden from screen readers.

const C = {
  ink: '#0d0c22',
  plum: '#3a3546',
  pink: '#ea4c89',
  pinkSoft: '#f9ccdd',
  sun: '#ffc845',
  mint: '#7fd8be',
  lilac: '#b8a4ff',
  lilacSoft: '#ddd3ff',
  mist: '#ecebf0',
  white: '#ffffff',
};

const HEART = 'M0 9C-14 0-11-11-4.5-11-1.8-11 0-8.500 0-7 0-8.500 1.800-11 4.500-11 11-11 14 0 0 9Z';
const SHIELD = 'M0-50 42-35V-4C42 24 24 42 0 52-24 42-42 24-42-4V-35Z';

function Art({ viewBox = '0 0 400 300', children }) {
  return (
    <svg className="art" viewBox={viewBox} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

function Shield({ x, y, scale = 1, fill = C.pink }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <path d={SHIELD} fill={fill} stroke={fill} strokeWidth="8" strokeLinejoin="round" />
      <path d="M-18 0-5 14 19-13" fill="none" stroke={C.white} strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

function Person({ x, y, r = 30, bg, fg = C.ink }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${r / 30})`}>
      <circle r="30" fill={bg} />
      <circle cy="-7" r="9" fill={fg} />
      <path d="M-17 19C-17 7-9 5 0 5S17 7 17 19C12 24 6 26 0 26S-12 24-17 19Z" fill={fg} />
    </g>
  );
}

// A phone conversation where the hurtful messages are covered
export function HeroArt() {
  return (
    <Art viewBox="0 0 620 440">
      <rect width="620" height="440" fill="#f0ecff" />
      <circle cx="82" cy="392" r="130" fill="#ffecc0" />
      <circle cx="566" cy="52" r="104" fill="#d3efe5" />
      <rect x="196" y="36" width="236" height="440" rx="34" fill={C.ink} />
      <rect x="206" y="46" width="216" height="430" rx="25" fill={C.white} />
      <Person x={388} y={82} r={19} bg={C.pinkSoft} fg={C.pink} />
      <rect x="290" y="71" width="68" height="9" rx="4.500" fill={C.ink} />
      <rect x="314" y="87" width="44" height="7" rx="3.500" fill="#c9c6d3" />
      <path d="M206 116H422" stroke={C.mist} strokeWidth="2" />
      <rect x="282" y="134" width="124" height="42" rx="21" fill={C.mist} />
      <rect x="302" y="151" width="84" height="8" rx="4" fill="#b4b0c2" />
      <rect x="222" y="190" width="104" height="42" rx="21" fill={C.lilacSoft} />
      <rect x="242" y="207" width="64" height="8" rx="4" fill="#8f79e0" />
      {[248, 302].map((y, i) => (
        <g key={y}>
          <rect x={i ? 258 : 238} y={y} width={i ? 148 : 168} height="42" rx="21" fill={C.plum} />
          <path d={`M${i ? 282 : 262} ${y + 21}H382`} stroke="#8d84a3" strokeWidth="8" strokeLinecap="round" strokeDasharray="22 15" />
        </g>
      ))}
      <rect x="222" y="358" width="126" height="42" rx="21" fill={C.lilacSoft} />
      <rect x="242" y="375" width="86" height="8" rx="4" fill="#8f79e0" />
      <Shield x={184} y={278} scale={1.35} />
      <g transform="translate(494 238)">
        <path d="M-56-36H56A18 18 0 0 1 74-18V18A18 18 0 0 1 56 36H-34L-58 56V36A18 18 0 0 1-74 18V-18A18 18 0 0 1-56-36Z" fill={C.white} />
        {[-36, 0, 36].map((x) => <path key={x} d={HEART} transform={`translate(${x} 1)`} fill={C.pink} />)}
      </g>
      <Person x={530} y={360} r={38} bg={C.sun} />
      <Person x={462} y={374} r={38} bg={C.pinkSoft} />
      <Person x={92} y={98} r={38} bg={C.white} fg={C.plum} />
    </Art>
  );
}

export function ReportArt() {
  return (
    <Art>
      <rect width="400" height="300" fill="#fdeaf1" />
      <circle cx="52" cy="272" r="104" fill="#fbdbe7" />
      <rect x="116" y="48" width="168" height="260" rx="22" fill={C.white} />
      <Person x={248} y={90} r={22} bg={C.mist} fg={C.plum} />
      <rect x="146" y="78" width="66" height="9" rx="4.500" fill={C.ink} />
      <rect x="168" y="95" width="44" height="7" rx="3.500" fill="#c9c6d3" />
      {[134, 178, 222].map((y, i) => (
        <g key={y}>
          <rect x="140" y={y} width="120" height="32" rx="16" fill={i === 1 ? C.ink : C.mist} />
          <circle cx="242" cy={y + 16} r="7" fill={i === 1 ? C.sun : C.white} />
          <rect x={i === 2 ? 178 : 160} y={y + 12} width={i === 2 ? 48 : 66} height="8" rx="4" fill={i === 1 ? C.white : '#b4b0c2'} />
        </g>
      ))}
      <g transform="translate(312 92) rotate(10)">
        <path d="M-20 62V-46" stroke={C.ink} strokeWidth="9" strokeLinecap="round" />
        <path d="M-16-44H46L30-20 46 4H-16Z" fill={C.sun} stroke={C.sun} strokeWidth="6" strokeLinejoin="round" />
      </g>
    </Art>
  );
}

export function SearchArt() {
  return (
    <Art>
      <rect width="400" height="300" fill={C.sun} />
      <circle cx="356" cy="28" r="92" fill="#ffdb82" />
      {[0, 1, 2].flatMap((row) =>
        [0, 1, 2, 3].map((col) => (
          <Person key={`${row}-${col}`} x={74 + col * 84} y={66 + row * 84} r={29} bg={C.white} fg="#c9c6d3" />
        ))
      )}
      <path d="M210 196 270 262" stroke={C.ink} strokeWidth="24" strokeLinecap="round" />
      <circle cx="166" cy="148" r="70" fill={C.white} stroke={C.ink} strokeWidth="15" />
      <Person x={166} y={148} r={46} bg={C.pinkSoft} fg={C.pink} />
    </Art>
  );
}

export function CommunityArt() {
  return (
    <Art>
      <rect width="400" height="300" fill={C.mint} />
      <circle cx="200" cy="318" r="156" fill="#a9e6d4" />
      <path d="M104 46H226A24 24 0 0 1 250 70V108A24 24 0 0 1 226 132H142L112 158V132H104A24 24 0 0 1 80 108V70A24 24 0 0 1 104 46Z" fill={C.white} />
      {[122, 165, 208].map((x) => <path key={x} d={HEART} transform={`translate(${x} 90) scale(1.25)`} fill={C.pink} />)}
      <path d="M262 104H318A20 20 0 0 1 338 124V148A20 20 0 0 1 318 168H314V188L290 168H262A20 20 0 0 1 242 148V124A20 20 0 0 1 262 104Z" fill={C.ink} />
      <path d="M266 128H314M284 146H314" stroke={C.white} strokeWidth="8" strokeLinecap="round" />
      <Person x={108} y={236} r={43} bg={C.sun} />
      <Person x={292} y={236} r={43} bg={C.lilac} />
      <Person x={200} y={228} r={52} bg={C.pinkSoft} fg={C.pink} />
    </Art>
  );
}

export function ExtensionArt() {
  return (
    <Art>
      <rect width="400" height="300" fill={C.lilac} />
      <circle cx="40" cy="40" r="84" fill={C.lilacSoft} />
      <rect x="54" y="62" width="292" height="260" rx="18" fill={C.white} />
      <path d="M54 98V80A18 18 0 0 1 72 62H328A18 18 0 0 1 346 80V98Z" fill={C.ink} />
      <circle cx="78" cy="80" r="5" fill={C.pink} /><circle cx="95" cy="80" r="5" fill={C.sun} /><circle cx="112" cy="80" r="5" fill={C.mint} />
      <rect x="196" y="118" width="126" height="34" rx="17" fill={C.mist} />
      <rect x="170" y="164" width="152" height="34" rx="17" fill={C.plum} />
      <path d="M192 181H302" stroke="#8d84a3" strokeWidth="7" strokeLinecap="round" strokeDasharray="20 13" />
      <rect x="196" y="210" width="126" height="34" rx="17" fill={C.plum} />
      <path d="M218 227H302" stroke="#8d84a3" strokeWidth="7" strokeLinecap="round" strokeDasharray="20 13" />
      <rect x="180" y="256" width="142" height="34" rx="17" fill={C.mist} />
      <Shield x={118} y={196} scale={1.05} />
    </Art>
  );
}

const ICONS = {
  go: 'M19 12H5m6-6-6 6 6 6',
  download: 'M12 4v11m-5-5 5 5 5-5M5 20h14',
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4Z',
  report: 'M6 21V4h12l-3 4.500L18 13H6',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4.500 4.500',
  community: 'M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
  extension: 'M10 7V5.500a2 2 0 0 1 4 0V7h5v5h-1.500a2 2 0 0 0 0 4H19v4H5v-4h1.500a2 2 0 0 0 0-4H5V7Z',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 8c0-4 4-5 8-5s8 1 8 5',
};

export function Icon({ name }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={ICONS[name]} fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

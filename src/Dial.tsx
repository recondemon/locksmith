// The markings and the pointer share the same center, even on narrow screens.
export function Dial() {
  return <svg viewBox="-300 -300 600 600" className="dial" aria-hidden="true">
    <defs>
      <linearGradient id="rim" x2=".9" y2="1">
        <stop stopColor="#b6dafa"/><stop offset=".3" stopColor="#40588c"/><stop offset=".6" stopColor="#101d40"/><stop offset="1" stopColor="#5576b2"/>
      </linearGradient>
      <linearGradient id="face" x2=".6" y2="1">
        <stop stopColor="#294779"/><stop offset="1" stopColor="#101c3d"/>
      </linearGradient>
      <radialGradient id="steel" cx=".31" cy=".22" r=".8">
        <stop stopColor="#5382cc"/><stop offset=".3" stopColor="#31599a"/><stop offset=".83" stopColor="#162e65"/><stop offset="1" stopColor="#0d2151"/>
      </radialGradient>
    </defs>
    <circle r="285" fill="none" stroke="#b9d4fa" opacity=".14"/>
    <circle r="252" fill="url(#rim)" stroke="#050f22" strokeWidth="4"/>
    <circle r="244" fill="url(#face)" stroke="#101d3b" strokeWidth="3"/>
    <path d="M-10 -233H10L0 -218Z" fill="#ffcc7e"/>
    <circle r="205" fill="#0c1931" stroke="#8ea7de" strokeOpacity=".6" strokeWidth="2"/>
    <g transform="rotate(28.8)">
      {Array.from({ length: 100 }, (_, i) => <g key={i} transform={'rotate(' + (i * 3.6) + ')'}>
        <path d={'M0 -195v' + (i % 10 === 0 ? 21 : i % 5 ? 8 : 14)} stroke="#c5dcff"
          opacity={i % 5 ? .6 : 1} strokeWidth={i % 5 ? 1.4 : 2.7}/>
        {i % 10 === 0 && <text y="-148" textAnchor="middle" fontSize="21" fontWeight="600" fill="#d8e8ff">{i}</text>}
      </g>)}
    </g>
    <circle r="129" fill="url(#rim)"/><circle r="125" fill="url(#steel)"/>
    {Array.from({ length: 92 }, (_, i) => <path key={i} d="M0 -122V-110" stroke="#a5cbff"
      opacity=".55" strokeWidth="1.6" transform={'rotate(' + (i * 360 / 92) + ')'}/>)}
    <circle r="104" fill="url(#face)" stroke="#0a1832" strokeWidth="4"/>
    <circle r="99" fill="url(#steel)" stroke="#547ab2"/>
    <circle r="85" fill="none" stroke="#adceff" strokeOpacity=".24"/>
    <path d="M-12 3a23 23 0 1 1 24 0L22 42h-44Z" fill="#091631" stroke="#7697cb" strokeWidth="2"/>
  </svg>
}

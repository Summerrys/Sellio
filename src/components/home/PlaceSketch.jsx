import React from 'react';
import { usePinPicture } from '@/home/usePinPicture';
import '@/home/place.css';

// A street of Sellio's map, drawn, with the seller's own pin on it: what they are asked for, before they have a place.
const wall = (x, y, w, h, up, [top, side, front], n) => (
  <g key={n}>
    <path d={`M${x} ${y - up}l${w * 0.92} ${w * 0.24}l0 ${up}l-${w * 0.92} -${w * 0.24}z`} fill={front} />
    <path d={`M${x + w * 0.92} ${y - up + w * 0.24}l${h * 0.5} -${h * 0.62}l0 ${up}l-${h * 0.5} ${h * 0.62}z`} fill={side} />
    <path d={`M${x} ${y - up}l${h * 0.5} -${h * 0.62}l${w * 0.92} ${w * 0.24}l-${h * 0.5} ${h * 0.62}z`} fill={top} />
  </g>
);
const PEACH = ['#fbe6d4', '#e9c8ac', '#f3d6bd'], LILAC = ['#e9e2f6', '#cdc2e4', '#dbd1ee'], SAND = ['#fbf0cd', '#e6d49d', '#f1e2b6'], ROSE = ['#fbe1e1', '#e6bfc0', '#f1d0d1'];
const TREES = [[34, 118], [52, 128], [70, 136], [22, 134], [44, 146], [300, 36], [316, 44], [284, 30], [330, 54], [262, 142], [280, 150], [210, 28], [226, 22]];
export default function PlaceSketch({ shop }) {
  const pin = usePinPicture(shop);
  return (
    <div className="relative h-36 w-full overflow-hidden rounded-xl border border-slate-200" aria-hidden="true">
      <svg viewBox="0 0 344 160" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full">
        <rect width="344" height="160" fill="#f1f0f5" />
        <path d="M-10 108l96 26 20 40h-120z" fill="#c4eab0" /><path d="M250 -10l110 30v52l-124 -34z" fill="#c4eab0" />
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M-20 74L364 172M96 -20L150 180M214 -20L286 190" stroke="#dedbea" strokeWidth="17" />
          <path d="M-20 74L364 172M96 -20L150 180M214 -20L286 190" stroke="#fff" strokeWidth="14" />
          <path d="M-20 8L364 106" stroke="#efc58e" strokeWidth="21" /><path d="M-20 8L364 106" stroke="#ffdcab" strokeWidth="17" />
        </g>
        {wall(8, 66, 74, 34, 20, PEACH, 1)}{wall(26, -2, 58, 30, 14, LILAC, 2)}{wall(128, 6, 74, 30, 18, SAND, 3)}{wall(140, 96, 88, 34, 22, LILAC, 4)}{wall(258, 118, 74, 36, 22, ROSE, 5)}{wall(158, 158, 80, 34, 16, PEACH, 6)}{wall(286, 72, 70, 30, 16, SAND, 7)}
        {TREES.map(([x, y], n) => <g key={n}><ellipse cx={x + 1.5} cy={y + 4.6} rx="4.4" ry="1.9" fill="rgba(30,60,20,.14)" /><circle cx={x} cy={y} r="4.6" fill="#79c56a" /><circle cx={x - 1.1} cy={y - 1.4} r="2.6" fill="#98d987" /></g>)}
        {[[62, 40, '#f97316'], [292, 84, '#9333ea']].map(([x, y, fill]) => <g key={x}><circle cx={x} cy={y + 1.2} r="11.4" fill="rgba(30,18,56,.18)" /><circle cx={x} cy={y} r="11" fill="#fff" /><circle cx={x} cy={y} r="8.7" fill={fill} /></g>)}
      </svg>
      {pin && <div className="pp-pin" style={{ left: '50%', top: '66%' }}><i style={{ transform: 'none' }} /><img src={pin.src} width={pin.width} height={pin.height} alt="" draggable="false" /></div>}
    </div>
  );
}

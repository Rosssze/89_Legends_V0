import React from 'react';
import './TableAtmosphere.css';

interface DustMote {
  id: number;
  left: string;
  top: string;
  size: number;
  delay: string;
  duration: string;
  driftX: string;
}

const DUST_MOTES: DustMote[] = [
  { id: 1, left: '8%', top: '76%', size: 3, delay: '0s', duration: '11s', driftX: '18px' },
  { id: 2, left: '15%', top: '34%', size: 2.5, delay: '-2.4s', duration: '13s', driftX: '-14px' },
  { id: 3, left: '23%', top: '62%', size: 3.5, delay: '-5.1s', duration: '10.5s', driftX: '22px' },
  { id: 4, left: '31%', top: '22%', size: 2, delay: '-1.3s', duration: '14s', driftX: '-16px' },
  { id: 5, left: '39%', top: '81%', size: 3, delay: '-6.8s', duration: '12s', driftX: '12px' },
  { id: 6, left: '47%', top: '44%', size: 4, delay: '-3.5s', duration: '11.5s', driftX: '-20px' },
  { id: 7, left: '54%', top: '69%', size: 2.5, delay: '-7.9s', duration: '13.5s', driftX: '16px' },
  { id: 8, left: '62%', top: '28%', size: 3, delay: '-0.8s', duration: '12.5s', driftX: '-12px' },
  { id: 9, left: '70%', top: '57%', size: 3.5, delay: '-4.2s', duration: '10.8s', driftX: '20px' },
  { id: 10, left: '78%', top: '84%', size: 2, delay: '-8.6s', duration: '14.5s', driftX: '-18px' },
  { id: 11, left: '85%', top: '38%', size: 3, delay: '-2.9s', duration: '11.2s', driftX: '14px' },
  { id: 12, left: '92%', top: '66%', size: 2.5, delay: '-6.1s', duration: '13.2s', driftX: '-15px' },
  { id: 13, left: '19%', top: '48%', size: 2.5, delay: '-9.4s', duration: '12.8s', driftX: '15px' },
  { id: 14, left: '43%', top: '18%', size: 3, delay: '-4.7s', duration: '11.8s', driftX: '-10px' },
  { id: 15, left: '66%', top: '41%', size: 2, delay: '-7.2s', duration: '13.8s', driftX: '19px' },
  { id: 16, left: '81%', top: '20%', size: 3.5, delay: '-1.9s', duration: '12.2s', driftX: '-22px' },
];

export const TableAtmosphere: React.FC = () => {
  return (
    <div className="table-atmosphere" aria-hidden="true">
      {/* Slow-moving overhead casino light rays */}
      <div className="table-atmosphere__rays">
        <div className="table-atmosphere__ray table-atmosphere__ray--1" />
        <div className="table-atmosphere__ray table-atmosphere__ray--2" />
        <div className="table-atmosphere__ray table-atmosphere__ray--3" />
      </div>

      {/* Floating ambient dust motes */}
      <div className="table-atmosphere__dust-layer">
        {DUST_MOTES.map((mote) => (
          <span
            key={mote.id}
            className="table-atmosphere__dust"
            style={
              {
                left: mote.left,
                top: mote.top,
                width: `${mote.size}px`,
                height: `${mote.size}px`,
                animationDelay: mote.delay,
                animationDuration: mote.duration,
                '--dust-drift-x': mote.driftX,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
    </div>
  );
};

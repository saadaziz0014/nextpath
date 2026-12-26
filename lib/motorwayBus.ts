import type { Coordinate } from './routeData';
import type { Place, RouteThroughPoint } from './routes';

const lahoreTerminal: Place = { label: 'Lahore · Daewoo Bus Terminal, Thokar Niaz Baig', coordinate: [74.23851, 31.46910] };
const multanTerminal: Place = { label: 'Multan · Daewoo Bus Terminal (Main), Gaddafi Chowk', coordinate: [71.51116, 30.20973] };
const m3MultanBound: Coordinate = [72.58316, 30.85493];
const m3LahoreBound: Coordinate = [72.58307, 30.85503];

export type MotorwayBusDirection = 'outbound' | 'return';

export const MOTORWAY_BUS_JOURNEYS = {
  outbound: {
    label: 'Lahore to Multan',
    start: lahoreTerminal,
    end: multanTerminal,
    via: [{ coordinate: m3MultanBound, bearing: 245 }],
  },
  return: {
    label: 'Multan to Lahore',
    start: multanTerminal,
    end: lahoreTerminal,
    via: [{ coordinate: m3LahoreBound, bearing: 49 }],
  },
} satisfies Record<MotorwayBusDirection, { label: string; start: Place; end: Place; via: RouteThroughPoint[] }>;

import MapSimulator from '@/app/components/MapSimulator';

export const metadata = {
  title: 'Motorway Bus · Lahore–Multan | NextPath',
  description: 'Drive a coach between Lahore and Multan via the M-3 and M-4 in either direction on a top-down navigation map.',
};

export default function MotorwayBusPage() {
  return <main><MapSimulator motorwayBus /></main>;
}

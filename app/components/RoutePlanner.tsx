'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { BusFront, ChevronDown, ChevronUp, Crosshair, Globe, LocateFixed, LoaderCircle, Search, X } from 'lucide-react';
import type { Coordinate } from '@/lib/routeData';
import { searchPlaces, type Place } from '@/lib/routes';
import { MOTORWAY_BUS_JOURNEYS, type MotorwayBusDirection } from '@/lib/motorwayBus';

export type Endpoint = 'start' | 'end';
export interface PlaceDraft { query: string; place: Place | null }

function PlaceSearch({ label, draft, token, disabled, onEdit, onSelect, onPick, country, getSearchProximity, locating, onUseLocation }: {
  locating: boolean; onUseLocation: () => void;
  country: 'pk' | 'worldwide'; getSearchProximity: () => Coordinate;
  label: string; draft: PlaceDraft; token: string; disabled: boolean;
  onEdit: (query: string) => void; onSelect: (place: Place) => void; onPick: () => void;
}) {
  const [results, setResults] = useState<Place[]>([]);
  const [resultQuery, setResultQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  useEffect(() => () => requestRef.current?.abort(), []);
  const search = async (event: React.FormEvent) => {
    event.preventDefault();
    if (draft.query.trim().length < 2) return;
    requestRef.current?.abort();
    const controller = new AbortController(); requestRef.current = controller;
    setLoading(true); setError(null); setResults([]); setResultQuery(draft.query);
    try {
      const places = await searchPlaces(draft.query.trim(), token, AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]), { country, proximity: getSearchProximity() });
      if (controller.signal.aborted) return;
      setResults(places);
      if (!places.length) setError(country === 'pk' ? 'No matching places in Pakistan. Add a city name, try Worldwide, or pick on the map.' : 'No places found. Add a city name or pick on the map.');
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error && failure.name === 'TimeoutError' ? 'Search timed out. Try again.' : failure instanceof Error ? failure.message : 'Search failed.');
    } finally { if (!controller.signal.aborted) setLoading(false); }
  };
  return <div>
    <form onSubmit={search}>
      <label className="mb-1.5 block text-xs text-slate-400" htmlFor={`place-${label}`}>{label}</label>
      <div className="flex gap-2">
        <input id={`place-${label}`} value={draft.query} onChange={event => { requestRef.current?.abort(); setLoading(false); setResults([]); setError(null); onEdit(event.target.value); }} placeholder="Place or latitude, longitude" className="min-w-0 flex-1 rounded-lg border border-slate-600 bg-slate-950/70 px-3 py-2 text-sm" />
        <button type="submit" disabled={disabled || loading || draft.query.trim().length < 2} aria-label={`Search ${label.toLowerCase()}`} className="rounded-lg border border-slate-600 px-2 disabled:opacity-40">{loading ? <LoaderCircle size={17} className="animate-spin" /> : <Search size={17} />}</button>
        <button type="button" onClick={onPick} disabled={disabled} aria-label={`Pick ${label.toLowerCase()} on map`} className="rounded-lg border border-slate-600 px-2 text-sky-300 disabled:opacity-40"><Crosshair size={17} /></button>
      </div>
    </form>
    <button type="button" onClick={onUseLocation} disabled={disabled || locating} aria-label={`Use my location as ${label.toLowerCase()}`} className="mt-2 flex items-center gap-1.5 rounded-lg px-1 py-1 text-xs text-sky-300 hover:text-sky-200 disabled:opacity-40">{locating ? <LoaderCircle size={14} className="animate-spin" /> : <LocateFixed size={14} />}{locating ? 'Finding your location...' : 'Use my location'}</button>
    {results.length > 0 && resultQuery === draft.query && <ul aria-label={`${label} search results`} className="mt-2 max-h-36 overflow-y-auto rounded-lg border border-slate-700 bg-slate-950">{results.map((place, index) => <li key={`${place.coordinate.join(',')}-${index}`}><button onClick={() => { onSelect(place); setResults([]); setError(null); }} className="w-full border-b border-slate-800 px-3 py-2 text-left text-xs hover:bg-slate-800">{place.label}</button></li>)}</ul>}
    {error && <p role="alert" className="mt-2 text-xs text-amber-300">{error}</p>}
  </div>;
}

function ApproximateAction({ endpoint, disabled, onApproximate }: { endpoint: Endpoint; disabled: boolean; onApproximate: () => void }) {
  return <button type="button" onClick={onApproximate} disabled={disabled} aria-label={`Use approximate location as ${endpoint === 'start' ? 'start' : 'destination'}`} className="flex items-center gap-1.5 text-xs font-semibold text-sky-300 underline-offset-4 hover:underline disabled:opacity-40"><Globe size={14} />Use approximate location</button>;
}

interface Props {
  busJourney?: {
    direction: MotorwayBusDirection; onDirectionChange: (direction: MotorwayBusDirection) => void;
    freeMode: boolean; onModeChange: (free: boolean) => void;
  };
  expanded: boolean; onExpanded: (expanded: boolean) => void;
  locating: Endpoint | null; locationError: string | null; onUseLocation: (endpoint: Endpoint) => void;
  fallbackEndpoint: Endpoint | null; onApproximate: (endpoint: Endpoint) => void;
  getSearchProximity: () => Coordinate;
  token: string; start: PlaceDraft; end: PlaceDraft; picking: Endpoint | null;
  onFreeDrive: () => void;
  loading: boolean; ready: boolean; error: string | null; hasRoute: boolean;
  onEdit: (endpoint: Endpoint, query: string) => void;
  onSelect: (endpoint: Endpoint, place: Place) => void;
  onPick: (endpoint: Endpoint | null) => void;
  onBuild: () => void; onPreset: () => void; onOverview: () => void;
}
export default function RoutePlanner({ busJourney, locating, locationError, onUseLocation, fallbackEndpoint, onApproximate, getSearchProximity, token, start, end, picking, loading, ready, error, hasRoute, onFreeDrive, onEdit, onSelect, onPick, onBuild, onPreset, onOverview, expanded, onExpanded: setExpanded }: Props) {
  const [country, setCountry] = useState<'pk' | 'worldwide'>('pk');
  const freeBus = busJourney?.freeMode === true;
  return <section aria-label="Route planner" className="road-journey">
    <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} aria-controls={expanded ? 'road-journey-panel' : undefined} className="road-sidebar-button glass">{busJourney ? <><BusFront size={16} aria-hidden="true" /> Motorway bus</> : 'Journey'} {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</button>
    {expanded && <div id="road-journey-panel" className="road-sidebar-panel glass space-y-3 overflow-y-auto rounded-2xl p-4">
      <nav aria-label="Transport modes" className="flex flex-wrap gap-2 border-b border-slate-700 pb-2 text-xs">
        {busJourney ? <Link href="/" className="rounded-lg px-2 py-2 text-sky-300 hover:bg-slate-800">Road</Link> :
          <Link href="/bus" className="flex items-center gap-1.5 rounded-lg px-2 py-2 text-teal-300 hover:bg-slate-800"><BusFront size={15} aria-hidden="true" />Motorway bus</Link>}
        <Link href="/rail" className="rounded-lg px-2 py-2 text-emerald-300 hover:bg-slate-800">Pakistan Rail</Link>
        <Link href="/metro" className="rounded-lg px-2 py-2 text-orange-300 hover:bg-slate-800">Orange Line</Link>
        <Link href="/metrobus" className="rounded-lg px-2 py-2 text-rose-300 hover:bg-slate-800">Metrobus</Link>
      </nav>
      {busJourney && <div role="group" aria-label="Bus driving mode" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-950/60 p-1 text-sm">
        <button type="button" onClick={() => busJourney.onModeChange(false)} aria-pressed={!freeBus}
          className="rounded-lg px-2 py-2 font-semibold text-slate-300 aria-pressed:bg-slate-700 aria-pressed:text-teal-200">Terminal route</button>
        <button type="button" onClick={() => busJourney.onModeChange(true)} aria-pressed={freeBus}
          className="rounded-lg px-2 py-2 font-semibold text-slate-300 aria-pressed:bg-slate-700 aria-pressed:text-teal-200">Free drive</button>
      </div>}
      {busJourney && !freeBus ? <div className="space-y-2">
        <h1 className="text-sm font-semibold text-teal-100">M-3 and M-4 motorway journey</h1>
        <label className="flex items-center justify-between gap-2 text-xs text-slate-300">Journey direction
          <select value={busJourney.direction} onChange={event => busJourney.onDirectionChange(event.target.value as MotorwayBusDirection)} className="rounded-lg border border-slate-600 bg-slate-950 px-2 py-2">
            <option value="outbound">{MOTORWAY_BUS_JOURNEYS.outbound.label}</option>
            <option value="return">{MOTORWAY_BUS_JOURNEYS.return.label}</option>
          </select>
        </label>
        <p className="text-xs text-slate-300">{start.query} → {end.query}</p>
      </div> : <>
      <label className="flex items-center justify-between gap-2 text-xs text-slate-300">Search region<select aria-label="Search region" value={country} onChange={event => setCountry(event.target.value as 'pk' | 'worldwide')} className="rounded-lg border border-slate-600 bg-slate-950 px-2 py-2"><option value="pk">Pakistan</option><option value="worldwide">Worldwide</option></select></label>
      <p className="text-[11px] text-slate-400">Nearby results are prioritized using the map view. Add a city name for a distant place.</p>
      <PlaceSearch locating={locating === 'start'} onUseLocation={() => onUseLocation('start')} key={`${country}-start`} country={country} getSearchProximity={getSearchProximity} label="Start" draft={start} token={token} disabled={!ready || loading} onEdit={query => onEdit('start', query)} onSelect={place => onSelect('start', place)} onPick={() => { onPick('start'); setExpanded(false); }} />
      <button disabled={!ready || loading || !start.place} onClick={() => { onFreeDrive(); setExpanded(false); }} className="w-full rounded-xl border border-sky-400 px-4 py-2.5 text-sm font-semibold text-sky-300 disabled:opacity-40">{freeBus ? 'Drive from selected start' : 'Free drive from start'}</button>
      <p className="text-[11px] text-slate-400">Hold A or D while moving to adjust your lane position and take connected turns.</p>
      {!freeBus && <PlaceSearch locating={locating === 'end'} onUseLocation={() => onUseLocation('end')} key={`${country}-end`} country={country} getSearchProximity={getSearchProximity} label="Destination" draft={end} token={token} disabled={!ready || loading} onEdit={query => onEdit('end', query)} onSelect={place => onSelect('end', place)} onPick={() => { onPick('end'); setExpanded(false); }} />}
      {locating && <p role="status" className="text-xs text-sky-300">Finding your location for your {locating === 'start' ? 'start' : 'destination'}...</p>}
      {locationError && <div role="alert" className="space-y-2"><p className="text-xs text-amber-300">{locationError}</p>{fallbackEndpoint && <ApproximateAction endpoint={fallbackEndpoint} disabled={!ready || loading || locating !== null} onApproximate={() => onApproximate(fallbackEndpoint)} />}</div>}
      <p className="text-[11px] text-slate-500">Search then choose a result, or use the target buttons to pick on the map.</p>
      </>}
      {!freeBus && (!busJourney || !hasRoute) && <button disabled={!ready || loading || !start.place || !end.place} onClick={() => { onBuild(); setExpanded(false); }} className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-400 px-4 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-40">{loading && <LoaderCircle size={16} className="animate-spin" />}{loading ? 'Finding road route…' : busJourney ? 'Start bus journey' : 'Build road route'}</button>}
      {error && <p role="alert" className="text-xs text-amber-300">{error}</p>}
      {(!busJourney || hasRoute) && <div className="flex justify-between gap-3 text-xs">{!busJourney && <button disabled={loading} onClick={onPreset} className="text-slate-400 underline underline-offset-4 disabled:opacity-40">Lahore → Karachi example</button>}{hasRoute && <button onClick={onOverview} className="text-sky-300">Route overview</button>}</div>}
    </div>}
    {loading && !expanded && <p role="status" className="border-t border-slate-700 px-4 py-3 text-xs text-sky-300">Finding road route…</p>}
    {locating && !expanded && <p role="status" className="border-t border-slate-700 px-4 py-3 text-xs text-sky-300">Finding your location for {locating === 'start' ? 'start' : 'destination'}...</p>}
    {locationError && !expanded && <div role="alert" className="space-y-2 border-t border-slate-700 px-4 py-3 text-xs text-amber-300"><p>{locationError}</p><div className="flex flex-wrap items-center gap-3"><button onClick={() => setExpanded(true)} className="underline">Edit journey</button>{fallbackEndpoint && <ApproximateAction endpoint={fallbackEndpoint} disabled={!ready || loading || locating !== null} onApproximate={() => onApproximate(fallbackEndpoint)} />}</div></div>}
    {error && !expanded && <div role="alert" className="border-t border-slate-700 px-4 py-3 text-xs text-amber-300">{error}<button onClick={() => setExpanded(true)} className="ml-2 underline">{busJourney ? 'Open journey' : 'Edit route'}</button></div>}
    {picking && <div role="status" className="flex items-center justify-between gap-2 border-t border-slate-700 bg-sky-950/70 px-4 py-3 text-xs text-sky-200">Click the map to set your {picking === 'start' ? 'start' : 'destination'}.<button onClick={() => onPick(null)} aria-label="Cancel map selection"><X size={16} /></button></div>}
  </section>;
}






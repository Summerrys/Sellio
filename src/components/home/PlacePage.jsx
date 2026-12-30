import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { setWorkerUrl } from 'maplibre-gl';

// "Where is your shop?" with its map (src/home/PlacePicker.jsx), as ShopPlacePicker.jsx loads it when it is opened.
setWorkerUrl(workerUrl);
export { default } from '@/home/PlacePicker';

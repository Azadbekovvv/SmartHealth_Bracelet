import { browserCenter, createBrowserTracker } from '../../shared/browser-geofencing';
import { onSessionChange } from './session';
import { wellnessApi } from './wellness-api';

const browser = createBrowserTracker(wellnessApi);
export const zoneTracker = { ...browser, start: (background = false) => background ? Promise.resolve() : browser.start() };
onSessionChange(() => browser.stop('', false));
export const canTrackInBackground = false;
export const currentZoneCenter = browserCenter;
export async function createZoneChannels() {}

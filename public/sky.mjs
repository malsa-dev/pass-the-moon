import {Observer, Body, Equator, Horizon, Illumination, MoonPhase, MakeTime, AngleBetween, ObserverVector} from './vendor/astronomy.mjs';
import {cities} from './cities.mjs';

const sites = new Map();

export function observe(city, stamp) {
  if (!Object.hasOwn(cities, city)) throw new RangeError('Unknown observatory');
  if (!sites.has(city)) {
    const {lat, lon} = cities[city];
    sites.set(city, new Observer(lat, lon, 0));
  }
  const site = sites.get(city);
  const time = MakeTime(new Date(stamp));
  function horizon(body) {
    const {ra, dec} = Equator(body, time, site, true, true);
    // Topocentric, apparent of date, with no atmospheric refraction.
    return Horizon(time, site, ra, dec);
  }
  const moon = horizon(Body.Moon);
  // Both lunar vectors use EQJ coordinates in AU. Use the observer, not Earth's
  // centre, for the angle at the Moon. The two reversed rays give the same angle.
  const {gc, hc} = Illumination(Body.Moon, time);
  const earth = ObserverVector(time, site, false);
  const lunarRay = {x: gc.x - earth.x, y: gc.y - earth.y, z: gc.z - earth.z};
  const angle = AngleBetween(hc, lunarRay) * Math.PI / 180;
  return {
    alt: moon.altitude, bearing: moon.azimuth, sun: horizon(Body.Sun).altitude,
    light: (1 + Math.cos(angle)) / 2
  };
}
export function phase(stamp) {
  return MoonPhase(new Date(stamp));
}
export function compass(bearing) {
  return ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(bearing / 22.5) % 16];
}

// Approximate city centres, east-positive longitude. No GPS, IP geocoding or names.
export const cities = Object.freeze(Object.fromEntries([
  ['seoul', 'Seoul', 37.5665, 126.978, 'Asia/Seoul'],
  ['tokyo', 'Tokyo', 35.6762, 139.6503, 'Asia/Tokyo'],
  ['taipei', 'Taipei', 25.033, 121.5654, 'Asia/Taipei'],
  ['manila', 'Manila', 14.5995, 120.9842, 'Asia/Manila'],
  ['singapore', 'Singapore', 1.3521, 103.8198, 'Asia/Singapore'],
  ['bangkok', 'Bangkok', 13.7563, 100.5018, 'Asia/Bangkok'],
  ['kathmandu', 'Kathmandu', 27.7172, 85.324, 'Asia/Kathmandu'],
  ['delhi', 'Delhi', 28.6139, 77.209, 'Asia/Kolkata'],
  ['dubai', 'Dubai', 25.2048, 55.2708, 'Asia/Dubai'],
  ['istanbul', 'Istanbul', 41.0082, 28.9784, 'Europe/Istanbul'],
  ['nairobi', 'Nairobi', -1.2921, 36.8219, 'Africa/Nairobi'],
  ['cairo', 'Cairo', 30.0444, 31.2357, 'Africa/Cairo'],
  ['cape-town', 'Cape Town', -33.9249, 18.4241, 'Africa/Johannesburg'],
  ['oslo', 'Oslo', 59.9139, 10.7522, 'Europe/Oslo'],
  ['rome', 'Rome', 41.9028, 12.4964, 'Europe/Rome'],
  ['paris', 'Paris', 48.8566, 2.3522, 'Europe/Paris'],
  ['london', 'London', 51.5074, -0.1278, 'Europe/London'],
  ['lisbon', 'Lisbon', 38.7223, -9.1393, 'Europe/Lisbon'],
  ['reykjavik', 'Reykjavík', 64.1466, -21.9426, 'Atlantic/Reykjavik'],
  ['recife', 'Recife', -8.0476, -34.877, 'America/Recife'],
  ['buenos-aires', 'Buenos Aires', -34.6037, -58.3816, 'America/Argentina/Buenos_Aires'],
  ['nyc', 'New York', 40.7128, -74.006, 'America/New_York'],
  ['chicago', 'Chicago', 41.8781, -87.6298, 'America/Chicago'],
  ['mexico', 'Mexico City', 19.4326, -99.1332, 'America/Mexico_City'],
  ['vancouver', 'Vancouver', 49.2827, -123.1207, 'America/Vancouver'],
  ['la', 'Los Angeles', 34.0522, -118.2437, 'America/Los_Angeles'],
  ['honolulu', 'Honolulu', 21.3099, -157.8581, 'Pacific/Honolulu'],
  ['auckland', 'Auckland', -36.8509, 174.7645, 'Pacific/Auckland'],
  ['sydney', 'Sydney', -33.8688, 151.2093, 'Australia/Sydney']
].map(([id, name, lat, lon, zone]) => [id, Object.freeze({id, name, lat, lon, zone})])));

const formats = new Map();
export function clock(city, stamp) {
  if (!formats.has(city)) {
    const zone = cities[city]?.zone;
    if (!zone) throw new RangeError('Unknown city');
    formats.set(city, new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit'
    }));
  }
  const p = Object.fromEntries(formats.get(city).formatToParts(stamp).map(x => [x.type, x.value]));
  const minute = Number(p.hour) * 60 + Number(p.minute);
  const date = p.year + '-' + p.month + '-' + p.day;
  const day = Date.parse(date + 'T00:00:00Z');
  const offset = (day + minute * 60000 - Math.floor(stamp / 60000) * 60000) / 60000;
  return {date, minute, time: p.hour + ':' + p.minute, offset};
}

export function utcOffset(offset) {
  const digits = n => String(n).padStart(2,'0');
  return 'UTC' + (offset < 0 ? '−' : '+') + digits(Math.floor(Math.abs(offset)/60)) + ':' + digits(Math.abs(offset)%60);
}

import {assess, makeCache, validateDay, windowStart, daysAhead} from './plan.mjs';

const cache = makeCache(10);
self.addEventListener('message', ({data}) => {
  const {id, input, options = {}, forward = false, requestedAt} = data;
  try {
    const base = validateDay(input.day);
    const last = forward ? daysAhead(input.day) : 0;
    for (let i = forward ? 1 : 0; i <= last; ++i) {
      const day = new Date(base + i * 86400000).toISOString().slice(0,10);
      if (forward) self.postMessage({id, search: {day,n:i,limit:last}});
      const after = Math.max(options.after ?? 0, windowStart(day,requestedAt));
      const result = assess({...input,day},{...options, after, cache});
      if (!forward || result.legs.length) {
        self.postMessage({id, result});
        return;
      }
    }
    self.postMessage({id, empty:last});
  } catch {
    self.postMessage({id, error:'Check the selected cities, hours and day.'});
  }
});

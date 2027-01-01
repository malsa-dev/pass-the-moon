# Pass the Moon

Two friends want to look at the Moon together for ten minutes. One is in Seoul. The other is in New York. The sky cooperates, but the New Yorker would have to get up at 4 a.m.

[Try the planner](https://malsa-dev.github.io/pass-the-moon/)  /  [Check the calculation](tools/evidence.md)

![The first call connects Seoul to London and the second connects London to New York. Both last ten minutes.](demo/relay.png)

## A one-minute experiment

1. Open the example for **20 January 2027 UTC**. Choose **Why these times?**. The common sky window runs from 04:11 to 04:24 in New York. The first permitted call there starts at 05:00. There are four ways to fit ten minutes into that window, and none fit both friends’ hours.
2. Pick **Watch the relay**. At 05:03 on Thursday in Seoul, call London, where it is still Wednesday evening. Tell your friend one thing you want them to pass along. At 23:00 in London they call New York, where it is 18:00 on Wednesday.
3. Pick **Block 20:09 in London**. That minute belongs to all ten possible first calls through London. You lose 210 pairs of calls. Lisbon can keep both appointments. Bring London back to undo the experiment.
4. Pick **Save times**. Choose Seoul to take home just the first call, or the relay friend for both. The file contains tentative events with UTC timestamps. It sends no invitations.

Try the following day for a direct call. Choose 6 January to see what happens when nobody can make the trip. Use **Choose cities** to plan your own night with up to three possible relay friends. For today in UTC, your personal search skips start times that have already passed. You can also explore a historical date. The worked examples always use the full day.

## How the agent works

The [planner](public/plan.mjs) searches for a direct conversation first, then every feasible pair of calls through one friend. [The agent](agent/agent.mjs) reads the example group's availability through a [Sprites connector](https://docs.fly.io/sprites/sprites-2/connectors), checks the sky and available forecasts, and reads the schedule again. If it changed, the agent discards the answer and plans again. A second change stops the search. All decisions use a deterministic scoring rule.

The calendar contains fictional hours and one optional conflict. The conflict is an experiment. It never edits the shared file. The [calendar adapter](agent/connector.mjs) asks the Sprite for the connector's gateway. Credentials stay with the gateway. The Sprite returns a minimal description of the problem, the public weather data it used and a compact description of its answer. The browser repeats the calculation in a worker. A mismatch in the route, start times, counts or cloud category prevents display of the new answer.

**Tomorrow’s forecast** checks Manila to Bangkok for the following UTC day. The agent waits up to 6.5 seconds for the group’s forecasts and treats missing readings as unknown. Late replies can help a future search. They never change a displayed plan. When the service is unavailable, your browser checks the same UTC date using just the sky and local hours. If nothing fits, the planner explains the obstacle and can search up to 30 more UTC days.

**Replay 2 Jan** runs entirely on this device. The saved 2 January 2027 example shows why lower cloud cover still deserves a warning. Singapore has a peak of 99.2% over the chosen calls. Switching to Taipei reduces the peak to 89.8%. Cloud fraction measures the part of the sky covered by clouds.

### Rules

- Test eleven whole-minute sky positions for a ten-minute call, including its end. Use an airless lunar altitude of at least 12°, a solar altitude of at most −6° and an illuminated fraction of at least 5%. Check the ten occupied minutes against local availability. Skip a call that crosses a clock-offset change.
- Leave at least ten minutes between calls. The two calls, including the gap, fit in twelve hours inside one UTC day. Display each person's own date.
- Prefer a fully covered forecast with no cloud reading above 70%. Next come unknown conditions without a known high reading, then routes with a warning. A missing hour makes the peak uncertain. A known reading over 70% still triggers a warning. Within each category, prefer a direct call. For low or high cloud categories minimise the highest known reading.
- Maximise the lowest lunar altitude rounded down to whole degrees. Break ties by elapsed time, number of starts off a ten-minute mark, first call time and friend order.
- Model the city centre. A building, mountain, eclipse or local weather can hide the Moon. The drawing shows the phase in a fixed orientation.

## Run it locally

Use Node.js 22 or later. All runtime dependencies are in the repository.

```sh
node --test --test-concurrency=1
node server.mjs
```

Open http://127.0.0.1:8080. Without a configured connector, the interactive example, forecast replay, city editor and calendar exports still work. The tests use no external services. The gateway tests use simulated responses. The [separate comparison](tools/evidence.md) explains how to audit the saved sky data against JPL.

## Run the connected example

The live demo runs on two Sprites during the trial. The first serves the [fictional group calendar](demo/circle.json). The second runs the agent. Only the Sprites gateway supplies the credential needed to read the calendar. Press **Refresh shared hours** in the planner to try the full round trip. A successful run shows the UTC check time and the first twelve digits of the file’s SHA-256 fingerprint. When the trial ends you can still work through the story and replay on your device.

- Start [the calendar service](demo/hours.mjs) with `node demo/hours.mjs`. Use a fresh random 32-byte value encoded as unpadded base64url for the connector’s bearer credential. Set `HOURS_SHA256` to the lowercase hex SHA-256 of that encoded string on the calendar service. Set `HOST=0.0.0.0` and `PORT=8080` behind an HTTPS endpoint. An unauthenticated `GET /circle` should return 401. This example must contain fictional hours only.
- Create a custom Sprites connector named `moon-hours` for this service. Choose the bearer header, allow just `/circle`, and limit access to your agent. We use the name prefix `pass-the-moon` and the label `moon-consumer`. Set `CIRCLE_PROVIDER=custom` on the agent. The [integration test](test/hours.test.mjs) demonstrates a mid-search calendar change, a second change and recovery using a simulated gateway.
- An optional Box adapter reads the same data from a test file with `BOX_CIRCLE_FILE` set to its numeric ID. Leave this unset for the custom connector.
- Set `MET_USER_AGENT` to an identifying product name with version and valid contact information as required by [MET Norway](https://api.met.no/doc/TermsOfService). If omitted, live forecast checks return unknown conditions. Requests are serialized and responses are cached until expiry with conditional refresh.
- In a Sprite with Node.js, serve `node server.mjs` with `HOST=0.0.0.0` and `PORT=8080`. Pair it with an HTTP service on port 8080. Check the sample privately before allowing public reads.
- To serve the page separately, set `API_ONLY=1` on the Sprite and `ALLOW_ORIGINS` to the exact HTTPS origin of your front end. Set both the public Sprite origin and expected front-end origin in [runtime.mjs](public/runtime.mjs) and regenerate the GitHub Pages entry point using `node tools/pages.mjs`. No credential belongs in either page.

The fixed read-only examples are `/api/plan/story`, `/api/plan/changed` and `/api/plan/clouds`. The service accepts no visitor-supplied location, file path or calendar. Changes made in the city editor stay in the browser. There is no GPS, personal calendar access or tracking script.

## Sources

[Data from MET Norway](https://api.met.no/weatherapi/locationforecast/2.0/documentation) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We kept hourly cloud fractions bracketing the demonstration day and compare the maximum over each call. The recorded forecast was retrieved on 1 January 2027 at 02:46 UTC.

[Astronomy Engine](https://github.com/cosinekitty/astronomy) 2.1.19 by Don Cross is bundled with its [MIT notice](public/vendor/astronomy.mjs). The hour labels use IANA time zones. The reference positions were computed by [NASA/JPL Horizons](https://ssd.jpl.nasa.gov/horizons/).

[Fraunces](public/vendor/fraunces-license.txt) and [Figtree](public/vendor/figtree-license.txt) are bundled under the SIL Open Font License. Malsa Studio made the illustrations for this project.

Pass the Moon was built for [Fly.io Hack-mas 2026](https://fly.io/hackmas/).

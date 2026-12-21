# Refract test harness

Node tools that check translated packets against each version's schema and drive bot clients
directly against a Calcite server running the packaged plugin. How to run each one, what it proves and what it can't:
[docs/dev/TESTING.md](../../docs/dev/TESTING.md).

```sh
npm ci
npm test
REF=/path/to/refract-ref npm run selftest
```

Run the [world gallery](../../docs/dev/TESTING.md#world-gallery) with
`node bin/gallery.js /path/to/refract.calcite /path/to/report 149` and
`REFRACT_CALCITE` set to the test server executable.

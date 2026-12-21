# Release news

Text and picture for announcing a version. Replace everything in `<angle brackets>`, and take each
claim from the release notes or [COMPATIBILITY.md](../COMPATIBILITY.md).

## Picture

```sh
cd tools/brand && npm ci && node build.js --release <version>
```

This writes `assets/brand/release.png`, 1280 × 640. The Calcite version on it comes from
`tools/brand/pictures.js`.

## GitHub release

```md
![Refract <version> for Calcite <Calcite version>](https://raw.githubusercontent.com/TrygveDev/refract/v<version>/assets/brand/release.png)

<One sentence: what a server owner gets from this version.>

### New

- <What changed for players or server owners, not how.>

### Fixed

- <Client version and what went wrong>: <what happens now>.

### Update

Stop Calcite, replace `refract.calcite` in `plugins/` and restart. <Anything that must change in the settings.>

### Known limits

<What still differs on older clients, with a link to the limits.>
```

## Discord

Attach `release.png`.

```md
**Refract <version>**
<One sentence: the most useful change.>

- <Change>
- <Change>

Works with Calcite <Calcite version>. Download: <release link>
Found a glitch? <issues link>
```

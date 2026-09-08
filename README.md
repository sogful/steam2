# steam2.browser

for [steam2.download](https://de.steam2.download/), with 10,876 archived depots (4,700 games).
it decodes blob/dat files directly in your browser, so it might be a bit slow..

some code and data ported from the [extractor](https://de.steam2.download/extractor/) and [steam2-winfsp](https://github.com/)

### data
see /assets/static!

- `depot-catalog.json` - every archived blob/dat
- `depot-keys.json` - depot aes keys (steam2-winfsp)
- `depot-dates.json` - rough publish dates (from steam2.download's blobs_dates.txt)
- `group-appids.json` - steam appids per game
- `steam-images.json` - which appids have art
- `depot-platforms.json` - platform per depot

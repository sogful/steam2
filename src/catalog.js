// loads and indexes the prebuilt depot catalog (data/depot-catalog.json) and
// the depot key table (data/depot-keys.json). both are static snapshots of
// https://de.steam2.download/blobs.sha256, dats.sha256 and the steam2-winfsp
// depot label/key tables, built once server side rather than crawled live.

let catalogpromise = null
let keyspromise = null
let groupappidspromise = null
let datespromise = null

export function loadcatalog() {
    if (!catalogpromise) catalogpromise = fetch("assets/static/depot-catalog.json").then(r => r.json())
    return catalogpromise
}

export function loadkeys() {
    if (!keyspromise) keyspromise = fetch("assets/static/depot-keys.json").then(r => r.json())
    return keyspromise
}

// depot id -> {version: "YYYY-MM-DD"} real steam2 publish dates (build/resolve-dates.mjs)
export function loaddates() {
    if (!datespromise) datespromise = fetch("assets/static/depot-dates.json").then(r => r.ok ? r.json() : {}).catch(() => ({}))
    return datespromise
}

// label -> real steam appid, for the ~1,500 label groups we could resolve
// confidently (see buildapps + build/resolve-appids.mjs)
export function loadgroupappids() {
    if (!groupappidspromise) groupappidspromise = fetch("assets/static/group-appids.json").then(r => r.ok ? r.json() : {}).catch(() => ({}))
    return groupappidspromise
}

// a depot's own manifest header reports its own id back as "the appid" -
// steam2 has no separate base-app identifier sitting in depot content
// itself (confirmed by actually reading it: 9313 of 9315 resolved manifests
// simply had appid === their own depot id). so depots are grouped on the
// label text pulled in from steam2-winfsp's depot table, which already knows
// which depots belong to which game - collapsing on an exact label match
// takes the list from 10,876 depots down to about 4,700 groups (e.g. all 216
// Train Simulator Classic dlc depots become one card with a picker).
//
// the real steam appid for a group (its base app, e.g. Chuzzle Deluxe = 3310
// for depots 3311-3317) is then recovered separately by matching the label
// name against steam's full app list, keyed here by label - used for capsule
// art and shown in the ui. groupappids maps label -> appid.
export function buildapps(catalog,groupappids) {
    const apps = {}
    for (const depotid of Object.keys(catalog)) {
        const label = catalog[depotid].label
        const key = label || `d:${depotid}`
        if (!apps[key]) apps[key] = {depots: [], label: label || null, appid: label ? (groupappids[label] ?? null) : null}
        apps[key].depots.push(depotid)
    }
    return apps
}

export function searchapps(apps,query) {
    const q = query.trim().toLowerCase()
    const results = []
    for (const key of Object.keys(apps)) {
        const app = apps[key]
        const label = app.label || ""
        if (!q || app.depots.includes(q) || label.toLowerCase().includes(q)) {
            results.push({key,...app})
        }
        if (results.length >= 500) break
    }
    return results
}

// returns the sorted list of version numbers for which both a blob and a
// dat file exist, so a naive (non reset) 0..v chain can be resolved
export function resolvablevisions(entry) {
    const blobversions = Object.keys(entry.blobs || {}).map(Number)
    const datversions = new Set(Object.keys(entry.dats || {}).map(Number))
    return blobversions.filter(v => datversions.has(v)).sort((a,b) => a-b)
}

// build the naive 0..version chain of {version,blob:[crc,hash],dat:[crc,hash]}
// picking the first candidate whenever a depot reset left more than one file
// for a given version (see readme: proper --blobcrc ancestry walking isn't
// implemented here)
export function resolvechain(entry,targetversion) {
    const chain = []
    for (let v=0; v<=targetversion; v++) {
        const blobs = entry.blobs[String(v)]
        const dats = entry.dats[String(v)]
        if (!blobs || !dats) throw new Error(`missing blob or dat for version ${v}`)
        chain.push({version: v, blob: blobs[0], dat: dats[0], ambiguous: blobs.length>1 || dats.length>1})
    }
    return chain
}

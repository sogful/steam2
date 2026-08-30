// loads and indexes the prebuilt depot catalog (data/depot-catalog.json) and
// the depot key table (data/depot-keys.json). both are static snapshots of
// https://de.steam2.download/blobs.sha256, dats.sha256 and the steam2-winfsp
// depot label/key tables, built once server side rather than crawled live.

let catalogpromise = null
let keyspromise = null

export function loadcatalog() {
    if (!catalogpromise) catalogpromise = fetch("assets/static/depot-catalog.json").then(r => r.json())
    return catalogpromise
}

export function loadkeys() {
    if (!keyspromise) keyspromise = fetch("assets/static/depot-keys.json").then(r => r.json())
    return keyspromise
}

export function searchdepots(catalog,query) {
    const q = query.trim().toLowerCase()
    const ids = Object.keys(catalog)
    const results = []
    for (const id of ids) {
        const entry = catalog[id]
        const label = entry.label || ""
        if (!q || id === q || label.toLowerCase().includes(q)) {
            results.push({id,label})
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

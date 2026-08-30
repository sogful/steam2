let catalogpromise = null
let keyspromise = null
let groupappidspromise = null
let datespromise = null
let platformspromise = null

/*//////////////////////////////////////////////////////////////////////*/

export function loadcatalog() {
    if (!catalogpromise) catalogpromise = fetch("assets/static/depot-catalog.json").then(r => r.json())
    return catalogpromise
}
export function loadkeys() {
    if (!keyspromise) keyspromise = fetch("assets/static/depot-keys.json").then(r => r.json())
    return keyspromise
}
export function loaddates() {
    if (!datespromise) datespromise = fetch("assets/static/depot-dates.json").then(r => r.ok ? r.json() : {}).catch(() => ({}))
    return datespromise
}
export function loadgroupappids() {
    if (!groupappidspromise) groupappidspromise = fetch("assets/static/group-appids.json").then(r => r.ok ? r.json() : {}).catch(() => ({}))
    return groupappidspromise
}
export function loadplatforms() {
    if (!platformspromise) platformspromise = fetch("assets/static/depot-platforms.json").then(r => r.ok ? r.json() : {}).catch(() => ({}))
    return platformspromise
}

/*//////////////////////////////////////////////////////////////////////*/

const platorder = ["W","M","L"]
export function buildapps(catalog,groupappids,platforms) {
    const apps = {}
    for (const depotid of Object.keys(catalog)) {
        const label = catalog[depotid].label
        const key = label || `d:${depotid}`
        if (!apps[key]) apps[key] = {depots: [], label: label || null, appid: label ? (groupappids[label] ?? null) : null, plats: new Set()}
        apps[key].depots.push(depotid)
        for (const ch of platforms[depotid] || "") apps[key].plats.add(ch)
    }
    for (const app of Object.values(apps)) app.platforms = platorder.filter(p => app.plats.has(p))
    return apps
}

export function searchapps(apps,query) {
    const q = query.trim().toLowerCase()
    const results = []
    for (const key of Object.keys(apps)) {
        const app = apps[key]
        const label = app.label || ""
        if (!q || app.depots.includes(q) || (app.appid != null && String(app.appid) === q) || label.toLowerCase().includes(q)) {
            results.push({key,...app})
        }
        if (results.length >= 500) break
    }
    return results
}

// a depot "reset" is when valve wiped and restarted it, leaving more than one
// blob/dat lineage sharing version numbers. detected by any version carrying
// more than one blob - those need the crc ancestry walk (resolvechainsmart),
// not the naive 0..v pick.
export function isreset(entry) {
    for (const v in (entry.blobs || {})) if (entry.blobs[v].length > 1) return true
    return false
}

// every individual blob revision (version + crc), for the version picker on a
// reset depot where a plain version number is ambiguous
export function blobrevisions(entry) {
    const revs = []
    for (const v of Object.keys(entry.blobs || {})) {
        if (!entry.dats?.[v]) continue
        for (const [crc,hash] of entry.blobs[v]) revs.push({version: Number(v),crc,hash})
    }
    revs.sort((a,b) => a.version-b.version || a.crc.localeCompare(b.crc))
    return revs
}

export function resolvablevisions(entry) {
    const blobversions = Object.keys(entry.blobs || {}).map(Number)
    const datversions = new Set(Object.keys(entry.dats || {}).map(Number))
    return blobversions.filter(v => datversions.has(v)).sort((a,b) => a-b)
}

export function resolvechain(entry,targetversion) {
    const chain = []
    for (let v=0; v<=targetversion; v++) {
        const blobs = entry.blobs[String(v)]
        const dats = entry.dats[String(v)]
        if (!blobs || !dats) throw new Error(`Missing blob/dat for version ${v}`)
        chain.push({version: v, blob: blobs[0], dat: dats[0], ambiguous: blobs.length>1 || dats.length>1})
    }
    return chain
}

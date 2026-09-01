let catalogpromise = null
let keyspromise = null
let groupappidspromise = null
let datespromise = null
let platformspromise = null
let communitypromise = null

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
export function loadcommunity() {
    if (!communitypromise) communitypromise = fetch("assets/static/depot-community.json").then(r => r.ok ? r.json() : {}).catch(() => ({}))
    return communitypromise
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
    for (const app of Object.values(apps)) {
        app.platforms = platorder.filter(p => app.plats.has(p))
        app.tag = classifyapp(app)
    }
    return apps
}

export function splitlabel(label) {
    if (!label) return {main: null,rest: []}
    const parts = label.split(" / ").map(s => s.trim()).filter(Boolean)
    return {main: parts[0] || label,rest: parts.slice(1)}
}

const betare = /\bbeta\b/i
const alphare = /\balpha\b/i
const trailerre = /trailer|teaser|gameplay movie|webisode|tv spot|commercial|screensaver|\btutorial\b|\btraining\b|soundtrack|art\s?book|\beguide\b|bonus content/i

export function classifyapp(app) {
    if (!app.label) return "other"
    const main = splitlabel(app.label).main
    if (betare.test(main)) return "beta"
    if (trailerre.test(main)) return "trailer"
    if (app.appid == null && alphare.test(main)) return "beta"
    if (app.appid == null) return "private"
    return null
}

export function searchapps(apps,query,tab) {
    const q = query.trim().toLowerCase()
    const results = []
    for (const key of Object.keys(apps)) {
        const app = apps[key]
        if (tab === "normal" ? app.tag : app.tag !== tab) continue
        const label = app.label || ""
        if (!q || app.depots.includes(q) || (app.appid != null && String(app.appid) === q) || label.toLowerCase().includes(q)) {
            results.push({key,...app})
        }
    }
    return results
}

export function isreset(entry) {
    for (const v in (entry.blobs || {})) if (entry.blobs[v].length > 1) return true
    return false
}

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
        if (!blobs || !dats) continue
        chain.push({version: v, blob: blobs[0], dat: dats[0], ambiguous: blobs.length>1 || dats.length>1})
    }
    if (!chain.length || chain[chain.length-1].version !== targetversion) {
        throw new Error(`Version ${targetversion} is missing from the archive...`)
    }
    return chain
}

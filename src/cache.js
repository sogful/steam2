const DBNAME = "steam2cache"
const STORE = "objects"
const BUDGET = 800 * 1024 * 1024   // ~800mb total
const MAXOBJECT = 320 * 1024 * 1024 // don't cache anything bigger than this

let dbpromise = null
function db() {
    if (!dbpromise) {
        if (typeof indexedDB === "undefined") { dbpromise = Promise.resolve(null); return dbpromise }
        dbpromise = new Promise((resolve,reject) => {
            const req = indexedDB.open(DBNAME,1)
            req.onupgradeneeded = () => {
                const store = req.result.createObjectStore(STORE,{keyPath: "url"})
                store.createIndex("ts","ts")
            }
            req.onsuccess = () => resolve(req.result)
            req.onerror = () => reject(req.error)
        }).catch(() => null)
    }
    return dbpromise
}

function tx(mode) {
    return db().then(d => d && d.transaction(STORE,mode).objectStore(STORE))
}
function wrap(req) {
    return new Promise((resolve,reject) => {req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error)})
}

export async function cacheget(url) {
    try {
        const store = await tx("readwrite")
        if (!store) return null
        const rec = await wrap(store.get(url))
        if (!rec) return null
        rec.ts = Date.now()
        store.put(rec)
        return new Uint8Array(rec.bytes)
    } catch { return null }
}

export async function cacheput(url,bytes) {
    try {
        if (bytes.length > MAXOBJECT) return
        const store = await tx("readwrite")
        if (!store) return
        store.put({url,bytes: bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),size: bytes.length,ts: Date.now()})
        await evict(store)
    } catch {}
}

async function evict(store) {
    try {
        let total = 0
        const rows = await wrap(store.getAll())
        for (const r of rows) total += r.size
        if (total <= BUDGET) return
        rows.sort((a,b) => a.ts-b.ts) // oldest first
        for (const r of rows) {
            if (total <= BUDGET) break
            store.delete(r.url)
            total -= r.size
        }
    } catch {}
}

export async function cacheclear() {
    try { const store = await tx("readwrite"); if (store) store.clear() } catch {}
}

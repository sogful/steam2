import {
    loadcatalog, loadkeys, loadgroupappids, 
    loaddates, buildapps, searchapps, 
    resolvablevisions, resolvechain} from "./src/catalog.js"
import {
    loadmanifest, loadfileids, 
    extractfile, extractall} from "./src/steam2/depot.js"
import {hexkeytoroundkeys} from "./src/steam2/decode.js"
import {createzip} from "./src/zip.js"

const proxybaseurl = "https://steam2cors.coolsite.cv"
function proxybase() { return proxybaseurl }

const els = {
    search: document.querySelector(".search-input"),
    list: document.querySelector(".depotlist"),
    empty: document.querySelector(".sidebarempty"),
    content: document.querySelector(".sidebarcontent"),
    progress: document.querySelector(".progress"),
    progressLabel: document.querySelector(".progresslabel"),
    progressFill: document.querySelector(".progressfill"),
    progressSub: document.querySelector(".progresssub"),
    progressCancel: document.querySelector(".progresscancel"),
}

let catalog = null, keys = null, 
    images = null, apps = null, dates = null
let activecard = null

/*//////////////////////////////////////////////////////////////////////*/

const fileidcache = new Map()
function getfileids(depot,chain,signal) {
    const key = `${depot}:${chain[chain.length-1].version}`
    if (!fileidcache.has(key)) {
        const p = loadfileids(proxybase(),depot,chain,(done,total) => {
            if (total > 1) updateprogress(done/total,`Reading version chain ${done}/${total}`)
        },signal)
        p.catch(() => fileidcache.delete(key))
        fileidcache.set(key,p)
    }
    return fileidcache.get(key)
}

async function boot() {
    const [c,k,g,d,i] = await Promise.all([loadcatalog(),loadkeys(),loadgroupappids(),loaddates(),loadimages()])
    catalog = c; keys = k; dates = d; images = i
    apps = buildapps(catalog,g)
    els.search.disabled = false
    renderlist("")
}

function loadimages() {
    return fetch("assets/static/steam-images.json").then(r => r.ok ? r.json() : {}).catch(() => ({}))
}

/*//////////////////////////////////////////////////////////////////////*/

function capsuleurl(appid) {
    const e = appid != null ? images[appid] : null
    return e && e[0] ? `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/library_600x900.jpg` : null
}
function herourl(appid) {
    const e = appid != null ? images[appid] : null
    return e && e[1] ? `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/${e[1]}` : null
}

function latestdate(depots) {
    let best = null
    for (const id of depots) {
        const vers = dates[id]
        if (!vers) continue
        for (const v in vers) if (!best || vers[v] > best) best = vers[v]
    }
    return best
}

function splitlabel(label) {
    if (!label) return {main: null,rest: []}
    const parts = label.split(" / ").map(s => s.trim()).filter(Boolean)
    return {main: parts[0] || label,rest: parts.slice(1)}
}

// platform from an explicit label marker like "(Mac)" - cheap, works without
// loading anything, but only a handful of labels carry one
function platformfromlabel(label) {
    if (!label) return null
    if (/\(mac\)/i.test(label)) return "Mac"
    if (/\(linux\)/i.test(label)) return "Linux"
    if (/\(windows\)/i.test(label)) return "Windows"
    return null
}

// platform(s) inferred from the actual files in a loaded manifest - accurate,
// and free once the file list is in hand
function platformfromfiles(files) {
    const set = new Set()
    for (const f of files) {
        const p = f.path.toLowerCase()
        if (/\.(exe|dll|ocx)$/.test(p)) set.add("Windows")
        else if (/\.dylib$/.test(p) || /\.app\//.test(p) || /contents\/macos\//.test(p)) set.add("Mac")
        else if (/\.so($|\.)/.test(p)) set.add("Linux")
    }
    return [...set]
}

/*//////////////////////////////////////////////////////////////////////*/

function renderlist(query) {
    const results = searchapps(apps,query)
    els.list.innerHTML = ""
    const frag = document.createDocumentFragment()
    for (const app of results) frag.appendChild(makecard(app))
    els.list.appendChild(frag)
}

function makecard(app) {
    const card = document.createElement("div")
    card.className = "card"
    const {main,rest} = splitlabel(app.label)
    const title = main || `depot ${app.depots[0]}`

    const herosrc = herourl(app.appid)
    if (herosrc) {
        const hero = document.createElement("img")
        hero.className = "cardhero"
        hero.loading = "lazy"
        hero.src = herosrc
        card.appendChild(hero)
    }

    const capsrc = capsuleurl(app.appid)
    if (capsrc) {
        const cap = document.createElement("img")
        cap.className = "cardcap"
        cap.loading = "lazy"
        cap.src = capsrc
        card.appendChild(cap)
    } else {
        const fb = document.createElement("div")
        fb.className = "cardcap-fallback"
        card.appendChild(fb)
    }

    const body = document.createElement("div")
    body.className = "cardbody"
    const t = document.createElement("div")
    t.className = "cardtitle"
    t.textContent = title
    const meta = document.createElement("div")
    meta.className = "cardmeta"
    const date = latestdate(app.depots)
    const plat = platformfromlabel(app.label)
    meta.innerHTML =
        (app.appid != null ? `<span><b>App</b> ${app.appid}</span>` : "") +
        `<span>${app.depots.length === 1 ? "1 depot" : app.depots.length+" depots"}</span>` +
        (rest.length ? `<span>+${rest.length} title${rest.length > 1 ? "s" : ""}</span>` : "") +
        (plat ? `<span class="platform">${plat}</span>` : "") +
        (date ? `<span>${date}</span>` : "")
    body.append(t,meta)
    card.appendChild(body)

    card.addEventListener("click",() => {
        if (activecard) activecard.classList.remove("active")
        card.classList.add("active")
        activecard = card
        openapp(app)
    })
    return card
}

els.search.addEventListener("input",() => renderlist(els.search.value))

/*//////////////////////////////////////////////////////////////////////*/

function openapp(app) {
    els.empty.hidden = true
    els.content.hidden = false
    els.content.innerHTML = ""
    const {main,rest} = splitlabel(app.label)
    const title = main || `depot ${app.depots[0]}`

    const hero = document.createElement("div")
    hero.className = "detailhero"
    const herosrc = herourl(app.appid)
    if (herosrc) {
        const img = document.createElement("img")
        img.src = herosrc
        hero.appendChild(img)
    }
    els.content.appendChild(hero)

    const head = document.createElement("div")
    head.className = "detailhead"
    const h = document.createElement("div")
    h.className = "detailtitle"
    h.textContent = title
    head.appendChild(h)

    if (rest.length) {
        const subs = document.createElement("div")
        subs.className = "detailsubtitles"
        for (const name of rest) {
            const s = document.createElement("span")
            s.textContent = name
            subs.appendChild(s)
        }
        head.appendChild(subs)
    }

    const links = document.createElement("div")
    links.className = "detaillinks"
    if (app.appid != null) {
        links.innerHTML =
            `<a class="detaillink" href="https://store.steampowered.com/app/${app.appid}" target="_blank" rel="noopener">Open on web</a>` +
            `<a class="detaillink" href="steam://store/${app.appid}">Open in client</a>`
    } else {
        links.innerHTML =
            `<span class="detaillink disabled">Open on web</span>` +
            `<span class="detaillink disabled">Open in client</span>`
    }
    head.appendChild(links)
    els.content.appendChild(head)

    const detail = document.createElement("div")
    detail.className = "depotdetail"
    els.content.appendChild(detail)

    const selectors = document.createElement("div")
    selectors.className = "selectors"
    const depotselect = document.createElement("select")
    for (const id of app.depots) {
        const opt = document.createElement("option")
        opt.value = id
        opt.textContent = `depot ${id}${keys[id] ? "" : " (no key)"}`
        depotselect.appendChild(opt)
    }
    depotselect.disabled = app.depots.length <= 1
    const versionselect = document.createElement("select")
    selectors.append(depotselect,versionselect)
    detail.appendChild(selectors)

    const body = document.createElement("div")
    body.className = "depotbody"
    detail.appendChild(body)

    function fillversions(depot) {
        const versions = resolvablevisions(catalog[depot])
        versionselect.innerHTML = ""
        for (const v of versions) {
            const opt = document.createElement("option")
            opt.value = v
            const d = dates[depot]?.[v]
            opt.textContent = `version ${v}${d ? " - "+d : ""}`
            versionselect.appendChild(opt)
        }
        versionselect.disabled = versions.length <= 1
        if (versions.length) versionselect.value = versions[versions.length-1]
        return versions
    }

    depotselect.addEventListener("change",() => {
        const versions = fillversions(depotselect.value)
        if (versions.length) loadversion(depotselect.value,Number(versionselect.value),body)
        else shownoversions(body)
    })
    versionselect.addEventListener("change",() => loadversion(depotselect.value,Number(versionselect.value),body))

    const versions = fillversions(app.depots[0])
    if (versions.length) loadversion(app.depots[0],versions[versions.length-1],body)
    else shownoversions(body)
}

function shownoversions(body) {
    body.innerHTML = ""
    const warn = document.createElement("p")
    warn.className = "depotsummary"
    warn.textContent = "No complete version chain for this depot (it likely had a valve reset, which needs --blobcrc handling the browser doesn't do)"
    body.appendChild(warn)
}

/*//////////////////////////////////////////////////////////////////////*/

async function loadversion(depot,version,body) {
    body.innerHTML = `<p class="depotsummary">loading files...</p>`
    try {
        const chain = resolvechain(catalog[depot],version)
        startprogress(`loading depot ${depot} v${version}`,true)
        const manifest = await loadmanifest(proxybase(),depot,chain)
        endprogress()

        const roundkeys = keys[depot] ? hexkeytoroundkeys(keys[depot]) : null
        const totalsize = manifest.files.reduce((a,f) => a+f.size,0)
        const d = dates[depot]?.[version]
        const plats = platformfromfiles(manifest.files)

        body.innerHTML = ""
        const row = document.createElement("div")
        row.className = "depotsummary-row"
        const summary = document.createElement("div")
        summary.className = "depotsummary"
        summary.innerHTML = `<b>${manifest.files.length}</b> files &middot; <b>${formatbytes(totalsize)}</b>${d ? " &middot; "+d : ""}` +
            (plats.length ? ` &middot; ${plats.map(p => `<span class="platform">${p}</span>`).join(" ")}` : "")
        const dlall = document.createElement("button")
        dlall.className = "btn"
        dlall.textContent = "Download .zip"
        dlall.addEventListener("click",() => downloadall(depot,chain,manifest,roundkeys,dlall))
        row.append(summary,dlall)
        body.appendChild(row)

        const tree = buildtree(manifest.files)
        body.appendChild(rendertree(tree,depot,chain,roundkeys,0))
    } catch (err) {
        endprogress()
        body.innerHTML = `<p class="depotsummary" style="color:#ff6b6b">Error?! ${escapehtml(err.message)}</p>`
    }
}

function buildtree(files) {
    const root = {folders: new Map(), files: [], size: 0, count: 0}
    for (const f of files) {
        const parts = f.path.split("/")
        const name = parts.pop()
        let node = root
        root.size += f.size; root.count++
        for (const p of parts) {
            if (!node.folders.has(p)) node.folders.set(p,{folders: new Map(), files: [], size: 0, count: 0})
            node = node.folders.get(p)
            node.size += f.size; node.count++
        }
        node.files.push({name,file: f})
    }
    return root
}

const dlicon = `<svg viewBox="0 0 24 24"><path d="M12 16l-6-6h4V3h4v7h4l-6 6zm-8 3h16v2H4v-2z"/></svg>`

function rendertree(node,depot,chain,roundkeys,depth) {
    const container = document.createElement("div")
    container.className = depth === 0 ? "tree" : "treechildren"

    for (const fname of [...node.folders.keys()].sort((a,b) => a.localeCompare(b))) {
        const child = node.folders.get(fname)
        const details = document.createElement("details")
        details.className = "treefolder"
        const summary = document.createElement("summary")
        // left (caret + name) grows; size + count sit in the same two trailing
        // slots as a file row's size + download button, so the size column
        // lines up between files and folders
        summary.innerHTML =
            `<span class="treeleft"><span class="treecaret">&#9654;</span>` +
            `<span class="treefoldername">${escapehtml(fname)}</span></span>` +
            `<span class="treefilesize">${formatbytes(child.size)}</span>` +
            `<span class="treefoldercount">${child.count}</span>`
        details.appendChild(summary)
        let rendered = false
        const render = () => {
            if (!rendered) { rendered = true; details.appendChild(rendertree(child,depot,chain,roundkeys,depth+1)) }
        }
        details.addEventListener("toggle",() => { if (details.open) render() })
        if (details.open) render()
        container.appendChild(details)
    }

    for (const {name,file} of node.files.sort((a,b) => a.name.localeCompare(b.name))) {
        const row = document.createElement("div")
        row.className = "treefile"
        const n = document.createElement("span")
        n.className = "treefilename"
        n.textContent = name
        const sz = document.createElement("span")
        sz.className = "treefilesize"
        sz.textContent = formatbytes(file.size)
        const btn = document.createElement("button")
        btn.className = "treefiledl"
        btn.title = "Download"
        btn.innerHTML = dlicon
        btn.addEventListener("click",() => downloadfile(depot,chain,file,roundkeys,btn))
        row.append(n,sz,btn)
        container.appendChild(row)
    }
    return container
}

/*//////////////////////////////////////////////////////////////////////*/

let activeabort = null
let cancelflag = false

function iscancel(err) {
    return err instanceof CancelError || err?.name === "AbortError"
}

async function downloadfile(depot,chain,f,roundkeys,btn) {
    btn.disabled = true
    cancelflag = false
    activeabort = new AbortController()
    const name = f.path.split("/").pop()
    try {
        startprogress(`Extracting ${name}`,true)
        const fileids = await getfileids(depot,chain,activeabort.signal)
        const info = fileids.get(f.fileid)
        if (!info) throw new Error("File ID not in checksum table")
        const bytes = await extractfile(proxybase(),depot,chain,info,roundkeys,{
            signal: activeabort.signal,
            onbytes: (rec,total) => total && setprogress(rec/total,`Downloading ${name}`,`${formatbytes(rec)} / ${formatbytes(total)}`),
        })
        endprogress()
        savefile(new Blob([bytes]),name)
    } catch (err) {
        if (iscancel(err)) endprogress()
        else showprogresserror(err.message)
    } finally {
        activeabort = null
        btn.disabled = false
    }
}

async function downloadall(depot,chain,manifest,roundkeys,btn) {
    btn.disabled = true
    cancelflag = false
    activeabort = new AbortController()
    try {
        startprogress(`Preparing depot ${depot}`,true)
        const fileids = await getfileids(depot,chain,activeabort.signal)

        const zip = createzip()
        const versiondate = dates[depot]?.[chain[chain.length-1].version]
        const zipdate = versiondate ? new Date(versiondate+"T00:00:00Z") : new Date()

        await extractall(proxybase(),depot,chain,fileids,manifest,roundkeys,
            async (i,n,path,bytes) => {
                if (cancelflag) throw new CancelError()
                await zip.add(path,bytes,zipdate)
                setprogress(i/n,`Zipping ${i}/${n}`,path)
            },
            {
                signal: activeabort.signal,
                ondownload: (rec,total) => total && setprogress(rec/total,"Downloading data",`${formatbytes(rec)} / ${formatbytes(total)}`),
            })

        setprogress(1,"Finalizing zip...","")
        savefile(zip.finish(),`depot_${depot}_v${chain[chain.length-1].version}.zip`)
        endprogress()
    } catch (err) {
        if (iscancel(err)) endprogress()
        else showprogresserror(err.message)
    } finally {
        activeabort = null
        btn.disabled = false
    }
}

class CancelError extends Error {}

/*//////////////////////////////////////////////////////////////////////*/

function startprogress(label,indeterminate) {
    els.progress.hidden = false
    els.progressLabel.textContent = label
    els.progressLabel.style.color = ""
    els.progressSub.textContent = ""
    els.progressFill.classList.toggle("indeterminate",!!indeterminate)
    if (!indeterminate) els.progressFill.style.width = "0%"
}
function updateprogress(frac,label) {
    els.progressFill.classList.remove("indeterminate")
    els.progressFill.style.width = `${Math.round(frac*100)}%`
    if (label) els.progressLabel.textContent = label
}
function updateprogresslabel(text) { els.progressLabel.textContent = text }
function setprogress(frac,label,sub) {
    els.progressFill.classList.remove("indeterminate")
    els.progressFill.style.width = `${Math.round(frac*100)}%`
    if (label) els.progressLabel.textContent = label
    els.progressSub.textContent = sub || ""
}
function endprogress() { els.progress.hidden = true }
function showprogresserror(msg) {
    els.progress.hidden = false
    els.progressFill.classList.remove("indeterminate")
    els.progressLabel.style.color = "#ff6b6b"
    els.progressLabel.textContent = `error: ${msg}`
    els.progressSub.textContent = ""
    setTimeout(() => endprogress(),4000)
}
els.progressCancel.addEventListener("click",() => {
    cancelflag = true
    if (activeabort) activeabort.abort()
    updateprogresslabel("Cancelling...")
})

/*//////////////////////////////////////////////////////////////////////*/

function savefile(blob,name) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url),4000)
}

function formatbytes(n) {
    if (n < 1024) return `${n} B`
    if (n < 1024*1024) return `${(n/1024).toFixed(1)} KB`
    if (n < 1024*1024*1024) return `${(n/1024/1024).toFixed(1)} MB`
    return `${(n/1024/1024/1024).toFixed(2)} GB`
}

function escapehtml(s) {
    return s.replace(/[&<>"]/g,c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]))
}

boot()
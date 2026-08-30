import { loadcatalog, loadkeys, loadgroupappids, loaddates, buildapps, searchapps, resolvablevisions, resolvechain } from "./src/catalog.js"
import { loaddepot, extractfile, extractall } from "./src/steam2/depot.js"
import { hexkeytoroundkeys } from "./src/steam2/decode.js"
import { createzip } from "./src/zip.js"

const proxybaseurl = "https://steam2cors.coolsite.cv"
function proxybase() { return proxybaseurl }

const els = {
    search: document.querySelector(".search-input"),
    list: document.querySelector(".depot-list"),
    empty: document.querySelector(".sidebar-empty"),
    content: document.querySelector(".sidebar-content"),
    status: document.querySelector(".status-line"),
    progress: document.querySelector(".progress"),
    progressLabel: document.querySelector(".progress-label"),
    progressFill: document.querySelector(".progress-fill"),
    progressSub: document.querySelector(".progress-sub"),
    progressCancel: document.querySelector(".progress-cancel"),
}

function setstatus(text,iserror) {
    els.status.textContent = text
    els.status.classList.toggle("status-error",!!iserror)
}

let catalog = null, keys = null, images = null, apps = null, dates = null
let activecard = null

async function boot() {
    setstatus("loading catalog...")
    const [c,k,g,d,i] = await Promise.all([loadcatalog(),loadkeys(),loadgroupappids(),loaddates(),loadimages()])
    catalog = c; keys = k; dates = d; images = i
    apps = buildapps(catalog,g)
    setstatus(`${Object.keys(catalog).length} depots across ${Object.keys(apps).length} games`)
    renderlist("")
}

function loadimages() {
    return fetch("assets/static/steam-images.json").then(r => r.ok ? r.json() : {}).catch(() => ({}))
}

/*//////////////////////////////////////////////////////////////////////*/
// steam cdn art (keyed by resolved base appid; only present ids were verified
// to have art at build time, so we never fire a request that 404s)

function capsuleurl(appid) {
    const e = appid != null ? images[appid] : null
    return e && e[0] ? `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/library_600x900.jpg` : null
}
function herourl(appid) {
    const e = appid != null ? images[appid] : null
    return e && e[1] ? `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/${e[1]}` : null
}

// newest publish date across a group's depots (from depot-dates.json)
function latestdate(depots) {
    let best = null
    for (const id of depots) {
        const vers = dates[id]
        if (!vers) continue
        for (const v in vers) if (!best || vers[v] > best) best = vers[v]
    }
    return best
}

/*//////////////////////////////////////////////////////////////////////*/
// game list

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
    const title = app.label || `depot ${app.depots[0]}`

    const herosrc = herourl(app.appid)
    if (herosrc) {
        const hero = document.createElement("img")
        hero.className = "card-hero"
        hero.loading = "lazy"
        hero.src = herosrc
        card.appendChild(hero)
    }

    const capsrc = capsuleurl(app.appid)
    if (capsrc) {
        const cap = document.createElement("img")
        cap.className = "card-cap"
        cap.loading = "lazy"
        cap.src = capsrc
        card.appendChild(cap)
    } else {
        const fb = document.createElement("div")
        fb.className = "card-cap-fallback"
        fb.textContent = title.replace(/[^a-z0-9]/i,"").charAt(0).toUpperCase() || "?"
        card.appendChild(fb)
    }

    const body = document.createElement("div")
    body.className = "card-body"
    const t = document.createElement("div")
    t.className = "card-title"
    t.textContent = title
    const meta = document.createElement("div")
    meta.className = "card-meta"
    const date = latestdate(app.depots)
    meta.innerHTML =
        (app.appid != null ? `<span><b>app</b> ${app.appid}</span>` : "") +
        `<span>${app.depots.length === 1 ? "1 depot" : app.depots.length+" depots"}</span>` +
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
// sidebar - game detail

function openapp(app) {
    els.empty.hidden = true
    els.content.hidden = false
    els.content.innerHTML = ""
    const title = app.label || `depot ${app.depots[0]}`

    const herosrc = herourl(app.appid)
    if (herosrc) {
        const hero = document.createElement("div")
        hero.className = "detail-hero"
        const img = document.createElement("img")
        img.src = herosrc
        hero.appendChild(img)
        els.content.appendChild(hero)
    }

    const head = document.createElement("div")
    head.className = "detail-head" + (herosrc ? " with-hero" : "")
    const h = document.createElement("div")
    h.className = "detail-title"
    h.textContent = title
    head.appendChild(h)
    if (app.appid != null) {
        const sub = document.createElement("div")
        sub.className = "detail-appid"
        sub.innerHTML = `<a href="https://store.steampowered.com/app/${app.appid}" target="_blank" rel="noopener">steam app ${app.appid} &#8599;</a>`
        head.appendChild(sub)
    }
    els.content.appendChild(head)

    const picklabel = document.createElement("div")
    picklabel.className = "section-label"
    picklabel.textContent = app.depots.length === 1 ? "depot" : "depots"
    els.content.appendChild(picklabel)

    const picker = document.createElement("div")
    picker.className = "depot-picker"
    for (const depotid of app.depots) {
        const row = document.createElement("button")
        row.className = "depot-picker-row"
        const date = latestdate([depotid])
        row.innerHTML = `<span>depot ${depotid}</span><span class="muted">${keys[depotid] ? (date || "") : "no key"}</span>`
        row.addEventListener("click",() => {
            picker.querySelectorAll(".depot-picker-row").forEach(el => el.classList.remove("active"))
            row.classList.add("active")
            opendepot(depotid)
        })
        picker.appendChild(row)
    }
    els.content.appendChild(picker)

    const detail = document.createElement("div")
    detail.className = "depot-detail"
    els.content.appendChild(detail)

    if (app.depots.length === 1) {
        picker.querySelector(".depot-picker-row").classList.add("active")
        opendepot(app.depots[0])
    }
}

function opendepot(id) {
    const entry = catalog[id]
    const versions = resolvablevisions(entry)
    const panel = els.content.querySelector(".depot-detail")
    panel.innerHTML = ""

    if (versions.length === 0) {
        const warn = document.createElement("p")
        warn.className = "depot-summary"
        warn.textContent = "no naive 0..v chain available (this depot likely had a valve reset, which needs --blobcrc handling the browser doesn't do)"
        panel.appendChild(warn)
        return
    }

    const controls = document.createElement("div")
    controls.className = "controls"
    const versionselect = document.createElement("select")
    versionselect.className = "version-select"
    for (const v of versions) {
        const opt = document.createElement("option")
        opt.value = v
        const d = dates[id]?.[v]
        opt.textContent = `version ${v}${d ? " - "+d : ""}`
        versionselect.appendChild(opt)
    }
    versionselect.value = versions[versions.length-1]
    const loadbtn = document.createElement("button")
    loadbtn.className = "btn btn-blue"
    loadbtn.textContent = "load files"
    loadbtn.addEventListener("click",() => loadversion(id,Number(versionselect.value)))
    controls.append(versionselect,loadbtn)
    panel.appendChild(controls)

    const body = document.createElement("div")
    body.className = "depot-body"
    panel.appendChild(body)

    // auto-load the newest version
    loadversion(id,versions[versions.length-1])
}

/*//////////////////////////////////////////////////////////////////////*/
// load + render a depot version's file tree

async function loadversion(depot,version) {
    const body = els.content.querySelector(".depot-body")
    if (!body) return
    body.innerHTML = ""
    const loading = document.createElement("p")
    loading.className = "depot-summary"
    loading.textContent = "loading manifest..."
    body.appendChild(loading)

    try {
        const chain = resolvechain(catalog[depot],version)
        startprogress(`loading depot ${depot} v${version}`,true)
        const {fileids,manifest} = await loaddepot(proxybase(),depot,chain,s => updateprogresslabel(s))
        endprogress()
        const roundkeys = keys[depot] ? hexkeytoroundkeys(keys[depot]) : null

        const totalsize = manifest.files.reduce((a,f) => a+f.size,0)
        const encrypted = !roundkeys && [...fileids.values()].some(i => i.filemode === 2 || i.filemode === 3)

        body.innerHTML = ""
        const summary = document.createElement("div")
        summary.className = "depot-summary"
        const d = dates[depot]?.[version]
        summary.innerHTML = `<b>${manifest.files.length}</b> files &middot; <b>${formatbytes(totalsize)}</b>` +
            (d ? ` &middot; ${d}` : "") +
            (encrypted ? ` &middot; <span style="color:#e0a94e">encrypted, no key</span>` : "")
        body.appendChild(summary)

        const dlall = document.createElement("button")
        dlall.className = "btn"
        dlall.textContent = "download all as zip"
        dlall.addEventListener("click",() => downloadall(depot,chain,fileids,manifest,roundkeys,dlall))
        body.appendChild(dlall)

        const tree = buildtree(manifest.files)
        body.appendChild(rendertree(tree,depot,chain,fileids,roundkeys))
    } catch (err) {
        endprogress()
        body.innerHTML = ""
        const e = document.createElement("p")
        e.className = "depot-summary"
        e.style.color = "#ff6b6b"
        e.textContent = `error: ${err.message}`
        body.appendChild(e)
    }
}

// group flat file paths into a nested {folders,files} tree
function buildtree(files) {
    const root = {folders: new Map(), files: [], size: 0, count: 0}
    for (const f of files) {
        const parts = f.path.split("/")
        const name = parts.pop()
        let node = root
        for (const p of parts) {
            if (!node.folders.has(p)) node.folders.set(p,{folders: new Map(), files: [], size: 0, count: 0})
            node = node.folders.get(p)
        }
        node.files.push({name,file: f})
        // roll size/count up the path
        let n = root
        n.size += f.size; n.count++
        node = root
        for (const p of parts) { node = node.folders.get(p); node.size += f.size; node.count++ }
    }
    return root
}

const dlicon = `<svg viewBox="0 0 24 24"><path d="M12 16l-6-6h4V3h4v7h4l-6 6zm-8 3h16v2H4v-2z"/></svg>`

function rendertree(node,depot,chain,fileids,roundkeys,depth = 0) {
    const container = document.createElement(depth === 0 ? "div" : "div")
    container.className = depth === 0 ? "tree" : "tree-children"

    const foldernames = [...node.folders.keys()].sort((a,b) => a.localeCompare(b))
    for (const fname of foldernames) {
        const child = node.folders.get(fname)
        const details = document.createElement("details")
        details.className = "tree-folder"
        if (depth === 0 && foldernames.length <= 3) details.open = true
        const summary = document.createElement("summary")
        summary.innerHTML =
            `<span class="tree-caret">&#9654;</span>` +
            `<span class="tree-folder-name">${escapehtml(fname)}</span>` +
            `<span class="tree-folder-meta">${child.count} &middot; ${formatbytes(child.size)}</span>`
        details.appendChild(summary)
        // lazily render children the first time the folder opens
        let rendered = false
        details.addEventListener("toggle",() => {
            if (details.open && !rendered) {
                rendered = true
                details.appendChild(rendertree(child,depot,chain,fileids,roundkeys,depth+1))
            }
        })
        if (details.open) {
            rendered = true
            details.appendChild(rendertree(child,depot,chain,fileids,roundkeys,depth+1))
        }
        container.appendChild(details)
    }

    const files = node.files.slice().sort((a,b) => a.name.localeCompare(b.name))
    for (const {name,file} of files) {
        const row = document.createElement("div")
        row.className = "tree-file"
        const n = document.createElement("span")
        n.className = "tree-file-name"
        n.textContent = name
        const sz = document.createElement("span")
        sz.className = "tree-file-size"
        sz.textContent = formatbytes(file.size)
        const btn = document.createElement("button")
        btn.className = "tree-file-dl"
        btn.title = "download"
        btn.innerHTML = dlicon
        btn.addEventListener("click",() => downloadfile(depot,chain,fileids,file,roundkeys,btn))
        row.append(n,sz,btn)
        container.appendChild(row)
    }
    return container
}

/*//////////////////////////////////////////////////////////////////////*/
// single file download

async function downloadfile(depot,chain,fileids,f,roundkeys,btn) {
    btn.disabled = true
    try {
        const info = fileids.get(f.fileid)
        if (!info) throw new Error("file id not in checksum table")
        startprogress(`extracting ${f.path.split("/").pop()}`,true)
        const bytes = await extractfile(proxybase(),depot,chain,info,roundkeys)
        endprogress()
        savefile(new Blob([bytes]),f.path.split("/").pop())
    } catch (err) {
        endprogress()
        setstatus(`error: ${err.message}`,true)
    } finally {
        btn.disabled = false
    }
}

/*//////////////////////////////////////////////////////////////////////*/
// whole-depot zip download

let cancelflag = false

async function downloadall(depot,chain,fileids,manifest,roundkeys,btn) {
    btn.disabled = true
    cancelflag = false
    const zip = createzip()
    const total = manifest.files.length
    const versiondate = dates[depot]?.[chain[chain.length-1].version]
    const zipdate = versiondate ? new Date(versiondate+"T00:00:00Z") : new Date()

    startprogress(`preparing depot ${depot}`,false)
    try {
        await extractall(proxybase(),depot,chain,fileids,manifest,roundkeys,
            async (i,n,path,bytes) => {
                if (cancelflag) throw new CancelError()
                await zip.add(path,bytes,zipdate)
                setprogress(i/n,`zipping ${i}/${n}`,path)
            },
            s => updateprogresslabel(s))
        setprogress(1,"finalizing zip...","")
        const blob = zip.finish()
        savefile(blob,`depot_${depot}_v${chain[chain.length-1].version}.zip`)
        endprogress()
    } catch (err) {
        endprogress()
        if (!(err instanceof CancelError)) setstatus(`download failed: ${err.message}`,true)
    } finally {
        btn.disabled = false
    }
}

class CancelError extends Error {}

/*//////////////////////////////////////////////////////////////////////*/
// progress bar

function startprogress(label,indeterminate) {
    els.progress.hidden = false
    els.progressLabel.textContent = label
    els.progressSub.textContent = ""
    els.progressFill.classList.toggle("indeterminate",!!indeterminate)
    if (!indeterminate) els.progressFill.style.width = "0%"
}
function updateprogresslabel(text) { els.progressLabel.textContent = text }
function setprogress(frac,label,sub) {
    els.progressFill.classList.remove("indeterminate")
    els.progressFill.style.width = `${Math.round(frac*100)}%`
    if (label) els.progressLabel.textContent = label
    els.progressSub.textContent = sub || ""
}
function endprogress() { els.progress.hidden = true }
els.progressCancel.addEventListener("click",() => { cancelflag = true; updateprogresslabel("cancelling...") })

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

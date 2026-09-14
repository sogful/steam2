import {
    loadcatalog, loadkeys, loadgroupappids,
    loaddates, loadplatforms, loadcommunity, buildapps, searchapps, splitlabel,
    resolvablevisions, resolvechain, isreset, blobrevisions} from "./src/catalog.js"
import {
    loadmanifest, loadfileids, resolvechainsmart,
    extractfile, extractfiles} from "./src/steam2/depot.js"
import {hexkeytoroundkeys} from "./src/steam2/decode.js"
import {createzip} from "./src/zip.js"

const proxybaseurl = "https://steam2cors.coolsite.cv"
function proxybase() { return proxybaseurl }

const els = {
    hiatusnotice: document.querySelector(".itsover"),
    hiatusdismiss: document.querySelector(".itsover-dismiss"),
    search: document.querySelector(".search-input"),
    list: document.querySelector(".depotlist"),
    empty: document.querySelector(".sidebarempty"),
    content: document.querySelector(".sidebarcontent"),
    progress: document.querySelector(".progress"),
    progressLabel: document.querySelector(".progresslabel"),
    progressFill: document.querySelector(".progressfill"),
    progressSub: document.querySelector(".progresssub"),
    progressCancel: document.querySelector(".progresscancel"),
    artcheck: document.querySelector(".arttoggle-check"),
    back: document.querySelector(".sidebarback"),
    filtertabs: document.querySelectorAll(".filtertab"),
}

let catalog = null, keys = null,
    images = null, apps = null, dates = null, community = null
let activecard = null
let showart = localStorage.getItem("showart") === "1"
let activetab = localStorage.getItem("filtertab") || "normal"

function dismisshiatusnotice() {
    els.hiatusnotice.hidden = true
}

els.hiatusdismiss.addEventListener("click",dismisshiatusnotice)
els.hiatusdismiss.focus()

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
    const [c,k,g,d,pl,cm,i] = await Promise.all([loadcatalog(),loadkeys(),loadgroupappids(),loaddates(),loadplatforms(),loadcommunity(),loadimages()])
    catalog = c; keys = k; dates = d; images = i; community = cm
    apps = buildapps(catalog,g,pl)
    els.search.disabled = false
    renderlist("")
    const init = parsehash()
    if (init) {
        const app = appfordepot(init.depot)
        if (app) openapp(app,init)
    }
}

function sethash(depot,rev) {
    history.replaceState(null,"",`#d=${depot}&r=${encodeURIComponent(rev)}`)
}
function parsehash() {
    const h = location.hash.replace(/^#/,"")
    if (!h) return null
    const params = new URLSearchParams(h)
    const d = params.get("d")
    return d ? {depot: d,rev: params.get("r") || null} : null
}
function appfordepot(depot) {
    for (const key of Object.keys(apps)) if (apps[key].depots.includes(depot)) return {key,...apps[key]}
    return null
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
function cardbgurl(appid) {
    const e = appid != null ? images[appid] : null
    return e && e[1] ? `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/header_292x136.jpg` : null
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

const platicon = {W: "windows",M: "mac",L: "linux"}
const platname = {W: "Windows",M: "Mac",L: "Linux"}
function platformicons(platforms) {
    if (!platforms || !platforms.length) return ""
    return `<span class="plats">` + platforms.map(p =>
        `<img class="platicon" src="assets/svgs/${platicon[p]}.svg" alt="${platname[p]}" title="${platname[p]}">`).join("") + `</span>`
}

/*//////////////////////////////////////////////////////////////////////*/

const BATCH = 120
let listresults = [], listshown = 0, listio = null

function renderlist(query) {
    listresults = searchapps(apps,query,activetab)
    listshown = 0
    els.list.innerHTML = ""
    if (listio) { listio.disconnect(); listio = null }
    rendermore()
    if (listshown < listresults.length) {
        const sentinel = document.createElement("div")
        sentinel.className = "listsentinel"
        els.list.appendChild(sentinel)
        listio = new IntersectionObserver(entries => {
            if (entries[0].isIntersecting) {
                els.list.removeChild(sentinel)
                rendermore()
                if (listshown < listresults.length) els.list.appendChild(sentinel)
                else { listio.disconnect(); listio = null }
            }
        },{root: els.list,rootMargin: "600px"})
        listio.observe(sentinel)
    }
}

function rendermore() {
    const frag = document.createDocumentFragment()
    const end = Math.min(listshown+BATCH,listresults.length)
    for (; listshown<end; listshown++) frag.appendChild(makecard(listresults[listshown]))
    els.list.appendChild(frag)
}

function makecard(app) {
    const card = document.createElement("div")
    card.className = "card"
    const {main,rest} = splitlabel(app.label)
    const title = main || `depot ${app.depots[0]}`

    const herosrc = showart ? cardbgurl(app.appid) : null
    if (herosrc) {
        const hero = document.createElement("img")
        hero.className = "cardhero"
        hero.loading = "lazy"
        hero.decoding = "async"
        hero.src = herosrc
        hero.onerror = () => {
            if (hero.dataset.fb) return hero.remove()
            hero.dataset.fb = "1"
            hero.src = herosrc.replace("header_292x136.jpg","header.jpg")
        }
        card.appendChild(hero)
    }

    const capsrc = showart ? capsuleurl(app.appid) : null
    if (capsrc) {
        const cap = document.createElement("img")
        cap.className = "cardcap"
        cap.loading = "lazy"
        cap.decoding = "async"
        cap.src = capsrc
        card.appendChild(cap)
    } else if (showart) {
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
    meta.innerHTML =
        platformicons(app.platforms) +
        (app.appid != null ? `<span><b>App</b> ${app.appid}</span>` : "") +
        `<span>${app.depots.length === 1 ? "1 depot" : app.depots.length+" depots"}</span>` +
        (rest.length ? `<span>+${rest.length} title${rest.length > 1 ? "s" : ""}</span>` : "") +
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

els.artcheck.checked = showart
els.artcheck.addEventListener("change",() => {
    showart = els.artcheck.checked
    localStorage.setItem("showart",showart ? "1" : "0")
    renderlist(els.search.value)
})

els.back.addEventListener("click",() => document.body.classList.remove("mobiledetail"))

for (const t of els.filtertabs) {
    t.classList.toggle("active",t.dataset.tag === activetab)
    t.addEventListener("click",() => {
        if (t.dataset.tag === activetab) return
        activetab = t.dataset.tag
        localStorage.setItem("filtertab",activetab)
        for (const o of els.filtertabs) o.classList.toggle("active",o === t)
        renderlist(els.search.value)
    })
}

/*//////////////////////////////////////////////////////////////////////*/

function openapp(app,initial) {
    els.empty.hidden = true
    els.content.hidden = false
    els.content.innerHTML = ""
    document.body.classList.add("mobiledetail")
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

    const subs = document.createElement("div")
    subs.className = "detailsubtitles"
    if (rest.length) {
        const CAP = 30 // max titles
        let text = rest.slice(0,CAP).join("   ·   ")
        if (rest.length > CAP) text += `   +${rest.length-CAP} more`
        const inner = document.createElement("span")
        inner.className = "sub-inner"
        inner.textContent = text
        subs.appendChild(inner)
        requestAnimationFrame(() => {
            const over = inner.scrollWidth - subs.clientWidth
            if (over > 2) {
                inner.style.setProperty("--over",over+"px")
                inner.style.setProperty("--dur",Math.min(45,Math.max(6,over/45))+"s")
                subs.classList.add("marquee")
            }
        })
    }
    head.appendChild(subs)

    const links = document.createElement("div")
    links.className = "detaillinks"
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
        const entry = catalog[depot]
        versionselect.innerHTML = ""
        const opts = []
        if (isreset(entry)) {
            for (const r of blobrevisions(entry)) {
                const d = dates[depot]?.[r.version]
                opts.push({value: `${r.version}:${r.crc}`,text: `v${r.version} · ${r.crc}${d ? " · "+d : ""}`})
            }
        } else {
            for (const v of resolvablevisions(entry)) {
                const d = dates[depot]?.[v]
                opts.push({value: `${v}`,text: `version ${v}${d ? " - "+d : ""}`})
            }
        }
        for (const o of opts) {
            const el = document.createElement("option")
            el.value = o.value
            el.textContent = o.text
            versionselect.appendChild(el)
        }
        versionselect.disabled = opts.length <= 1
        if (opts.length) versionselect.value = opts[opts.length-1].value
        return opts
    }

    depotselect.addEventListener("change",() => {
        renderlinks(links,app,depotselect.value)
        const opts = fillversions(depotselect.value)
        if (opts.length) loadversion(depotselect.value,versionselect.value,body)
        else shownoversions(body)
    })
    versionselect.addEventListener("change",() => loadversion(depotselect.value,versionselect.value,body))

    let startdepot = app.depots[0]
    if (initial && app.depots.includes(initial.depot)) { startdepot = initial.depot; depotselect.value = startdepot }
    renderlinks(links,app,startdepot)
    const opts = fillversions(startdepot)
    if (initial && initial.rev && opts.some(o => o.value === initial.rev)) versionselect.value = initial.rev
    if (opts.length) loadversion(startdepot,versionselect.value,body)
    else shownoversions(body)
}

function storelinks(appid) {
    return `<a class="detaillink" href="https://store.steampowered.com/app/${appid}" target="_blank" rel="noopener">Steam store</a>` +
           `<a class="detaillink" href="steam://store/${appid}">Open in client</a>`
}

function renderlinks(container,app,depot) {
    if (app.appid != null) { container.innerHTML = storelinks(app.appid); return }
    const c = community[depot]
    if (typeof c === "number") container.innerHTML = storelinks(c)
    else if (c === "hub") container.innerHTML = `<a class="detaillink" href="https://steamcommunity.com/app/${depot}" target="_blank" rel="noopener">Steam community</a>`
    else container.innerHTML = ""
}

function shownoversions(body) {
    body.innerHTML = ""
    const warn = document.createElement("p")
    warn.className = "depotsummary"
    warn.textContent = "No complete version chain for this depot (it likely had a reset...)"
    body.appendChild(warn)
}

/*//////////////////////////////////////////////////////////////////////*/

function parserev(rev) {
    const i = String(rev).indexOf(":")
    return i < 0 ? {version: Number(rev),crc: null} : {version: Number(rev.slice(0,i)),crc: rev.slice(i+1)}
}

async function loadversion(depot,rev,body) {
    body.innerHTML = `<p class="depotsummary">Loading files...</p>`
    const {version,crc} = parserev(rev)
    sethash(depot,rev)
    try {
        startprogress(`Loading depot ${depot} v${version}`,true)
        const chain = crc
            ? await resolvechainsmart(proxybase(),depot,catalog[depot],version,crc)
            : resolvechain(catalog[depot],version)
        const manifest = await loadmanifest(proxybase(),depot,chain)
        endprogress()

        const roundkeys = keys[depot] ? hexkeytoroundkeys(keys[depot]) : null
        const totalsize = manifest.files.reduce((a,f) => a+f.size,0)
        const d = dates[depot]?.[version]

        body.innerHTML = ""
        const row = document.createElement("div")
        row.className = "depotsummary-row"
        const summary = document.createElement("div")
        summary.className = "depotsummary"
        summary.innerHTML = `<b>${manifest.files.length}</b> files &middot; <b>${formatbytes(totalsize)}</b>${d ? " &middot; "+d : ""}`
        const dlall = document.createElement("button")
        dlall.className = "btn"
        dlall.textContent = "Download .zip"
        dlall.addEventListener("click",() => zipfiles(depot,chain,manifest.files,roundkeys,`depot_${depot}_v${version}.zip`,dlall,0))
        row.append(summary,dlall)
        body.appendChild(row)

        const tree = buildtree(manifest.files)
        body.appendChild(rendertree(tree,depot,chain,roundkeys,0,""))
    } catch (err) {
        endprogress()
        body.innerHTML = `<p class="depotsummary" style="color:#ff6b6b">Error?! ${escapehtml(err.message)}</p>`
    }
}

function collectfiles(node) {
    const out = node.files.map(f => f.file)
    for (const child of node.folders.values()) out.push(...collectfiles(child))
    return out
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

function rendertree(node,depot,chain,roundkeys,depth,prefix) {
    const container = document.createElement("div")
    container.className = depth === 0 ? "tree" : "treechildren"

    for (const fname of [...node.folders.keys()].sort((a,b) => a.localeCompare(b))) {
        const child = node.folders.get(fname)
        const childprefix = prefix + fname + "/"
        const details = document.createElement("details")
        details.className = "treefolder"
        const summary = document.createElement("summary")
        summary.innerHTML =
            `<span class="treeleft"><span class="treecaret">&#9654;</span>` +
            `<span class="treefoldername">${escapehtml(fname)}</span></span>` +
            `<span class="treefilesize">${formatbytes(child.size)}</span>` +
            `<span class="treeslot"><span class="treefoldercount${child.count > 999 ? " wide" : ""}">${child.count}</span>` +
            `<button class="treefolderdl" title="Download folder as .zip">${dlicon}</button></span>`
        const dlbtn = summary.querySelector(".treefolderdl")
        dlbtn.addEventListener("click",ev => {
            ev.preventDefault(); ev.stopPropagation()
            zipfiles(depot,chain,collectfiles(child),roundkeys,`${fname}.zip`,dlbtn,childprefix.length)
        })
        details.appendChild(summary)
        let rendered = false
        const render = () => {
            if (!rendered) { rendered = true; details.appendChild(rendertree(child,depot,chain,roundkeys,depth+1,childprefix)) }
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

async function zipfiles(depot,chain,files,roundkeys,filename,btn,striplen) {
    btn.disabled = true
    cancelflag = false
    activeabort = new AbortController()
    let writer = null, stream = null
    try {
        if (window.showSaveFilePicker) {
            let handle
            try {
                handle = await window.showSaveFilePicker({suggestedName: filename,types: [{description: "Zip archive",accept: {"application/zip": [".zip"]}}]})
            } catch (e) { if (e?.name === "AbortError") { btn.disabled = false; return } throw e }
            stream = await handle.createWritable()
            writer = {write: b => stream.write(b)}
        }

        startprogress(`Preparing ${filename}`,true)
        const fileids = await getfileids(depot,chain,activeabort.signal)

        const zip = createzip(writer)
        const versiondate = dates[depot]?.[chain[chain.length-1].version]
        const zipdate = versiondate ? new Date(versiondate+"T00:00:00Z") : new Date()
        const name = filename.replace(/\.zip$/,"")
        
        let rec = 0, total = 0, done = 0, nfiles = files.length
        const render = () => {
            const frac = total ? Math.min(rec/total,1) : 0
            const label = (total && rec >= total) ? `Zipping ${name}` : `Downloading ${name}`
            const sub = `${formatbytes(rec)}${total ? " / "+formatbytes(total) : ""} · ${done}/${nfiles} files`
            setprogress(frac,label,sub)
        }
        await extractfiles(proxybase(),depot,chain,fileids,files,roundkeys,
            async (i,n,path,bytes) => {
                if (cancelflag) throw new CancelError()
                await zip.add(path.slice(striplen),bytes,zipdate)
                done = i; nfiles = n; render()
            },
            {
                signal: activeabort.signal,
                ondownload: (r,t) => { rec = r; total = t; render() },
            })

        setprogress(1,`Finalizing ${name}`,"")
        const blob = await zip.finish()
        if (stream) await stream.close()
        else savefile(blob,filename)
        endprogress()
    } catch (err) {
        if (stream) { try { await stream.abort() } catch {} }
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
    a.style.display = "none"
    document.body.appendChild(a)
    a.click()

    setTimeout(() => {a.remove(); URL.revokeObjectURL(url)},4000)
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

import { loadcatalog, loadkeys, loadgroupappids, buildapps, searchapps, resolvablevisions, resolvechain } from "./src/catalog.js"
import { loaddepot, extractfile } from "./src/steam2/depot.js"
import { hexkeytoroundkeys } from "./src/steam2/decode.js"

const els = {
    search: document.querySelector(".search-input"),
    list: document.querySelector(".depot-list"),
    detail: document.querySelector(".detail-panel"),
    status: document.querySelector(".status-line"),
}

const proxybaseurl = "https://steam2cors.coolsite.cv"

function proxybase() {
    return proxybaseurl
}

function setstatus(text,iserror) {
    els.status.textContent = text
    els.status.classList.toggle("status-error",!!iserror)
}

let catalog = null
let keys = null
let images = null
let apps = null

async function boot() {
    setstatus("loading depot catalog...")
    const [c,k,g,i] = await Promise.all([loadcatalog(),loadkeys(),loadgroupappids(),loadimages()])
    catalog = c
    keys = k
    images = i
    apps = buildapps(catalog,g)
    setstatus(`${Object.keys(catalog).length} depots across ${Object.keys(apps).length} games indexed`)
    renderlist("")
}

function loadimages() {
    return fetch("assets/static/steam-images.json").then(r => r.ok ? r.json() : {}).catch(() => ({}))
}

// images.json is keyed by the group's resolved base appid and only lists ones
// a prebuilt check confirmed actually have cdn art (trying ids blind was
// flooding the console with ORB-blocked 404s - steam serves a text/html error
// page for a missing asset, which chrome refuses to hand to an <img> tag
// cross origin)
function capsuleurl(appid) {
    const entry = appid != null ? images[appid] : null
    if (!entry || !entry[0]) return null
    return `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`
}

function herourl(appid) {
    const entry = appid != null ? images[appid] : null
    if (!entry || !entry[1]) return null
    return `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/${entry[1]}`
}

function renderlist(query) {
    const results = searchapps(apps,query)
    els.list.innerHTML = ""
    for (const app of results) {
        const card = document.createElement("div")
        card.className = "depot-card"

        const capsule = document.createElement("img")
        capsule.className = "depot-capsule"
        const capsulesrc = capsuleurl(app.appid)
        if (capsulesrc) capsule.src = capsulesrc
        else capsule.classList.add("img-hidden")

        const info = document.createElement("div")
        info.className = "depot-info"

        const hero = document.createElement("img")
        hero.className = "depot-hero"
        const herosrc = herourl(app.appid)
        if (herosrc) hero.src = herosrc
        else hero.classList.add("img-hidden")

        const title = document.createElement("div")
        title.className = "depot-title"
        title.textContent = app.label || `depot ${app.depots[0]}`

        const sub = document.createElement("div")
        sub.className = "depot-sub"
        const depotword = app.depots.length === 1 ? `depot ${app.depots[0]}` : `${app.depots.length} depots`
        sub.textContent = app.appid != null ? `app ${app.appid} - ${depotword}` : depotword

        info.append(hero,title,sub)
        card.append(capsule,info)
        card.addEventListener("click",() => openapp(app))
        els.list.appendChild(card)
    }
}

els.search.addEventListener("input",() => renderlist(els.search.value))

function openapp(app) {
    els.detail.innerHTML = ""
    els.detail.classList.remove("hidden")

    const heading = document.createElement("h2")
    heading.textContent = app.label || `depot ${app.depots[0]}`
    els.detail.appendChild(heading)

    if (app.appid != null) {
        const sub = document.createElement("p")
        sub.className = "depot-sub"
        const link = document.createElement("a")
        link.href = `https://store.steampowered.com/app/${app.appid}`
        link.target = "_blank"
        link.rel = "noopener"
        link.textContent = `steam app ${app.appid}`
        sub.appendChild(link)
        els.detail.appendChild(sub)
    }

    const picker = document.createElement("div")
    picker.className = "depot-picker"
    for (const depotid of app.depots) {
        const row = document.createElement("button")
        row.className = "depot-picker-row"
        row.textContent = `depot ${depotid}${keys[depotid] ? "" : " (no known key)"}`
        row.addEventListener("click",() => {
            picker.querySelectorAll(".depot-picker-row").forEach(el => el.classList.remove("active"))
            row.classList.add("active")
            opendepot(depotid)
        })
        picker.appendChild(row)
    }
    els.detail.appendChild(picker)

    const depotpanel = document.createElement("div")
    depotpanel.className = "depot-detail"
    els.detail.appendChild(depotpanel)

    if (app.depots.length === 1) {
        picker.querySelector(".depot-picker-row").classList.add("active")
        opendepot(app.depots[0])
    }
}

function opendepot(id) {
    const entry = catalog[id]
    const versions = resolvablevisions(entry)
    const panel = els.detail.querySelector(".depot-detail")
    panel.innerHTML = ""

    const versionselect = document.createElement("select")
    versionselect.className = "version-select"
    for (const v of versions) {
        const opt = document.createElement("option")
        opt.value = v
        opt.textContent = `version ${v}`
        versionselect.appendChild(opt)
    }
    versionselect.value = versions[versions.length-1]

    const loadbtn = document.createElement("button")
    loadbtn.textContent = "load file list"
    loadbtn.addEventListener("click",() => loadversion(id,Number(versionselect.value)))

    const filelist = document.createElement("div")
    filelist.className = "file-list"

    panel.append(versionselect,loadbtn,filelist)

    if (versions.length === 0) {
        const warn = document.createElement("p")
        warn.textContent = "no naive 0..v chain available for this depot (likely needs --blobcrc reset handling, not supported here)"
        panel.appendChild(warn)
    }
}

async function loadversion(depot,version) {
    const entry = catalog[depot]
    const filelist = els.detail.querySelector(".depot-detail .file-list")
    filelist.innerHTML = ""
    try {
        const chain = resolvechain(entry,version)
        setstatus(`loading depot ${depot} v${version}...`)
        const {fileids,manifest} = await loaddepot(proxybase(),depot,chain,setstatus)
        setstatus(`loaded manifest: appid ${manifest.header.appid}, verid ${manifest.header.verid}, ${manifest.files.length} files`)

        const roundkeys = keys[depot] ? hexkeytoroundkeys(keys[depot]) : null

        for (const f of manifest.files) {
            const row = document.createElement("div")
            row.className = "file-row"
            const name = document.createElement("span")
            name.className = "file-name"
            name.textContent = f.path
            const size = document.createElement("span")
            size.className = "file-size"
            size.textContent = formatbytes(f.size)
            const btn = document.createElement("button")
            btn.textContent = "extract"
            btn.addEventListener("click",() => downloadfile(depot,chain,fileids,f,roundkeys,btn))
            row.append(name,size,btn)
            filelist.appendChild(row)
        }
    } catch (err) {
        setstatus(`error: ${err.message}`,true)
    }
}

async function downloadfile(depot,chain,fileids,f,roundkeys,btn) {
    const original = btn.textContent
    btn.disabled = true
    btn.textContent = "..."
    try {
        const info = fileids.get(f.fileid)
        if (!info) throw new Error("file id not present in checksum table")
        const bytes = await extractfile(proxybase(),depot,chain,info,roundkeys)
        const blob = new Blob([bytes])
        const url = URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = f.path.split("/").pop()
        a.click()
        URL.revokeObjectURL(url)
        btn.textContent = "done"
    } catch (err) {
        btn.textContent = "failed"
        setstatus(`error extracting ${f.path}: ${err.message}`,true)
    } finally {
        setTimeout(() => { btn.disabled = false; btn.textContent = original },1500)
    }
}

function formatbytes(n) {
    if (n < 1024) return `${n} b`
    if (n < 1024*1024) return `${(n/1024).toFixed(1)} kb`
    return `${(n/1024/1024).toFixed(1)} mb`
}

boot()

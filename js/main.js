import { loadcatalog, loadkeys, searchdepots, resolvablevisions, resolvechain } from "./catalog.js"
import { loaddepot, extractfile } from "./steam2/depot.js"
import { hexkeytoroundkeys } from "./steam2/decode.js"

const els = {
    proxyinput: document.querySelector(".proxy-input"),
    search: document.querySelector(".search-input"),
    list: document.querySelector(".depot-list"),
    detail: document.querySelector(".detail-panel"),
    status: document.querySelector(".status-line"),
}

const defaultproxy = localStorage.getItem("s2proxybase") || ""
els.proxyinput.value = defaultproxy

els.proxyinput.addEventListener("change",() => {
    localStorage.setItem("s2proxybase",els.proxyinput.value.trim())
})

function proxybase() {
    return els.proxyinput.value.trim().replace(/\/+$/,"")
}

function setstatus(text,iserror) {
    els.status.textContent = text
    els.status.classList.toggle("status-error",!!iserror)
}

let catalog = null
let keys = null

async function boot() {
    setstatus("loading depot catalog...")
    const [c,k] = await Promise.all([loadcatalog(),loadkeys()])
    catalog = c
    keys = k
    setstatus(`${Object.keys(catalog).length} depots indexed`)
    renderlist("")
}

function capsuleurl(depot) {
    return `https://cdn.akamai.steamstatic.com/steam/apps/${depot}/library_600x900.jpg`
}

function heroorurls(depot) {
    return [
        `https://cdn.akamai.steamstatic.com/steam/apps/${depot}/library_hero.jpg`,
        `https://cdn.akamai.steamstatic.com/steam/apps/${depot}/page_bg_raw.jpg`,
    ]
}

function attachfallbackimg(img,urls) {
    let i = 0
    img.addEventListener("error",() => {
        i += 1
        if (i < urls.length) img.src = urls[i]
        else img.classList.add("img-hidden")
    })
    img.src = urls[0]
}

function renderlist(query) {
    const results = searchdepots(catalog,query)
    els.list.innerHTML = ""
    for (const {id,label} of results) {
        const card = document.createElement("div")
        card.className = "depot-card"

        const capsule = document.createElement("img")
        capsule.className = "depot-capsule"
        attachfallbackimg(capsule,[capsuleurl(id)])

        const info = document.createElement("div")
        info.className = "depot-info"

        const hero = document.createElement("img")
        hero.className = "depot-hero"
        attachfallbackimg(hero,heroorurls(id))

        const title = document.createElement("div")
        title.className = "depot-title"
        title.textContent = label || `depot ${id}`

        const sub = document.createElement("div")
        sub.className = "depot-sub"
        sub.textContent = `depot ${id}${keys[id] ? "" : " - no known key"}`

        info.append(hero,title,sub)
        card.append(capsule,info)
        card.addEventListener("click",() => opendepot(id,label))
        els.list.appendChild(card)
    }
}

els.search.addEventListener("input",() => renderlist(els.search.value))

function opendepot(id,label) {
    const entry = catalog[id]
    const versions = resolvablevisions(entry)
    els.detail.innerHTML = ""
    els.detail.classList.remove("hidden")

    const heading = document.createElement("h2")
    heading.textContent = `${label || "depot "+id} (${id})`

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

    els.detail.append(heading,versionselect,loadbtn,filelist)

    if (versions.length === 0) {
        const warn = document.createElement("p")
        warn.textContent = "no naive 0..v chain available for this depot (likely needs --blobcrc reset handling, not supported here)"
        els.detail.appendChild(warn)
    }
}

async function loadversion(depot,version) {
    const entry = catalog[depot]
    const filelist = els.detail.querySelector(".file-list")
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

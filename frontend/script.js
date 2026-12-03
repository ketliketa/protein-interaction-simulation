
/* =========================================
   PROTEINLAB — APPLICATION LOGIC
========================================= */

"use strict";
 
/* =========================================
   CONFIGURATION
========================================= */

const API_BASE_URL =
    "https://protein-interaction-api.vercel.app";

const CONFIG = {
    requestTimeout: 60000,
    connectionTimeout: 8000,
    cacheLimit: 5,
    maxCacheBytes: 15000000,
    background: "#090f19",
    colors: {
        protein1: "#60a5fa",
        protein2: "#fb7185",
        contact: "#c084fc"
    }
};

/* =========================================
   APPLICATION STATE
========================================= */

const state = {
    proteins: {
        1: null,
        2: null
    },

    proteinFiles: {
        1: null,
        2: null
    },

    busy: false,
    controller: null,
    dockingData: null,

    mainViewer: null,
    modalViewer: null,
    dockingViewer: null,

    mainMode: null,
    mainProtein: null,
    mainInitialView: null,

    dockingRepresentation: "cartoon",
    contactsVisible: false,

    currentModal: null,
    previousFocus: null,

    resizeTimer: null,
    statusTimer: null
};

const cache = new Map();

let cacheBytes = 0;

/* =========================================
   DOM HELPERS
========================================= */

const $ = id => document.getElementById(id);

function createElement(tag, className, text) {
    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text !== undefined) {
        element.textContent = text;
    }

    return element;
}

function displayValue(value) {
    if (value === null || value === undefined || value === "") {
        return "N/A";
    }

    if (Array.isArray(value)) {
        return value.join(", ");
    }

    if (typeof value === "object") {
        return JSON.stringify(value);
    }

    return String(value);
}

/* =========================================
   INITIALIZATION
========================================= */

document.addEventListener("DOMContentLoaded", initializeApp);

function initializeApp() {
    initializeMainViewer();
    setupEvents();
    updateDockingButton();
    checkBackendConnection();

    console.log("ProteinLab initialized.");
}

function initializeMainViewer() {
    if (!window.$3Dmol) {
        showStatus(
            "Biblioteka 3D nuk u ngarkua. Rifresko faqen.",
            "error"
        );

        return;
    }

    try {
        state.mainViewer = $3Dmol.createViewer(
            $("viewer"),
            {
                backgroundColor: CONFIG.background,
                antialias: true
            }
        );

        state.mainViewer.render();

    } catch (error) {
        console.error(error);

        showStatus(
            "Vizualizimi 3D nuk mund të inicializohet. Kontrollo WebGL.",
            "error"
        );
    }
}

/* =========================================
   EVENTS
========================================= */

function setupEvents() {

    [1, 2].forEach(number => {

        $(`protein${number}`).addEventListener(
            "keydown",
            event => {
                if (event.key === "Enter") {
                    event.preventDefault();
                    loadProtein(number);
                }
            }
        );

        $(`protein${number}`).addEventListener(
            "input",
            () => handleProteinInput(number)
        );
    });

    window.addEventListener("resize", scheduleResize);

    document.addEventListener(
        "fullscreenchange",
        scheduleResize
    );

    document.addEventListener("keydown", event => {

        if (event.key === "Escape") {

            if (state.currentModal) {
                closeModal(state.currentModal);
            }
        }

        if (
            (event.ctrlKey || event.metaKey) &&
            event.key === "Enter"
        ) {
            event.preventDefault();

            if (!$("dockButton").disabled) {
                combineProteins();
            }
        }

        if (
            event.key === "Tab" &&
            state.currentModal
        ) {
            trapModalFocus(event);
        }
    });
}

function scheduleResize() {
    clearTimeout(state.resizeTimer);

    state.resizeTimer = setTimeout(() => {

        try {
            if (state.mainViewer) {
                state.mainViewer.resize();
            }

            if (
                state.currentModal === "proteinModal" &&
                state.modalViewer
            ) {
                state.modalViewer.resize();
            }

            if (
                state.currentModal === "dockingModal" &&
                state.dockingViewer
            ) {
                state.dockingViewer.resize();
            }

        } catch (error) {
            console.warn("Viewer resize:", error);
        }

    }, 180);
}

/* =========================================
   API REQUESTS
========================================= */

async function requestJSON(
    endpoint,
    options = {},
    controller = new AbortController(),
    timeout = CONFIG.requestTimeout
) {

    const timeoutID = setTimeout(() => {
        controller.abort();
    }, timeout);

    try {

        const response = await fetch(
            `${API_BASE_URL}${endpoint}`,
            {
                ...options,

                headers: {
                    "Accept": "application/json",
                    ...(options.headers || {})
                },

                signal: controller.signal
            }
        );

        const rawText = await response.text();

        let data;

        try {
            data = JSON.parse(rawText);
        } catch {
            throw new Error(
                `Serveri nuk ktheu JSON të vlefshëm (${response.status}).`
            );
        }

        if (!response.ok) {
            throw new Error(
                data.error ||
                data.message ||
                `Gabim HTTP ${response.status}`
            );
        }

        return data;

    } finally {
        clearTimeout(timeoutID);
    }
}

async function checkBackendConnection() {

    const status = $("connectionStatus");
    const text = $("connectionText");

    const controller = new AbortController();

    const timeoutID = setTimeout(
        () => controller.abort(),
        CONFIG.connectionTimeout
    );

    try {

        const response = await fetch(
            `${API_BASE_URL}/`,
            {
                method: "GET",
                cache: "no-store",
                signal: controller.signal
            }
        );

        if (!response.ok) {
            throw new Error("Server unavailable");
        }

        status.classList.remove("offline");
        status.classList.add("online");

        text.textContent = "Serveri aktiv";

    } catch (error) {

        status.classList.remove("online");
        status.classList.add("offline");

        text.textContent = "Lidhja e pakonfirmuar";

        console.warn("Backend connection:", error.message);

    } finally {
        clearTimeout(timeoutID);
    }
}

/* =========================================
   REQUEST MANAGEMENT
========================================= */

function beginRequest(message) {

    if (state.busy) {
        showToast(
            "Një kërkesë është tashmë në proces.",
            "warning"
        );

        return null;
    }

    state.busy = true;

    state.controller = new AbortController();

    $("loadingText").textContent = message;
    $("loadingDiv").hidden = false;

    document.querySelectorAll(
        ".load-button, .suggestions button"
    ).forEach(button => {
        button.disabled = true;
    });

    $("protein1").disabled = true;
    $("protein2").disabled = true;

    updateDockingButton();

    return state.controller;
}

function endRequest() {

    state.busy = false;
    state.controller = null;

    $("loadingDiv").hidden = true;

    document.querySelectorAll(
        ".load-button, .suggestions button"
    ).forEach(button => {
        button.disabled = false;
    });

    $("protein1").disabled = false;
    $("protein2").disabled = false;

    updateDockingButton();
}

function cancelRequest() {

    if (state.controller) {
        state.controller.abort();

        showToast(
            "Kërkesa u anulua në shfletues.",
            "info"
        );
    }
}

/* =========================================
   CACHE MANAGEMENT
========================================= */

function getCache(key) {

    if (!cache.has(key)) {
        return null;
    }

    const entry = cache.get(key);

    cache.delete(key);
    cache.set(key, entry);

    return entry.data;
}

function setCache(key, data) {

    const size =
        (data.pdb_text?.length || 0) * 2;

    if (size > CONFIG.maxCacheBytes) {
        return;
    }

    if (cache.has(key)) {
        cacheBytes -= cache.get(key).size;
        cache.delete(key);
    }

    while (
        cache.size >= CONFIG.cacheLimit ||
        cacheBytes + size > CONFIG.maxCacheBytes
    ) {

        const firstKey = cache.keys().next().value;

        if (firstKey === undefined) {
            break;
        }

        cacheBytes -= cache.get(firstKey).size;

        cache.delete(firstKey);
    }

    cache.set(key, { data, size });

    cacheBytes += size;
}

function removeCache(key) {

    if (cache.has(key)) {
        cacheBytes -= cache.get(key).size;
        cache.delete(key);
    }
}

/* =========================================
   PROTEIN INPUT
========================================= */

function selectProtein(number, name) {

    if (state.busy) {
        return;
    }

    const input = $(`protein${number}`);

    input.value = name;

    handleProteinInput(number);

    input.focus();
}

function handleProteinInput(number) {

    const currentName = $(`protein${number}`)
        .value.trim().toLowerCase();

    const existing = state.proteins[number];

    if (
        existing &&
        currentName !== existing.searchName
    ) {

        state.proteins[number] = null;
        state.proteinFiles[number] = null;

        updateProteinCard(number, null);
        invalidateDocking();

        if (
            state.mainMode === "combined" ||
            state.mainProtein === number
        ) {
            displayRemainingProtein();
        }
    }

    updateDockingButton();
}

/* =========================================
   LOAD PROTEIN
========================================= */

async function loadProtein(number) {

    if (state.busy) {
        return;
    }

    const name = $(`protein${number}`).value.trim();

    if (!name) {

        showToast(
            "Shkruaj emrin e proteinës.",
            "warning"
        );

        $(`protein${number}`).focus();

        return;
    }

    const controller = beginRequest(
        `Duke kërkuar proteinën "${name}"...`
    );

    if (!controller) {
        return;
    }

    const cacheKey = name.toLowerCase();

    setProteinStatus(
        number,
        "Duke ngarkuar",
        "loading"
    );

    try {

        let data = getCache(cacheKey);

        if (!data) {

            data = await requestJSON(
                "/protein",
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({
                        protein: name
                    })
                },
                controller
            );

            validateProteinData(data);

            setCache(cacheKey, data);
        }

        validateProteinData(data);

        state.proteins[number] = {
            ...data,
            searchName: cacheKey
        };

        state.proteinFiles[number] = data.file_path;

        invalidateDocking();

        updateProteinCard(number, data);

        showStatus(
            `Proteina ${number === 1 ? "A" : "B"} u ngarkua: ${
                data.info.name || name
            }`,
            "success"
        );

        await displaySingleProtein(number);

        showToast(
            "Proteina u ngarkua me sukses.",
            "success"
        );

    } catch (error) {

        console.error("Protein loading:", error);

        const existing = state.proteins[number];

        if (existing) {
            updateProteinCard(number, existing);
        } else {

            setProteinStatus(
                number,
                "Nuk u ngarkua",
                "error"
            );
        }

        if (error.name === "AbortError") {

            showStatus(
                "Kërkesa u anulua ose tejkaloi kohën e pritjes.",
                "warning"
            );

        } else {

            showStatus(error.message, "error");

            showToast(error.message, "error");
        }

    } finally {
        endRequest();
    }
}

function validateProteinData(data) {

    if (!data || typeof data !== "object") {
        throw new Error("Përgjigjja e proteinës është e pavlefshme.");
    }

    if (
        typeof data.pdb_text !== "string" ||
        !data.pdb_text.trim()
    ) {
        throw new Error("Struktura PDB mungon.");
    }

    if (!data.file_path) {
        throw new Error("Identifikuesi i skedarit mungon.");
    }

    if (!data.info || typeof data.info !== "object") {
        data.info = {};
    }
}

/* =========================================
   PROTEIN CARD
========================================= */

function setProteinStatus(number, text, className = "") {

    const element = $(`proteinStatus${number}`);

    element.textContent = text;

    element.className =
        `protein-status ${className}`;
}

function updateProteinCard(number, data) {

    const summary = $(`proteinSummary${number}`);
    const button = $(`detailsButton${number}`);

    summary.replaceChildren();

    if (!data) {

        summary.textContent =
            "Asnjë proteinë e përzgjedhur.";

        setProteinStatus(number, "Në pritje");

        button.hidden = true;

        return;
    }

    setProteinStatus(
        number,
        "E ngarkuar",
        "loaded"
    );

    const info = data.info || {};

    const name = createElement(
        "strong",
        "",
        displayValue(info.name)
    );

    const description = createElement(
        "span",
        "",
        `UniProt: ${displayValue(info.uniprot_id)} · ${
            displayValue(info.length)
        } aminoacide`
    );

    summary.append(name, description);

    button.hidden = false;
}

function updateDockingButton() {

    const loadedCount = [1, 2].filter(
        number => Boolean(state.proteins[number])
    ).length;

    $("loadedCount").textContent = loadedCount;

    const ready = Boolean(
        state.proteinFiles[1] &&
        state.proteinFiles[2]
    );

    $("dockButton").disabled =
        !ready || state.busy;

    $("dockDescription").textContent = ready
        ? "Të dy proteinat janë gati për simulim."
        : "Ngarko të dy proteinat për të vazhduar.";
}

/* =========================================
   MAIN VIEWER
========================================= */

function waitForFrame() {

    return new Promise(resolve => {
        requestAnimationFrame(() => {
            requestAnimationFrame(resolve);
        });
    });
}

function getMainViewer() {

    if (!state.mainViewer) {
        initializeMainViewer();
    }

    if (!state.mainViewer) {
        throw new Error("Viewer 3D nuk është i disponueshëm.");
    }

    return state.mainViewer;
}

function prepareViewer(viewer) {

    if (typeof viewer.stopAnimate === "function") {
        viewer.stopAnimate();
    }

    viewer.clear();

    viewer.setBackgroundColor(CONFIG.background);
}

function getMolecularStyle(representation, color) {

    switch (representation) {

        case "stick":
            return {
                stick: {
                    color,
                    radius: 0.14
                }
            };

        case "sphere":
            return {
                sphere: {
                    color,
                    scale: 0.25
                }
            };

        case "line":
            return {
                line: { color }
            };

        default:
            return {
                cartoon: { color }
            };
    }
}

function applySingleStyle(viewer, number, representation) {

    const color =
        CONFIG.colors[`protein${number}`];

    const atoms = viewer.selectedAtoms({});

    const hasAlphaCarbon = atoms.some(
        atom => atom.atom === "CA"
    );

    const selectedRepresentation =
        representation === "cartoon" && !hasAlphaCarbon
            ? "stick"
            : representation;

    viewer.setStyle(
        {},
        getMolecularStyle(
            selectedRepresentation,
            color
        )
    );
}

function applyCombinedStyle(viewer, representation) {

    const atoms = viewer.selectedAtoms({});

    const hasAlphaCarbon = atoms.some(
        atom => atom.atom === "CA"
    );

    const selectedRepresentation =
        representation === "cartoon" && !hasAlphaCarbon
            ? "stick"
            : representation;

    viewer.setStyle(
        {},
        getMolecularStyle(
            selectedRepresentation,
            "#94a3b8"
        )
    );

    viewer.setStyle(
        { chain: "A" },
        getMolecularStyle(
            selectedRepresentation,
            CONFIG.colors.protein1
        )
    );

    viewer.setStyle(
        { chain: "B" },
        getMolecularStyle(
            selectedRepresentation,
            CONFIG.colors.protein2
        )
    );
}

async function displaySingleProtein(number) {

    const data = state.proteins[number];

    if (!data) {
        return;
    }

    await waitForFrame();

    const viewer = getMainViewer();

    prepareViewer(viewer);

    viewer.addModel(data.pdb_text, "pdb");

    applySingleStyle(
        viewer,
        number,
        $("representation").value
    );

    viewer.zoomTo();
    viewer.render();

    state.mainInitialView = viewer.getView();

    state.mainMode = "single";
    state.mainProtein = number;

    $("viewerEmpty").hidden = true;
}

async function displayCombinedStructure(data) {

    if (!data?.combined_pdb_content) {
        throw new Error("Struktura e kombinuar mungon.");
    }

    await waitForFrame();

    const viewer = getMainViewer();

    prepareViewer(viewer);

    viewer.addModel(
        data.combined_pdb_content,
        "pdb"
    );

    applyCombinedStyle(
        viewer,
        $("representation").value
    );

    viewer.zoomTo();
    viewer.render();

    state.mainInitialView = viewer.getView();

    state.mainMode = "combined";
    state.mainProtein = null;

    $("viewerEmpty").hidden = true;
}

function displayRemainingProtein() {

    const remaining = [1, 2].find(
        number => state.proteins[number]
    );

    if (remaining) {

        displaySingleProtein(remaining).catch(
            error => showStatus(error.message, "error")
        );

    } else {

        if (state.mainViewer) {
            state.mainViewer.clear();
            state.mainViewer.render();
        }

        state.mainMode = null;
        state.mainProtein = null;
        state.mainInitialView = null;

        $("viewerEmpty").hidden = false;
    }
}

/* =========================================
   VIEWER CONTROLS
========================================= */

function changeRepresentation() {

    if (!state.mainViewer || !state.mainMode) {
        return;
    }

    const viewer = state.mainViewer;

    const representation =
        $("representation").value;

    try {

        if (state.mainMode === "combined") {

            applyCombinedStyle(
                viewer,
                representation
            );

        } else {

            applySingleStyle(
                viewer,
                state.mainProtein,
                representation
            );
        }

        viewer.render();

    } catch (error) {
        showToast(error.message, "error");
    }
}

function resetViewer() {

    const viewer = state.mainViewer;

    if (!viewer || !state.mainMode) {
        return;
    }

    if (state.mainInitialView) {

        viewer.setView(state.mainInitialView);

    } else {
        viewer.zoomTo();
    }

    viewer.render();
}

async function toggleFullscreen() {

    const section = $("viewerSection");

    try {

        if (document.fullscreenElement) {

            await document.exitFullscreen();

        } else if (section.requestFullscreen) {

            await section.requestFullscreen();

        } else {

            showToast(
                "Fullscreen nuk mbështetet nga ky shfletues.",
                "warning"
            );
        }

    } catch (error) {

        showToast(
            "Ekrani i plotë nuk u aktivizua.",
            "warning"
        );
    }
}

function takeScreenshot() {

    if (!state.mainViewer || !state.mainMode) {

        showToast(
            "Ngarko një strukturë përpara eksportimit.",
            "warning"
        );

        return;
    }

    try {

        downloadURL(
            state.mainViewer.pngURI(),
            `protein_structure_${Date.now()}.png`
        );

        showToast("Imazhi u eksportua.", "success");

    } catch (error) {
        showToast("Gabim gjatë eksportimit.", "error");
    }
}

/* =========================================
   MOLECULAR DOCKING
========================================= */

function invalidateDocking() {

    state.dockingData = null;
    state.contactsVisible = false;

    $("analysisSection").hidden = true;

    if (state.currentModal === "dockingModal") {
        closeModal("dockingModal");
    }
}

async function combineProteins() {

    if (state.busy) {
        return;
    }

    if (
        !state.proteinFiles[1] ||
        !state.proteinFiles[2]
    ) {

        showToast(
            "Ngarko të dy proteinat fillimisht.",
            "warning"
        );

        return;
    }

    const controller = beginRequest(
        "Duke simuluar ndërveprimin molekular..."
    );

    if (!controller) {
        return;
    }

    try {

        const data = await requestJSON(
            "/dock",
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    file1: state.proteinFiles[1],
                    file2: state.proteinFiles[2]
                })
            },
            controller
        );

        if (
            typeof data.combined_pdb_content !== "string" ||
            !data.combined_pdb_content.trim()
        ) {

            throw new Error(
                "Serveri nuk ktheu strukturën e kombinuar."
            );
        }

        await displayCombinedStructure(data);

        state.dockingData = data;

        renderAnalysisResults(
            data.interaction_analysis || {}
        );

        showStatus(
            "Simulimi u përfundua me sukses.",
            "success"
        );

        showToast(
            "Rezultatet janë gati.",
            "success"
        );

    } catch (error) {

        console.error("Docking:", error);

        if (error.name === "AbortError") {

            showStatus(
                "Simulimi u anulua ose tejkaloi kohën e pritjes.",
                "warning"
            );

        } else {

            showStatus(
                `Gabim në simulim: ${error.message}`,
                "error"
            );
        }

    } finally {
        endRequest();
    }
}

/* =========================================
   ANALYSIS RESULTS
========================================= */

function renderAnalysisResults(analysis) {

    const container = $("analysisResults");

    container.replaceChildren();

    const interactions =
        analysis.potential_interactions || {};

    const results = [
        {
            label: "Energjia e lidhjes",
            value: analysis.binding_energy,
            unit: "kcal/mol"
        },
        {
            label: "Forca e ndërveprimit",
            value: analysis.interaction_strength,
            unit: "Vlerësim nga serveri"
        },
        {
            label: "Sipërfaqja e kontaktit",
            value: analysis.contact_surface_area,
            unit: "Njësia sipas backend-it"
        },
        {
            label: "Lidhje hidrogjeni",
            value: interactions.hydrogen_bonds,
            unit: "Ndërveprime potenciale"
        }
    ];

    results.forEach(result => {

        const card = createElement(
            "article",
            "result-card"
        );

        const label = createElement(
            "div",
            "result-label",
            result.label
        );

        const value = createElement(
            "div",
            "result-value",
            displayValue(result.value)
        );

        const unit = createElement(
            "div",
            "result-unit",
            result.unit
        );

        card.append(label, value, unit);

        container.appendChild(card);
    });

    $("analysisSection").hidden = false;
}

/* =========================================
   MODAL MANAGEMENT
========================================= */

function openModal(id) {

    if (state.currentModal) {
        closeModal(state.currentModal);
    }

    const modal = $(id);

    if (!modal) {
        return;
    }

    state.previousFocus = document.activeElement;

    state.currentModal = id;

    modal.hidden = false;

    document.body.style.overflow = "hidden";

    const closeButton =
        modal.querySelector(".close-button");

    closeButton?.focus();
}

function closeModal(id) {

    const modal = $(id);

    if (!modal) {
        return;
    }

    modal.hidden = true;

    if (
        id === "proteinModal" &&
        state.modalViewer
    ) {
        state.modalViewer.clear();
        state.modalViewer.render();
    }

    if (
        id === "dockingModal" &&
        state.dockingViewer
    ) {
        state.dockingViewer.clear();
        state.dockingViewer.render();

        state.contactsVisible = false;
    }

    if (state.currentModal === id) {

        state.currentModal = null;

        document.body.style.overflow = "";

        state.previousFocus?.focus();
    }
}

function trapModalFocus(event) {

    const modal = $(state.currentModal);

    const elements = [
        ...modal.querySelectorAll(
            'button:not(:disabled), a[href], input, select, [tabindex="0"]'
        )
    ].filter(element => element.offsetParent !== null);

    if (!elements.length) {
        return;
    }

    const first = elements[0];

    const last = elements[elements.length - 1];

    if (
        event.shiftKey &&
        document.activeElement === first
    ) {

        event.preventDefault();

        last.focus();

    } else if (
        !event.shiftKey &&
        document.activeElement === last
    ) {

        event.preventDefault();

        first.focus();
    }
}

/* =========================================
   PROTEIN INFORMATION
========================================= */

async function openProteinDetails(number) {

    const data = state.proteins[number];

    if (!data) {
        return;
    }

    $("proteinModalTitle").textContent =
        data.info.name || "Informacioni i proteinës";

    renderInfo(
        $("modalInfo"),
        [
            ["Emri", data.info.name],
            ["Organizmi", data.info.organism],
            ["UniProt ID", data.info.uniprot_id],
            ["Gjatësia", data.info.length],
            ["Funksioni", data.info.function]
        ]
    );

    renderInfo(
        $("modalStructureInfo"),
        [
            ["Numri i atomeve", data.info.atom_count],
            ["Cilësia", data.info.structure_quality],
            ["Rezolucioni", data.info.resolution],
            ["Chain-et", data.info.chain_count],
            ["Aminoacidet", data.info.amino_acids]
        ]
    );

    openModal("proteinModal");

    await waitForFrame();

    if (state.currentModal !== "proteinModal") {
        return;
    }

    try {

        if (!window.$3Dmol) {
            throw new Error("Biblioteka 3D mungon.");
        }

        if (!state.modalViewer) {

            state.modalViewer = $3Dmol.createViewer(
                $("modalViewer"),
                {
                    backgroundColor: CONFIG.background
                }
            );
        }

        const viewer = state.modalViewer;

        prepareViewer(viewer);

        viewer.resize();

        viewer.addModel(data.pdb_text, "pdb");

        applySingleStyle(
            viewer,
            number,
            "cartoon"
        );

        viewer.zoomTo();
        viewer.render();

    } catch (error) {

        showToast(
            "Struktura në modal nuk u vizualizua.",
            "error"
        );

        console.error(error);
    }
}

function renderInfo(container, entries) {

    container.replaceChildren();

    entries.forEach(([label, value]) => {

        const item = createElement(
            "div",
            "info-item"
        );

        item.append(
            createElement(
                "div",
                "info-label",
                label
            ),

            createElement(
                "div",
                "info-value",
                displayValue(value)
            )
        );

        container.appendChild(item);
    });
}

function rotateModalViewer() {

    if (!state.modalViewer) {
        return;
    }

    state.modalViewer.rotate(45, "y");

    state.modalViewer.render();
}

/* =========================================
   DOCKING MODAL
========================================= */

async function showDockingAnalysis() {

    if (!state.dockingData) {

        showToast(
            "Nuk ka rezultate për t'u shfaqur.",
            "warning"
        );

        return;
    }

    const data = state.dockingData;

    const analysis =
        data.interaction_analysis || {};

    renderDockingDetails(analysis);

    openModal("dockingModal");

    await waitForFrame();

    if (state.currentModal !== "dockingModal") {
        return;
    }

    try {

        if (!state.dockingViewer) {

            state.dockingViewer = $3Dmol.createViewer(
                $("dockingViewer"),
                {
                    backgroundColor: CONFIG.background
                }
            );
        }

        const viewer = state.dockingViewer;

        prepareViewer(viewer);

        viewer.resize();

        viewer.addModel(
            data.combined_pdb_content,
            "pdb"
        );

        state.dockingRepresentation = "cartoon";

        applyCombinedStyle(
            viewer,
            state.dockingRepresentation
        );

        viewer.zoomTo();
        viewer.render();

    } catch (error) {

        showToast(
            "Gabim në vizualizimin e analizës.",
            "error"
        );

        console.error(error);
    }
}

function renderDockingDetails(analysis) {

    const container = $("dockingAnalysis");

    container.replaceChildren();

    const energy = createElement(
        "div",
        "energy-display"
    );

    energy.append(
        createElement(
            "div",
            "energy-value",
            displayValue(analysis.binding_energy)
        ),

        createElement(
            "div",
            "energy-unit",
            "kcal/mol"
        )
    );

    container.appendChild(energy);

    const details = createElement("div");

    renderInfo(
        details,
        [
            [
                "Forca e ndërveprimit",
                analysis.interaction_strength
            ],
            [
                "Sipërfaqja e kontaktit",
                analysis.contact_surface_area
            ]
        ]
    );

    container.appendChild(details);

    const interactions =
        analysis.potential_interactions || {};

    const interactionList = [
        [
            "Lidhje hidrogjeni",
            interactions.hydrogen_bonds
        ],
        [
            "Elektrostatike",
            interactions.electrostatic_interactions
        ],
        [
            "Hidrofobike",
            interactions.hydrophobic_interactions
        ],
        [
            "Van der Waals",
            interactions.van_der_waals
        ]
    ];

    const grid = createElement(
        "div",
        "interactions-grid"
    );

    interactionList.forEach(([label, value]) => {

        const item = createElement(
            "div",
            "interaction-item"
        );

        item.append(
            createElement(
                "span",
                "interaction-count",
                displayValue(value)
            ),

            createElement(
                "span",
                "interaction-label",
                label
            )
        );

        grid.appendChild(item);
    });

    container.appendChild(grid);
}

function toggleDockingView() {

    const viewer = state.dockingViewer;

    if (!viewer) {
        return;
    }

    state.dockingRepresentation =
        state.dockingRepresentation === "cartoon"
            ? "stick"
            : "cartoon";

    state.contactsVisible = false;

    applyCombinedStyle(
        viewer,
        state.dockingRepresentation
    );

    viewer.render();
}

/* =========================================
   CONTACT VISUALIZATION

   Highlights atoms from different chains
   within a distance of 4 Å.

   This is a geometric contact preview,
   not proof of chemical bonding.
========================================= */

function highlightInteractions() {

    const viewer = state.dockingViewer;

    if (!viewer || !state.dockingData) {
        return;
    }

    if (state.contactsVisible) {

        applyCombinedStyle(
            viewer,
            state.dockingRepresentation
        );

        viewer.render();

        state.contactsVisible = false;

        return;
    }

    const chainA = viewer.selectedAtoms({
        chain: "A"
    });

    const chainB = viewer.selectedAtoms({
        chain: "B"
    });

    if (!chainA.length || !chainB.length) {

        showToast(
            "Chain A ose Chain B mungon në strukturë.",
            "warning"
        );

        return;
    }

    const totalAtoms = chainA.length + chainB.length;

    if (totalAtoms > 100000) {

        showToast(
            "Struktura është shumë e madhe për analizën lokale të kontakteve.",
            "warning"
        );

        return;
    }

    try {

        const distance = 4;

        viewer.addStyle(
            {
                chain: "A",
                within: {
                    distance,
                    sel: { chain: "B" }
                }
            },
            {
                stick: {
                    color: CONFIG.colors.contact,
                    radius: 0.16
                }
            }
        );

        viewer.addStyle(
            {
                chain: "B",
                within: {
                    distance,
                    sel: { chain: "A" }
                }
            },
            {
                stick: {
                    color: CONFIG.colors.contact,
                    radius: 0.16
                }
            }
        );

        viewer.render();

        state.contactsVisible = true;

        showToast(
            "U theksuan kontaktet gjeometrike deri në 4 Å.",
            "info"
        );

    } catch (error) {

        showToast(
            "Kontaktet nuk mund të vizualizoheshin.",
            "error"
        );
    }
}

/* =========================================
   EXPORT HELPERS
========================================= */

function downloadURL(url, filename) {

    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);

    link.click();

    link.remove();
}

function downloadFile(content, filename, type) {

    const blob = new Blob(
        [content],
        { type }
    );

    const url = URL.createObjectURL(blob);

    downloadURL(url, filename);

    setTimeout(() => {
        URL.revokeObjectURL(url);
    }, 1000);
}

/* =========================================
   EXPORT PDB
========================================= */

function exportPDB() {

    if (!state.dockingData?.combined_pdb_content) {

        showToast(
            "Nuk ka strukturë për eksport.",
            "warning"
        );

        return;
    }

    downloadFile(
        state.dockingData.combined_pdb_content,
        `proteinlab_structure_${Date.now()}.pdb`,
        "text/plain"
    );

    showToast(
        "Skedari PDB u eksportua.",
        "success"
    );
}

/* =========================================
   EXPORT IMAGE
========================================= */

function exportImage() {

    const viewer =
        state.currentModal === "dockingModal"
            ? state.dockingViewer
            : state.mainViewer;

    if (!viewer || !state.dockingData) {

        showToast(
            "Nuk ka imazh për eksport.",
            "warning"
        );

        return;
    }

    try {

        downloadURL(
            viewer.pngURI(),
            `proteinlab_docking_${Date.now()}.png`
        );

        showToast(
            "Imazhi PNG u eksportua.",
            "success"
        );

    } catch (error) {

        showToast(
            "Gabim gjatë eksportimit të imazhit.",
            "error"
        );
    }
}

/* =========================================
   EXPORT REPORT
========================================= */

function exportReport() {

    if (!state.dockingData) {

        showToast(
            "Nuk ka të dhëna për raportin.",
            "warning"
        );

        return;
    }

    const analysis =
        state.dockingData.interaction_analysis || {};

    const interactions =
        analysis.potential_interactions || {};

    const protein1 =
        state.proteins[1]?.info || {};

    const protein2 =
        state.proteins[2]?.info || {};

    const report = [
        "PROTEINLAB",
        "MOLECULAR INTERACTION REPORT",
        "======================================",
        "",
        `Data: ${new Date().toLocaleString("sq-AL")}`,
        "",
        "PROTEINA A",
        "--------------------------------------",
        `Emri: ${displayValue(protein1.name)}`,
        `UniProt: ${displayValue(protein1.uniprot_id)}`,
        `Organizmi: ${displayValue(protein1.organism)}`,
        `Gjatësia: ${displayValue(protein1.length)}`,
        "",
        "PROTEINA B",
        "--------------------------------------",
        `Emri: ${displayValue(protein2.name)}`,
        `UniProt: ${displayValue(protein2.uniprot_id)}`,
        `Organizmi: ${displayValue(protein2.organism)}`,
        `Gjatësia: ${displayValue(protein2.length)}`,
        "",
        "REZULTATET E SIMULIMIT",
        "--------------------------------------",
        `Energjia: ${displayValue(analysis.binding_energy)} kcal/mol`,
        `Forca: ${displayValue(analysis.interaction_strength)}`,
        `Sipërfaqja e kontaktit: ${displayValue(analysis.contact_surface_area)}`,
        "",
        "NDËRVEPRIMET POTENCIALE",
        "--------------------------------------",
        `Hidrogjeni: ${displayValue(interactions.hydrogen_bonds)}`,
        `Elektrostatike: ${displayValue(interactions.electrostatic_interactions)}`,
        `Hidrofobike: ${displayValue(interactions.hydrophobic_interactions)}`,
        `Van der Waals: ${displayValue(interactions.van_der_waals)}`,
        "",
        "SHËNIM",
        "--------------------------------------",
        "Rezultatet vijnë nga backend-i i aplikacionit.",
        "Simulimi nuk përbën validim eksperimental.",
        "",
        "Generated by ProteinLab."
    ].join("\n");

    downloadFile(
        report,
        `proteinlab_report_${Date.now()}.txt`,
        "text/plain;charset=utf-8"
    );

    showToast(
        "Raporti u eksportua.",
        "success"
    );
}

/* =========================================
   STATUS NOTIFICATIONS
========================================= */

function showStatus(message, type = "info") {

    const container = $("statusDisplay");

    const icons = {
        success: "✓",
        error: "!",
        warning: "!",
        info: "i"
    };

    clearTimeout(state.statusTimer);

    container.className =
        `status-section ${type}`;

    $("statusMessage").textContent = message;

    $("statusIcon").textContent =
        icons[type] || "i";

    container.hidden = false;

    if (type === "success" || type === "info") {

        state.statusTimer = setTimeout(
            hideStatus,
            7000
        );
    }
}

function hideStatus() {
    $("statusDisplay").hidden = true;
}

/* =========================================
   TOAST NOTIFICATIONS
========================================= */

function showToast(message, type = "info") {

    const container = $("toastContainer");

    while (container.children.length >= 3) {
        container.firstElementChild.remove();
    }

    const toast = createElement(
        "div",
        `toast ${type}`,
        message
    );

    container.appendChild(toast);

    setTimeout(() => {
        toast.remove();
    }, 4500);
}

/* =========================================
   HELP & ABOUT
========================================= */

function showHelp() {
    openModal("helpModal");
}

function showAbout() {

    showStatus(
        "ProteinLab është një platformë për vizualizimin, " +
        "krahasimin dhe simulimin e strukturave molekulare " +
        "me UniProt, AlphaFold dhe 3Dmol.js.",
        "info"
    );

    $("statusDisplay").scrollIntoView({
        behavior: "smooth",
        block: "center"
    });
}

/* =========================================
   CLEANUP
========================================= */

window.addEventListener("pagehide", () => {

    if (state.controller) {
        state.controller.abort();
    }

    clearTimeout(state.resizeTimer);
    clearTimeout(state.statusTimer);

    [
        state.mainViewer,
        state.modalViewer,
        state.dockingViewer
    ].forEach(viewer => {

        if (
            viewer &&
            typeof viewer.stopAnimate === "function"
        ) {
            viewer.stopAnimate();
        }
    });
});

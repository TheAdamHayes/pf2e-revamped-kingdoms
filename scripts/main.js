import {
  RevampedKingdomApp,
  refreshAllKingdomApps,
  openOrFocusKingdomApp,
  commitDecideOp,
  rejectDecideOp,
  kingdomWindow
} from "./kingdom.js";
import { receiveOp } from "./ops.js";
import { openConfig } from "./ui/config-view.js";
import { ensureTurnBaseline } from "./turn-report.js";
import { animateRichText } from "./rich-text.js";
import {
    registerSettings,
    MODULE_ID,
    getDomains,
    setDomains,
    getEvents,
    setEvents,
    getUniversalActions,
    setUniversalActions,
    getFactions,
    setFactions,
    getBuildings,
    setBuildings,
    getTransformations,
    setTransformations,
    getKingdomName,
    setKingdomName,
    getKingdomState,
    setKingdomState,
    getIgnoreGmKwCosts,
    setIgnoreGmKwCosts,
    getFactionTaxes,
    setFactionTaxes,
    getAtWar,
    setAtWar,
    getFestivalCost,
    setFestivalCost,
    getClaimedHexes,
    setClaimedHexes,
    getPlacedBuildings,
    setPlacedBuildings,
    getReconnoiteredHexes,
    setReconnoiteredHexes,
    getActiveEventId,
    setActiveEventId,
    getActiveEventPage,
    setActiveEventPage,
    getBonusActionSlots,
    setBonusActionSlots,
    getQuestlineProgress,
    setQuestlineProgress,
    getResearchNodes,
    getResearchGoal,
    setResearchGoal,
    setResearchNodes,
    getResearchRegions,
    setResearchRegions,
    getResearchPoints,
    setResearchPoints,
    getScatterSettings,
    getDefaultSingleBuildingScale,
    getMemories,
    setMemories,
    getPetitions,
    setPetitions,
    getQueuedEvents,
    setQueuedEvents,
    getKingdomTurn,
    setKingdomTurn,
    getRoads,
    setRoads,
    getHiddenKinds,
    setHiddenKinds,
    getHiddenHexes,
    setHiddenHexes,
    getDecideState,
    setDecideState,
    getResolveState,
    setResolveState
} from "./data.js";
import {
  unlockAllTiles,
  recenterAllDistrictTiles,
  clearHexOverlays,
  clearReconMarkers,
  completeDueTransformations,
  initHoverTooltips,
  registerKingdomControls
} from "./hexes.js";
import { leaveMap, startMapJob } from "./ui/map-view.js";
import { startTutorial } from "./ui/tutorial-part.js";
import { showJoined, showNamed } from "./ui/joined-view.js";

/** Builds the full exportable snapshot of this world's kingdom data —
 *  everything needed to recreate the game state exactly, not just the
 *  GM-authored content (domains/events/buildings/etc, which is all the
 *  older flat getSnapshot() below used to include). Grouped into named
 *  sections rather than one flat object: this is read by GMs re-importing
 *  a save AND, per the person's own stated use case, potentially handed
 *  to an LLM to reason about the kingdom's current state (e.g. "codify
 *  a domain's job") — a self-describing nested shape with a `_meta`
 *  explanation is easier for either reader to orient in than a flat
 *  bag of same-named keys with no structure. */
function buildFullSnapshot() {
    return {
        _meta: {
            format: "pf2e-revamped-kingdoms-backup",
            formatVersion: 2,
            exportedAt: new Date().toISOString(),
            exportedBy: game.user?.name ?? "unknown",
            worldTitle: game.world?.title ?? null,
            note:
                "Full save-state export of this world's PF2e Revamped Kingdoms data — everything needed to restore the kingdom exactly as it was when exported, not just GM-authored content. Re-import via Kingdom Configuration \u2192 Import Backup, or by running an exported backup macro. IDs referenced across sections point at entries elsewhere in this file: a research node's grantsBuildingId/grantsTransformationId points at buildings[]/transformations[] by id; a placed district's buildingId points at buildings[] by id; a transformation's fromBuildingId/toBuildingId both point at buildings[] by id; map.placedBuildings[].key and map.claimedHexes[].key are hex-grid offset keys (\"i,j\"), matched against research.nodes[].x/y which are separate pixel coordinates on the research tree canvas, not hex coordinates."
        },
        kingdom: {
            name: getKingdomName(),
            state: getKingdomState(),
            ignoreGmKwCosts: getIgnoreGmKwCosts(),
            atWar: getAtWar(),
            festivalCost: getFestivalCost(),
            bonusActionSlots: getBonusActionSlots(),
            questlineProgress: getQuestlineProgress(),
            turn: getKingdomTurn(),
            memories: getMemories(),
            decide: getDecideState(),
            resolve: getResolveState()
        },
        leadership: {
            domains: getDomains()
        },
        universalActions: getUniversalActions(),
        events: {
            definitions: getEvents(),
            activeEventId: getActiveEventId(),
            activeEventPage: getActiveEventPage(),
            queued: getQueuedEvents()
        },
        factions: {
            list: getFactions(),
            taxes: getFactionTaxes(),
            petitions: getPetitions()
        },
        buildings: getBuildings(),
        transformations: getTransformations(),
        map: {
            claimedHexes: getClaimedHexes(),
            placedBuildings: getPlacedBuildings(),
            roads: getRoads(),
            hiddenKinds: getHiddenKinds(),
            hiddenHexes: getHiddenHexes(),
            reconnoiteredHexes: getReconnoiteredHexes()
        },
        research: {
            nodes: getResearchNodes(),
            regions: getResearchRegions(),
            points: getResearchPoints(),
            goal: getResearchGoal()
        },
        tilePlacementDefaults: {
            ...getScatterSettings(),
            singleBuildingScale: getDefaultSingleBuildingScale()
        }
    };
}

/** Accepts either the current nested format (see buildFullSnapshot above)
 *  or the older flat format (domains/events/universalActions/factions/
 *  buildings/kingdomName/kingdomState as top-level keys) that earlier
 *  backup macros already out in the wild were built with — so a GM's
 *  existing old backup macro still works after this change instead of
 *  silently restoring nothing. */
async function restoreBackup(snapshot) {
    if (!game.user.isGM) {
        ui.notifications.warn("Only the GM can restore a kingdom backup.");
        return;
    }
    if (!snapshot || typeof snapshot !== "object") {
        ui.notifications.error("That backup data looks invalid.");
        return;
    }

    const isNested = snapshot._meta?.format === "pf2e-revamped-kingdoms-backup";

    if (isNested) {
        const { kingdom, leadership, universalActions, events, factions, buildings, transformations, map, research, tilePlacementDefaults } = snapshot;

        if (kingdom?.name) await setKingdomName(kingdom.name);
        if (kingdom?.state) await setKingdomState(kingdom.state);
        if (typeof kingdom?.ignoreGmKwCosts === "boolean") await setIgnoreGmKwCosts(kingdom.ignoreGmKwCosts);
        if (typeof kingdom?.atWar === "boolean") await setAtWar(kingdom.atWar);
        if (typeof kingdom?.festivalCost === "number") await setFestivalCost(kingdom.festivalCost);
        if (typeof kingdom?.bonusActionSlots === "number") await setBonusActionSlots(kingdom.bonusActionSlots);
        if (kingdom?.questlineProgress) await setQuestlineProgress(kingdom.questlineProgress);
        if (typeof kingdom?.turn === "number") await setKingdomTurn(kingdom.turn);
        // Picks and the Resolve timeline go back together, so a sealed
        // banner never loses the actions it sealed.
        if (kingdom?.decide?.seats && kingdom?.resolve?.entries) {
            await setDecideState(kingdom.decide);
            await setResolveState(kingdom.resolve);
        }
        if (Array.isArray(kingdom?.memories)) await setMemories(kingdom.memories);
        if (Array.isArray(factions?.petitions)) await setPetitions(factions.petitions);
        if (Array.isArray(events?.queued)) await setQueuedEvents(events.queued);

        if (leadership?.domains) await setDomains(leadership.domains);
        if (universalActions) await setUniversalActions(universalActions);
        if (events?.definitions) await setEvents(events.definitions);
        if (events?.activeEventId !== undefined) await setActiveEventId(events.activeEventId);
        if (typeof events?.activeEventPage === "number") await setActiveEventPage(events.activeEventPage);
        if (factions?.list) await setFactions(factions.list);
        if (factions?.taxes) await setFactionTaxes(factions.taxes);
        if (buildings) await setBuildings(buildings);
        if (transformations) await setTransformations(transformations);
        if (map?.claimedHexes) await setClaimedHexes(map.claimedHexes);
        if (map?.placedBuildings) await setPlacedBuildings(map.placedBuildings);
        if (Array.isArray(map?.roads)) await setRoads(map.roads);
        if (Array.isArray(map?.hiddenKinds)) await setHiddenKinds(map.hiddenKinds);
        if (Array.isArray(map?.hiddenHexes)) await setHiddenHexes(map.hiddenHexes);
        if (map?.reconnoiteredHexes) await setReconnoiteredHexes(map.reconnoiteredHexes);
        if (research?.nodes) await setResearchNodes(research.nodes);
        if (research?.regions) await setResearchRegions(research.regions);
        if (research) await setResearchGoal(research.goal);
        if (typeof research?.points === "number") await setResearchPoints(research.points);
        if (tilePlacementDefaults) {
            const { min, max, scale, singleBuildingScale } = tilePlacementDefaults;
            if (typeof min === "number") await game.settings.set(MODULE_ID, "scatterCountMin", min);
            if (typeof max === "number") await game.settings.set(MODULE_ID, "scatterCountMax", max);
            if (typeof scale === "number") await game.settings.set(MODULE_ID, "scatterScale", scale);
            if (typeof singleBuildingScale === "number") await game.settings.set(MODULE_ID, "singleBuildingScale", singleBuildingScale);
        }
    } else {
        // Old flat format — kept working rather than breaking existing
        // backup macros GMs may already have saved from before this
        // export was expanded to cover the full game state.
        if (snapshot.domains) await setDomains(snapshot.domains);
        if (snapshot.events) await setEvents(snapshot.events);
        if (snapshot.universalActions) await setUniversalActions(snapshot.universalActions);
        if (snapshot.factions) await setFactions(snapshot.factions);
        if (snapshot.buildings) await setBuildings(snapshot.buildings);
        if (snapshot.kingdomName) await setKingdomName(snapshot.kingdomName);
        if (snapshot.kingdomState) await setKingdomState(snapshot.kingdomState);
    }

    refreshAllKingdomApps();
    game.socket.emit(`module.${MODULE_ID}`, { action: "refresh" });
    ui.notifications.info("Kingdom data restored from backup.");
}

Hooks.once("init", () => {
    console.log("PF2e Revamped Kingdoms | Initializing custom kingdom ruleset.");

    registerSettings();
    registerKingdomControls();
    Handlebars.registerHelper("eq", (a, b) => a === b);
    Handlebars.registerHelper("gt", (a, b) => a > b);

    // A button under Configure Settings, so opening the app doesn't
    // require a macro. RevampedKingdomApp's own constructor handles
    // sizing itself to the screen regardless of how it's launched.
    game.settings.registerMenu(MODULE_ID, "openKingdomApp", {
        name: "Kingdom Management",
        label: "Open Kingdom Management",
        hint: "Opens the Kingdom Management window.",
        icon: "fas fa-chess-rook",
        type: RevampedKingdomApp,
        restricted: false
    });

    // Opens the Kingdom window, or puts it away again. Everyone can change
    // the key in Configure Controls.
    game.keybindings.register(MODULE_ID, "openKingdom", {
        name: "Open Kingdom Management",
        editable: [{ key: "KeyK", modifiers: ["Shift"] }],
        onDown: () => {
            const app = kingdomWindow();
            const front = app?.rendered && !app.minimized && (!ui.activeWindow || ui.activeWindow === app);
            if (front) app.close();
            else openOrFocusKingdomApp();
            return true;
        }
    });

    // Expose to global scope for easy macro access
    game.modules.get(MODULE_ID).api = {
        // Both bring an already-open window forward instead of
        // making a second copy of it.
        open: () => openOrFocusKingdomApp(),
        openConfig: (section) => openConfig(section),
        openResearchTree: () => (game.user.isGM ? openConfig("research") : openOrFocusKingdomApp().view.setState({ pane: "r" })),
        // Jobs on the map. Used by GM Tools, and kept under their old
        // names for anyone with a macro that calls them.
        startMapJob,
        claimHex: (o) => startMapJob("claim", null, { free: !!o?.ignoreCost }),
        buildDistrict: (o) => startMapJob("build", null, { free: !!o?.ignoreCost }),
        destroyDistrict: () => startMapJob("destroy", null, { free: true }),
        unclaimHex: () => startMapJob("unclaim", null, { free: true }),
        reduceBuildTime: () => startMapJob("expedite"),
        markReconnoitered: () => startMapJob("explore"),
        upgradeBuilding: () => startMapJob("upgrade"),
        moveDistrict: () => startMapJob("move"),
        levelUpStore: () => startMapJob("store"),
        manageBankStorage: () => startMapJob("bank"),
        applyTransformation: () => startMapJob("transform"),
        startTutorial: () => startTutorial(openOrFocusKingdomApp),
        hiddenThings: () => startMapJob("hidden"),
        leaveMap,
        unlockAllTiles,
        recenterAllDistrictTiles,
        clearHexOverlays,
        clearReconMarkers,
        completeDueTransformations,
        restoreBackup,
        // Exposed so an exported backup macro/file-export can pull the full
        // snapshot shape without needing to know the individual setting
        // keys. See buildFullSnapshot() for what's actually in it now —
        // this used to return a small flat object (just the GM-authored
        // content); it's the same function name for compatibility with
        // anything already calling api.getSnapshot(), but the shape
        // returned is the new nested one.
        getSnapshot: buildFullSnapshot,
        // Used by the Health check's system test.
        endTurnForTest: () => RevampedKingdomApp.endTurnForTest()
    };
});

// Wavy and shaky text in chat cards (event results, research unlocks).
Hooks.on("renderChatMessageHTML", (message, html) => animateRichText(html));
Hooks.on("renderChatMessage", (message, html) => animateRichText(html?.[0] ?? html));

Hooks.once("ready", () => {
    // When the GM publishes edits from the Kingdom Configuration app, every
    // client's open Kingdom window(s) refresh automatically — no one needs
    // to reload the page for new domains/events to show up.
    game.socket.on(`module.${MODULE_ID}`, async (payload) => {
        if (payload?.action === "op") {
            // A player pressed something. Only one computer, the active
            // GM's, makes the change, so it can't happen twice.
            if (game.user === game.users.activeGM) await receiveOp(payload.op);
        } else if (payload?.action === "decideOp") {
            if (game.user === game.users.activeGM) await commitDecideOp(payload.op);
        } else if (payload?.action === "decide") {
            refreshAllKingdomApps();
            if (payload.rejected) rejectDecideOp(payload.rejected);
        } else if (payload?.action === "refused") {
            if (payload.user === game.user.id) ui.notifications.warn(payload.why);
        } else if (payload?.action === "news") {
            Hooks.callAll("rkNews", payload.news);
        } else if (payload?.action === "whisper") {
            kingdomWindow()?.view.hearWhisper(payload.whisper);
        } else if (payload?.action === "refresh") {
            refreshAllKingdomApps();
        } else if (payload?.action === "pullToScreen") {
            // Every connected client (GM's own emit doesn't loop back to
            // itself — standard socket broadcast behavior) opens or
            // focuses their OWN Kingdom Management window and jumps to
            // whichever tab the GM was on when they pulled everyone in.
            openOrFocusKingdomApp(payload.tab);
        }
    });

    // A faction moving in is worth stopping for, whatever screen is open.
    Hooks.on("rkNews", (news) => news.type === "join" && showJoined(news.faction));
    Hooks.on("rkNews", (news) => news.type === "named" && showNamed(news.name));
    initHoverTooltips();

    // The end-of-turn report compares against a snapshot taken when the
    // turn started; make sure one exists for the turn we're on.
    if (game.user === game.users.activeGM) ensureTurnBaseline().catch((err) => console.warn("PF2e Revamped Kingdoms | Couldn't record the turn baseline", err));
});

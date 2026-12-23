import { collection, getDocs } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { db, appId, appState } from "./firebase-init.js";

const ADMIN_SYNC_TTL_MS = 60 * 1000;
const ADMIN_SYNC_BATCH_SIZE = 10;

let isFetching = false;
let lastSyncAt = 0;
let accountsCache = { docs: [], byKey: {}, fetchedAt: 0 };

async function getAccountsCached(force = false) {
    const now = Date.now();
    if (!force && accountsCache.docs.length > 0 && (now - accountsCache.fetchedAt) < ADMIN_SYNC_TTL_MS) {
        return accountsCache;
    }
    const snap = await getDocs(collection(db, "artifacts", appId, "public", "data", "accounts"));
    const byKey = {};
    snap.docs.forEach((d) => {
        byKey[d.id] = d.data().email || d.id;
    });
    accountsCache = { docs: snap.docs, byKey, fetchedAt: now };
    return accountsCache;
}

async function runInBatches(items, batchSize, worker) {
    const results = [];
    for (let i = 0; i < items.length; i += batchSize) {
        const batch = items.slice(i, i + batchSize);
        results.push(...await Promise.all(batch.map(worker)));
    }
    return results;
}

export async function refreshAdminTeamsOverview(showToastFlag = false, force = false) {
    if (!appState.isVerifiedAdmin || isFetching) return;

    const now = Date.now();
    if (!force && !showToastFlag && appState.adminAllTeamsCache.length > 0 && (now - lastSyncAt) < ADMIN_SYNC_TTL_MS) {
        window.renderAdminGroupedTeams?.();
        window.renderAdminPlayerSearch?.();
        return;
    }

    isFetching = true;
    try {
        const { docs: accDocs, byKey: emailByKey } = await getAccountsCached(force || showToastFlag);
        const keys = new Set(accDocs.map((d) => d.id));
        appState.registeredAccounts.forEach((a) => keys.add(a.id));
        if (appState.activeAccountKey) keys.add(appState.activeAccountKey);

        const teams = [];
        const players = [];
        const officials = [];

        const batchResults = await runInBatches(Array.from(keys), ADMIN_SYNC_BATCH_SIZE, async (accKey) => {
            try {
                const tSnap = await getDocs(collection(db, "artifacts", appId, "users", accKey, "teams"));
                if (tSnap.empty) return null;

                const [pSnap, oSnap] = await Promise.all([
                    getDocs(collection(db, "artifacts", appId, "users", accKey, "players")),
                    getDocs(collection(db, "artifacts", appId, "users", accKey, "officials"))
                ]);
                return { accKey, tSnap, pSnap, oSnap };
            } catch {
                return null;
            }
        });

        batchResults.forEach((res) => {
            if (!res) return;
            const { accKey, tSnap, pSnap, oSnap } = res;
            const accPlayers = pSnap.docs.map((d) => ({ id: d.id, ...d.data(), _ownerAccountKey: accKey }));
            const accOfficials = oSnap.docs.map((d) => ({ id: d.id, ...d.data(), _ownerAccountKey: accKey }));

            players.push(...accPlayers);
            officials.push(...accOfficials);

            tSnap.docs.forEach((d) => {
                const tData = d.data();
                const teamPlayers = accPlayers.filter((p) => p.teamId === d.id);
                const teamOfficials = accOfficials.filter((o) => o.teamId === d.id);
                teams.push({
                    id: d.id,
                    ...tData,
                    ownerAccountKey: accKey,
                    ownerEmail: tData.ownerEmail || emailByKey[accKey] || accKey,
                    players: teamPlayers,
                    officials: teamOfficials,
                    playerCount: teamPlayers.length,
                    officialCount: teamOfficials.length
                });
            });
        });

        appState.adminAllTeamsCache = teams;
        appState.playersList = players;
        appState.officialsList = officials;
        lastSyncAt = Date.now();

        window.populateCompetitionSelects?.();
        window.populateTeamDropdowns?.();
        window.renderUserTeamsGrid?.();
        window.updateDashboardUI?.();
        window.renderAdminGroupedTeams?.();
        window.renderAdminPlayerSearch?.();
        window.renderAwardsGrid?.();

        if (showToastFlag) {
            window.showToast?.(`Sinkronisasi selesai (${teams.length} tim).`, "success");
        }
    } finally {
        isFetching = false;
    }
}

window.refreshAdminTeamsOverview = refreshAdminTeamsOverview;
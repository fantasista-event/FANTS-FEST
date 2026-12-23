import { ADMIN_EMAIL, publicCol, publicDoc, userCol, userDoc, addDoc, updateDoc, deleteDoc, getDocs, onSnapshot, generateAccountKey } from "./firebase-init.js";

export function subscribePublicBoards(onUpdate) {
    const state = { standings: [], matches: [], highlights: [], publicTeams: [], publicPlayers: [] };
    const emit = () => onUpdate({ ...state });

    const unsubs = [
        onSnapshot(publicCol("standings"), (snap) => {
            state.standings = snap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (Number(b.points) || 0) - (Number(a.points) || 0) || (Number(b.gd) || 0) - (Number(a.gd) || 0));
            emit();
        }),
        onSnapshot(publicCol("matches"), (snap) => {
            state.matches = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            emit();
        }),
        onSnapshot(publicCol("highlights"), (snap) => {
            state.highlights = snap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
            emit();
        }),
        onSnapshot(publicCol("teams_directory"), (snap) => {
            state.publicTeams = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            emit();
        }),
        onSnapshot(publicCol("players_directory"), (snap) => {
            state.publicPlayers = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            emit();
        })
    ];
    return () => unsubs.forEach(u => u && u());
}

export async function syncPublicDirectoriesFromAdmin(teams, players) {
    await Promise.all(teams.map(t => setDoc(publicDoc("teams_directory", `${t.ownerAccountKey}_${t.id}`), {
        teamId: t.id, name: t.name, city: t.city || "", category: t.category || "", logo: t.logo || "", status: t.status || "pending"
    })));
    await Promise.all(players.map(p => setDoc(publicDoc("players_directory", `${p._ownerAccountKey}_${p.id}`), {
        playerId: p.id, teamId: p.teamId || "", teamName: p.teamName || "", name: p.name, number: p.number || "", position: p.position || "", photo: p.photo || "", verified: Boolean(p.verified)
    })));
}

export async function saveStandingManual(payload, id = "") {
    const won = Number(payload.won) || 0;
    const drawn = Number(payload.drawn) || 0;
    const docData = { ...payload, points: won * 3 + drawn, updatedAt: new Date().toISOString() };
    if (id) return updateDoc(publicDoc("standings", id), docData);
    return addDoc(publicCol("standings"), { ...docData, createdAt: new Date().toISOString() });
}

export const deleteStandingManual = (id) => deleteDoc(publicDoc("standings", id));

export async function saveMatchManual(payload, id = "") {
    const docData = { ...payload, updatedAt: new Date().toISOString() };
    if (id) return updateDoc(publicDoc("matches", id), docData);
    return addDoc(publicCol("matches"), { ...docData, createdAt: new Date().toISOString() });
}

export const deleteMatchManual = (id) => deleteDoc(publicDoc("matches", id));

export async function saveHighlightPhoto(payload) {
    return addDoc(publicCol("highlights"), { ...payload, createdAt: new Date().toISOString() });
}

export const deleteHighlightPhoto = (id) => deleteDoc(publicDoc("highlights", id));

export async function fetchAllTeamsAndPlayersAdmin(currentEmail, activeAccountKey) {
    if (String(currentEmail || "").toLowerCase() !== ADMIN_EMAIL) return { teams: [], players: [], officials: [] };
    const accSnap = await getDocs(publicCol("accounts"));
    const keys = new Set(accSnap.docs.map(d => d.id));
    if (activeAccountKey) keys.add(activeAccountKey);

    const teams = [];
    const players = [];
    const officials = [];

    await Promise.all(Array.from(keys).map(async (accKey) => {
        try {
            const [tSnap, pSnap, oSnap] = await Promise.all([
                getDocs(userCol(accKey, "teams")),
                getDocs(userCol(accKey, "players")),
                getDocs(userCol(accKey, "officials"))
            ]);
            pSnap.docs.forEach(d => players.push({ id: d.id, ...d.data(), _ownerAccountKey: accKey }));
            oSnap.docs.forEach(d => officials.push({ id: d.id, ...d.data(), _ownerAccountKey: accKey }));
            tSnap.docs.forEach(d => teams.push({ id: d.id, ...d.data(), ownerAccountKey: accKey }));
        } catch {}
    }));

    return { teams, players, officials };
}

export const setAccountApprovalAdmin = (accKey, status) => updateDoc(publicDoc("accounts", accKey), { status, approvedAt: status === "approved" ? new Date().toISOString() : null });
export const verifyTeamAdmin = (accKey, teamId, status) => updateDoc(userDoc(accKey, "teams", teamId), { status });
export { generateAccountKey };

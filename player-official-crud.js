import { userCol, userDoc, addDoc, updateDoc, deleteDoc, onSnapshot } from "./firebase-init.js";

export function subscribeUserRoster(accKey, onPlayers, onOfficials) {
    const u1 = onSnapshot(userCol(accKey, "players"), (snap) => onPlayers(snap.docs.map(d => ({ id: d.id, ...d.data(), _ownerAccountKey: accKey }))));
    const u2 = onSnapshot(userCol(accKey, "officials"), (snap) => onOfficials(snap.docs.map(d => ({ id: d.id, ...d.data(), _ownerAccountKey: accKey }))));
    return () => { u1(); u2(); };
}

export async function savePlayerRecord(accKey, payload, playerId = "") {
    const data = { ...payload, updatedAt: new Date().toISOString() };
    if (playerId) return updateDoc(userDoc(accKey, "players", playerId), data);
    return addDoc(userCol(accKey, "players"), { ...data, verified: false, createdAt: new Date().toISOString() });
}

export const removePlayerRecord = (accKey, playerId) => deleteDoc(userDoc(accKey, "players", playerId));

import { userCol, userDoc, addDoc, updateDoc, deleteDoc, onSnapshot } from "./firebase-init.js";

export function subscribeUserTeams(accKey, onChange) {
    return onSnapshot(userCol(accKey, "teams"), (snap) => {
        onChange(snap.docs.map(d => ({ id: d.id, ...d.data(), _accKey: accKey })));
    });
}

export async function saveTeamProfile(accKey, email, payload, teamId = "") {
    const data = { ...payload, ownerEmail: email, ownerAccountKey: accKey, updatedAt: new Date().toISOString() };
    if (teamId) {
        await updateDoc(userDoc(accKey, "teams", teamId), data);
        return teamId;
    }
    const ref = await addDoc(userCol(accKey, "teams"), { ...data, status: "pending", createdAt: new Date().toISOString() });
    return ref.id;
}

export const removeTeamProfile = (accKey, teamId) => deleteDoc(userDoc(accKey, "teams", teamId));

import {
    collection,
    doc,
    addDoc,
    updateDoc,
    deleteDoc
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { db, appId, appState } from "./firebase-init.js";

const SPORT_POSITIONS = {
    "Sepak Bola": [
        { value: "GK", label: "GK - Penjaga Gawang" },
        { value: "DF", label: "DF - Pemain Bertahan" },
        { value: "MF", label: "MF - Gelandang" },
        { value: "FW", label: "FW - Penyerang" }
    ],
    "Futsal": [
        { value: "Kiper (Futsal)", label: "Kiper (Penjaga Gawang Futsal)" },
        { value: "Anchor", label: "Anchor (Pemain Bertahan)" },
        { value: "Flank", label: "Flank (Pemain Sayap)" },
        { value: "Pivot", label: "Pivot (Penyerang Depan)" }
    ]
};

function findPlayerById(id) {
    return (
        appState.playersList.find((p) => p.id === id) ||
        window.activeAdminInspectTeam?.players?.find((p) => p.id === id) ||
        null
    );
}

function findOfficialById(id) {
    return (
        appState.officialsList.find((o) => o.id === id) ||
        window.activeAdminInspectTeam?.officials?.find((o) => o.id === id) ||
        null
    );
}

function getTeamsSource() {
    return appState.isVerifiedAdmin ? appState.adminAllTeamsCache : appState.userTeams;
}

async function syncAdminDetailIfOpen() {
    if (!appState.isVerifiedAdmin) return;
    await window.refreshAdminTeamsOverview?.(false, true);
    const active = window.activeAdminInspectTeam;
    if (active) {
        window.openAdminTeamDetailModal?.(active.ownerAccountKey, active.id);
    }
}

export function initPlayerOfficialCrud() {
    window.updatePlayerPositionOptions = function(selectedPos = null) {
        const sportEl = document.getElementById("player-sport-type");
        const posEl = document.getElementById("player-position");
        if (!sportEl || !posEl) return;
        const opts = SPORT_POSITIONS[sportEl.value] || SPORT_POSITIONS["Sepak Bola"];
        posEl.innerHTML = opts.map((o) => `<option value="${o.value}">${o.label}</option>`).join("");
        if (selectedPos && opts.some((o) => o.value === selectedPos)) {
            posEl.value = selectedPos;
        }
    };

    window.openPlayerModal = function(playerId = null, targetAccKey = null) {
        const teamsSource = getTeamsSource();
        if (teamsSource.length === 0) {
            window.showToast?.("Silakan daftarkan profil tim terlebih dahulu.", "warning");
            return;
        }
        window.populateTeamDropdowns?.();

        const form = document.getElementById("form-player");
        form?.reset();
        document.getElementById("player-id").value = "";
        document.getElementById("player-target-acc-key").value = targetAccKey || appState.activeAccountKey || "";
        document.getElementById("player-photo").value = "";
        document.getElementById("player-doc").value = "";
        document.getElementById("player-akte-kk").value = "";
        document.getElementById("player-photo-preview").src = "https://placehold.co/80x80/e2e8f0/475569?text=FOTO";
        document.getElementById("player-doc-preview").src = "https://placehold.co/80x80/f1f5f9/64748b?text=DOK";
        document.getElementById("player-akte-kk-preview").src = "https://placehold.co/80x80/fef3c7/92400e?text=AKTE/KK";
        document.getElementById("player-sport-type").value = "Sepak Bola";
        window.updatePlayerPositionOptions();

        const teamSelect = document.getElementById("player-team-id");
        if (teamSelect) teamSelect.value = appState.activeTeamId || teamsSource[0].id;

        if (playerId) {
            const p = findPlayerById(playerId);
            if (!p) return;
            if (!appState.isVerifiedAdmin && p.verified) {
                window.showToast?.("Pemain yang sudah terverifikasi Admin tidak dapat diedit.", "error");
                return;
            }
            document.getElementById("player-modal-title").textContent = "Edit Data Pemain";
            document.getElementById("player-id").value = p.id;
            document.getElementById("player-target-acc-key").value = p._ownerAccountKey || targetAccKey || appState.activeAccountKey || "";
            if (teamSelect) teamSelect.value = p.teamId || "";
            document.getElementById("player-name").value = p.name || "";
            document.getElementById("player-number").value = p.number || "";

            const isFutsal = ["Kiper (Futsal)", "Anchor", "Flank", "Pivot"].includes(p.position);
            const sport = p.sportType || (isFutsal ? "Futsal" : "Sepak Bola");
            document.getElementById("player-sport-type").value = sport;
            window.updatePlayerPositionOptions(p.position);

            document.getElementById("player-dob").value = p.dob || "";
            document.getElementById("player-nik").value = p.nik || "";
            document.getElementById("player-physique").value = p.physique || "";
            document.getElementById("player-photo").value = p.photo || "";
            document.getElementById("player-doc").value = p.doc || "";
            document.getElementById("player-akte-kk").value = p.akteKk || "";
            if (p.photo) document.getElementById("player-photo-preview").src = p.photo;
            if (p.doc) document.getElementById("player-doc-preview").src = p.doc;
            if (p.akteKk) document.getElementById("player-akte-kk-preview").src = p.akteKk;
        } else {
            document.getElementById("player-modal-title").textContent = "Tambah Pemain Baru";
        }

        document.getElementById("player-modal")?.classList.remove("hidden");
    };

    window.closePlayerModal = function() {
        document.getElementById("player-modal")?.classList.add("hidden");
    };

    const playerForm = document.getElementById("form-player");
    playerForm?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const playerId = document.getElementById("player-id").value.trim();
        const targetAcc = document.getElementById("player-target-acc-key").value || appState.activeAccountKey;
        const teamId = document.getElementById("player-team-id").value;
        const team = getTeamsSource().find((t) => t.id === teamId);

        if (!targetAcc) return window.showToast?.("Sesi akun belum siap.", "error");
        if (!appState.isVerifiedAdmin && playerId && findPlayerById(playerId)?.verified) {
            return window.showToast?.("Pemain yang sudah terverifikasi Admin tidak dapat diubah.", "error");
        }

        const photo = document.getElementById("player-photo").value.trim();
        const docImg = document.getElementById("player-doc").value.trim();
        if (!photo) return window.showToast?.("Foto pemain wajib diunggah.", "error");
        if (!docImg) return window.showToast?.("Dokumen identitas wajib diunggah.", "error");

        const payload = {
            teamId,
            teamName: team?.name || "",
            name: document.getElementById("player-name").value.trim(),
            number: document.getElementById("player-number").value.trim(),
            sportType: document.getElementById("player-sport-type").value,
            position: document.getElementById("player-position").value,
            dob: document.getElementById("player-dob").value,
            nik: document.getElementById("player-nik").value.trim(),
            physique: document.getElementById("player-physique").value.trim(),
            photo,
            doc: docImg,
            akteKk: document.getElementById("player-akte-kk").value.trim(),
            updatedAt: new Date().toISOString()
        };

        const colRef = collection(db, "artifacts", appId, "users", targetAcc, "players");
        try {
            if (playerId) {
                await updateDoc(doc(colRef, playerId), payload);
                window.showToast?.("Biodata pemain diperbarui.", "success");
            } else {
                payload.verified = false;
                payload.createdAt = new Date().toISOString();
                await addDoc(colRef, payload);
                window.showToast?.("Pemain baru ditambahkan.", "success");
            }
            window.closePlayerModal();
            await syncAdminDetailIfOpen();
        } catch (err) {
            console.error("Save player error:", err);
            window.showToast?.("Gagal menyimpan data pemain.", "error");
        }
    });

    window.deletePlayer = async function(playerId, targetAcc = null) {
        const acc = targetAcc || appState.activeAccountKey;
        if (!acc) return;
        if (!appState.isVerifiedAdmin && findPlayerById(playerId)?.verified) {
            return window.showToast?.("Pemain yang sudah terverifikasi Admin tidak dapat dihapus.", "error");
        }
        const ok = await window.showConfirm?.("Hapus Pemain", "Yakin ingin menghapus data pemain ini?");
        if (!ok) return;
        try {
            await deleteDoc(doc(db, "artifacts", appId, "users", acc, "players", playerId));
            window.showToast?.("Pemain dihapus.", "success");
            await syncAdminDetailIfOpen();
        } catch (err) {
            console.error("Delete player error:", err);
            window.showToast?.("Gagal menghapus pemain.", "error");
        }
    };

    window.openOfficialModal = function(offId = null, targetAccKey = null, targetTeamId = null) {
        if (appState.userTeams.length === 0 && !appState.isVerifiedAdmin) {
            window.showToast?.("Silakan simpan profil tim terlebih dahulu.", "warning");
            return;
        }
        const form = document.getElementById("form-official");
        form?.reset();
        document.getElementById("official-id").value = "";
        document.getElementById("official-target-acc-key").value = targetAccKey || appState.activeAccountKey || "";
        document.getElementById("official-target-team-id").value = targetTeamId || appState.activeTeamId || "";
        document.getElementById("official-photo").value = "";
        document.getElementById("official-photo-preview").src = "https://placehold.co/80x80/fef3c7/92400e?text=FOTO";

        if (offId) {
            const off = findOfficialById(offId);
            if (!off) return;
            if (!appState.isVerifiedAdmin && off.verified) {
                window.showToast?.("Official yang sudah terverifikasi Admin tidak dapat diedit.", "error");
                return;
            }
            document.getElementById("official-modal-title").textContent = "Edit Data Official";
            document.getElementById("official-id").value = off.id;
            document.getElementById("official-target-acc-key").value = off._ownerAccountKey || targetAccKey || appState.activeAccountKey || "";
            document.getElementById("official-target-team-id").value = off.teamId || targetTeamId || appState.activeTeamId || "";
            document.getElementById("official-name").value = off.name || "";
            document.getElementById("official-role").value = off.role || "Pelatih Kepala";
            document.getElementById("official-license").value = off.license || "";
            document.getElementById("official-phone").value = off.phone || "";
            document.getElementById("official-photo").value = off.photo || "";
            if (off.photo) document.getElementById("official-photo-preview").src = off.photo;
        } else {
            document.getElementById("official-modal-title").textContent = "Tambah Official Tim";
        }

        document.getElementById("official-modal")?.classList.remove("hidden");
    };

    window.closeOfficialModal = function() {
        document.getElementById("official-modal")?.classList.add("hidden");
    };

    const officialForm = document.getElementById("form-official");
    officialForm?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const offId = document.getElementById("official-id").value.trim();
        const targetAcc = document.getElementById("official-target-acc-key").value || appState.activeAccountKey;
        const targetTeamId = document.getElementById("official-target-team-id").value || appState.activeTeamId;
        const team = getTeamsSource().find((t) => t.id === targetTeamId) || getTeamsSource()[0];

        if (!targetAcc) return window.showToast?.("Sesi akun belum siap.", "error");
        if (!appState.isVerifiedAdmin && offId && findOfficialById(offId)?.verified) {
            return window.showToast?.("Official yang sudah terverifikasi Admin tidak dapat diubah.", "error");
        }

        const payload = {
            name: document.getElementById("official-name").value.trim(),
            role: document.getElementById("official-role").value,
            license: document.getElementById("official-license").value.trim(),
            phone: document.getElementById("official-phone").value.trim(),
            photo: document.getElementById("official-photo").value || "",
            teamId: team?.id || "",
            teamName: team?.name || "",
            updatedAt: new Date().toISOString()
        };

        const colRef = collection(db, "artifacts", appId, "users", targetAcc, "officials");
        try {
            if (offId) {
                await updateDoc(doc(colRef, offId), payload);
                window.showToast?.("Data official diperbarui.", "success");
            } else {
                payload.verified = false;
                payload.createdAt = new Date().toISOString();
                await addDoc(colRef, payload);
                window.showToast?.("Official ditambahkan.", "success");
            }
            window.closeOfficialModal();
            await syncAdminDetailIfOpen();
        } catch (err) {
            console.error("Save official error:", err);
            window.showToast?.("Gagal menyimpan data official.", "error");
        }
    });

    window.deleteOfficial = async function(offId, targetAcc = null) {
        const acc = targetAcc || appState.activeAccountKey;
        if (!acc) return;
        if (!appState.isVerifiedAdmin && findOfficialById(offId)?.verified) {
            return window.showToast?.("Official yang sudah terverifikasi Admin tidak dapat dihapus.", "error");
        }
        const ok = await window.showConfirm?.("Hapus Official", "Yakin ingin menghapus data official ini?");
        if (!ok) return;
        try {
            await deleteDoc(doc(db, "artifacts", appId, "users", acc, "officials", offId));
            window.showToast?.("Data official dihapus.", "success");
            await syncAdminDetailIfOpen();
        } catch (err) {
            console.error("Delete official error:", err);
            window.showToast?.("Gagal menghapus official.", "error");
        }
    };
}

initPlayerOfficialCrud();
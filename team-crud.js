import {
    collection,
    doc,
    addDoc,
    updateDoc,
    deleteDoc
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { db, appId, appState } from "./firebase-init.js";

function isGenericDefaultCategory(nameStr) {
    return /^kategori\s+(u-?\d+|umum|senior|junior)$/i.test(String(nameStr || "").trim());
}

export function syncActiveTeamState(teamId = null) {
    const targetId = teamId || appState.activeTeamId;
    const found = appState.userTeams.find((t) => t.id === targetId) || appState.userTeams[0] || null;

    if (!found) {
        appState.activeTeamId = null;
        window.teamData = {
            name: "",
            alias: "",
            city: "",
            category: "",
            manager: "",
            managerWa: "",
            logo: "",
            address: ""
        };
        return null;
    }

    appState.activeTeamId = found.id;
    window.teamData = { ...found };
    return found;
}

export function fillTeamFormSafely(team) {
    const form = document.getElementById("form-team");
    if (!form || !team) return;

    document.getElementById("team-id").value = team.id || "";
    document.getElementById("team-name").value = team.name || "";
    document.getElementById("team-alias").value = team.alias || "";
    document.getElementById("team-city").value = team.city || "";

    const catSelect = document.getElementById("team-category");
    if (catSelect) {
        if (team.category && !isGenericDefaultCategory(team.category)) {
            const exists = Array.from(catSelect.options).some((o) => o.value === team.category);
            if (!exists) {
                const opt = document.createElement("option");
                opt.value = team.category;
                opt.textContent = team.category;
                catSelect.appendChild(opt);
            }
            catSelect.value = team.category;
        } else {
            catSelect.value = "";
        }
    }

    document.getElementById("team-manager").value = team.manager || "";
    document.getElementById("team-manager-wa").value = team.managerWa || "";
    document.getElementById("team-address").value = team.address || "";
    document.getElementById("team-logo").value = team.logo || "";

    const preview = document.getElementById("team-logo-preview");
    if (preview) {
        preview.src = team.logo || "https://placehold.co/80x80/f8fafc/64748b?text=LOGO";
    }

    const isLocked = !appState.isVerifiedAdmin && team.status === "verified";
    const badge = document.getElementById("editing-team-badge");
    if (badge) {
        badge.classList.remove("hidden");
        badge.textContent = isLocked ? "Terverifikasi Admin (Terkunci)" : "Mode Edit Tim";
        badge.className = isLocked
            ? "px-2.5 py-1 bg-emerald-100 text-emerald-800 text-xs font-bold rounded-lg"
            : "px-2.5 py-1 bg-amber-100 text-amber-800 text-xs font-bold rounded-lg";
    }

    form.querySelectorAll("input:not([type='hidden']), select").forEach((el) => {
        el.disabled = isLocked;
    });

    const submitBtn = form.querySelector("button[type='submit']");
    if (submitBtn) {
        submitBtn.disabled = isLocked;
        submitBtn.classList.toggle("opacity-50", isLocked);
        submitBtn.classList.toggle("cursor-not-allowed", isLocked);
    }
}

export function initTeamCrud() {
    const form = document.getElementById("form-team");
    if (!form) return;

    form.addEventListener("submit", async (e) => {
        e.preventDefault();

        if (appState.isVerifiedAdmin) {
            window.showToast?.("Akun Admin tidak menambahkan tim baru di form ini.", "warning");
            return;
        }
        if (!appState.activeAccountKey || !appState.currentUser) {
            window.showToast?.("Sesi login belum siap. Silakan muat ulang halaman.", "error");
            return;
        }

        const teamId = document.getElementById("team-id").value.trim();
        const category = document.getElementById("team-category").value.trim();
        const logo = document.getElementById("team-logo").value.trim();
        const managerWa = document.getElementById("team-manager-wa").value.trim();

        if (!category) return window.showToast?.("Harap pilih kompetisi resmi dari Admin.", "warning");
        if (!logo) return window.showToast?.("Logo tim wajib diunggah sebelum menyimpan.", "error");
        if (!managerWa) return window.showToast?.("Nomor WhatsApp manajer tim wajib diisi.", "error");

        if (teamId) {
            const existing = appState.userTeams.find((t) => t.id === teamId);
            if (existing && existing.status === "verified") {
                return window.showToast?.("Tim yang sudah terverifikasi Admin tidak dapat diubah.", "error");
            }
        }

        const payload = {
            name: document.getElementById("team-name").value.trim(),
            alias: document.getElementById("team-alias").value.trim(),
            city: document.getElementById("team-city").value.trim(),
            category,
            manager: document.getElementById("team-manager").value.trim(),
            managerWa,
            address: document.getElementById("team-address").value.trim(),
            logo,
            ownerEmail: appState.currentUser.email.trim().toLowerCase(),
            ownerAccountKey: appState.activeAccountKey,
            updatedAt: new Date().toISOString()
        };

        const teamsCol = collection(db, "artifacts", appId, "users", appState.activeAccountKey, "teams");

        try {
            if (teamId) {
                await updateDoc(doc(teamsCol, teamId), payload);
                appState.userTeams = appState.userTeams.map((t) =>
                    t.id === teamId ? { ...t, ...payload, id: teamId, _accKey: appState.activeAccountKey } : t
                );
                syncActiveTeamState(teamId);
                window.showToast?.("Data profil tim berhasil diperbarui.", "success");
            } else {
                payload.status = "pending";
                payload.createdAt = new Date().toISOString();
                const ref = await addDoc(teamsCol, payload);
                const newTeam = { id: ref.id, ...payload, _accKey: appState.activeAccountKey };
                appState.userTeams = [newTeam, ...appState.userTeams.filter((t) => t.id !== ref.id)];
                syncActiveTeamState(ref.id);
                fillTeamFormSafely(newTeam);
                window.showToast?.("Tim baru berhasil ditambahkan.", "success");
            }

            window.renderUserTeamsGrid?.();
            window.populateTeamDropdowns?.();
            window.updateDashboardUI?.();
            window.renderDspSelectionLists?.();
            window.renderPengesahan?.();
        } catch (err) {
            console.error("Save team error:", err);
            window.showToast?.("Gagal menyimpan data tim.", "error");
        }
    });

    window.selectActiveTeam = function(teamId) {
        const team = syncActiveTeamState(teamId);
        if (!team) return;
        if (!appState.isVerifiedAdmin) fillTeamFormSafely(team);
        window.renderUserTeamsGrid?.();
        window.updateDashboardUI?.();
        window.renderOfficials?.();
        window.renderPlayers?.();
    };

    window.deleteTeam = async function(teamId) {
        if (!appState.activeAccountKey) return;
        const existing = appState.userTeams.find((t) => t.id === teamId);
        if (!appState.isVerifiedAdmin && existing?.status === "verified") {
            return window.showToast?.("Tim yang sudah terverifikasi Admin tidak dapat dihapus.", "error");
        }

        const ok = await window.showConfirm?.("Hapus Tim", "Yakin ingin menghapus tim ini?");
        if (!ok) return;

        try {
            await deleteDoc(doc(db, "artifacts", appId, "users", appState.activeAccountKey, "teams", teamId));
            appState.userTeams = appState.userTeams.filter((t) => t.id !== teamId);
            const nextTeam = syncActiveTeamState(null);
            if (nextTeam && !appState.isVerifiedAdmin) {
                fillTeamFormSafely(nextTeam);
            } else if (!appState.isVerifiedAdmin) {
                window.prepareNewTeamForm?.();
            }
            window.renderUserTeamsGrid?.();
            window.populateTeamDropdowns?.();
            window.updateDashboardUI?.();
            window.showToast?.("Tim berhasil dihapus.", "success");
        } catch (err) {
            console.error("Delete team error:", err);
            window.showToast?.("Gagal menghapus tim.", "error");
        }
    };
}

initTeamCrud();
import {
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signOut
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
    doc,
    setDoc,
    getDoc,
    collection,
    onSnapshot
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import {
    auth,
    db,
    appId,
    appState,
    ADMIN_EMAIL,
    generateAccountKey,
    initAuthGuard
} from "./firebase-init.js";

let authMode = "login";
let unsubTeams = null;
let unsubPlayers = null;
let unsubOfficials = null;
let unsubCompetitions = null;
let unsubAwards = null;
let competitionsList = [];
let awardsList = [];

const BRAND_LOGO_SVG =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 200'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0%25' y1='0%25' x2='100%25' y2='100%25'%3E%3Cstop offset='0%25' stop-color='%23fde047'/%3E%3Cstop offset='50%25' stop-color='%23f59e0b'/%3E%3Cstop offset='100%25' stop-color='%23b45309'/%3E%3C/linearGradient%3E%3C/defs%3E%3Ccircle cx='100' cy='100' r='96' fill='%23111315' stroke='url(%23g)' stroke-width='8'/%3E%3Ccircle cx='49' cy='56' r='11' fill='url(%23g)'/%3E%3Cpath d='M36 74 C29 82 26 94 25 101 C28 104 34 101 37 94 C39 87 40 80 36 74 Z' fill='url(%23g)'/%3E%3Cpath d='M43 69 C53 60 76 57 115 55 C120 55 120 62 115 63 L76 68 L76 88 L166 86 C172 86 172 94 166 95 L88 106 L138 167 C142 172 136 177 131 173 L66 112 C45 103 36 86 43 69 Z' fill='url(%23g)'/%3E%3Ccircle cx='145' cy='61' r='12' fill='none' stroke='url(%23g)' stroke-width='2.5'/%3E%3Cpolygon points='145,55 150,59 148,65 142,65 140,59' fill='url(%23g)'/%3E%3C/svg%3E";

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function applyBrandLogos() {
    document.querySelectorAll("img[data-brand-logo]").forEach((img) => {
        if (img.id === "dash-team-logo" && window.teamData?.logo) return;
        img.src = BRAND_LOGO_SVG;
    });
}

window.showToast = function(message, type = "info") {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const colors = {
        success: "bg-emerald-600 text-white",
        error: "bg-red-600 text-white",
        warning: "bg-amber-500 text-slate-900",
        info: "bg-slate-900 text-white"
    };
    const el = document.createElement("div");
    el.className = `pointer-events-auto px-4 py-3 rounded-xl shadow-lg text-xs font-semibold transition ${colors[type] || colors.info}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3500);
};

window.showConfirm = function(title, message) {
    return new Promise((resolve) => {
        const modal = document.getElementById("confirm-modal");
        const titleEl = document.getElementById("confirm-title");
        const msgEl = document.getElementById("confirm-message");
        const okBtn = document.getElementById("confirm-ok");
        const cancelBtn = document.getElementById("confirm-cancel");
        if (!modal || !okBtn || !cancelBtn) return resolve(window.confirm(message));

        titleEl.textContent = title || "Konfirmasi";
        msgEl.textContent = message || "Apakah Anda yakin?";
        modal.classList.remove("hidden");

        const cleanup = (result) => {
            modal.classList.add("hidden");
            okBtn.onclick = null;
            cancelBtn.onclick = null;
            resolve(result);
        };
        okBtn.onclick = () => cleanup(true);
        cancelBtn.onclick = () => cleanup(false);
    });
};

window.switchAuthTab = function(mode) {
    authMode = mode;
    const tabLogin = document.getElementById("tab-login");
    const tabReg = document.getElementById("tab-register");
    const btn = document.getElementById("auth-submit-btn");
    if (mode === "login") {
        tabLogin.className = "flex-1 py-2.5 text-sm font-semibold rounded-lg bg-white text-emerald-700 shadow-sm";
        tabReg.className = "flex-1 py-2.5 text-sm font-semibold rounded-lg text-slate-500";
        btn.textContent = "Masuk ke Sistem";
    } else {
        tabReg.className = "flex-1 py-2.5 text-sm font-semibold rounded-lg bg-white text-emerald-700 shadow-sm";
        tabLogin.className = "flex-1 py-2.5 text-sm font-semibold rounded-lg text-slate-500";
        btn.textContent = "Daftar Akun Baru";
    }
};

document.getElementById("auth-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("auth-email").value.trim().toLowerCase();
    const password = document.getElementById("auth-password").value;
    const btn = document.getElementById("auth-submit-btn");
    btn.disabled = true;

    try {
        if (authMode === "login") {
            await signInWithEmailAndPassword(auth, email, password);
        } else {
            const cred = await createUserWithEmailAndPassword(auth, email, password);
            const accKey = generateAccountKey(email);
            const isAdmin = email === ADMIN_EMAIL;
            await setDoc(doc(db, "artifacts", appId, "public", "data", "accounts", accKey), {
                email,
                uid: cred.user.uid,
                role: isAdmin ? "admin" : "manager",
                status: isAdmin ? "approved" : "pending",
                createdAt: new Date().toISOString()
            }, { merge: true });
            window.showToast(
                isAdmin ? "Akun Super Admin siap." : "Pendaftaran berhasil. Tunggu persetujuan Super Admin.",
                "success"
            );
        }
    } catch (err) {
        console.error("Auth error:", err);
        window.showToast(err.message || "Gagal memproses autentikasi.", "error");
    } finally {
        btn.disabled = false;
    }
});

window.handleLogout = async function() {
    try {
        await signOut(auth);
        window.showToast("Berhasil keluar akun.", "info");
    } catch (err) {
        console.error(err);
    }
};

window.navigate = function(secName) {
    const sections = ["dashboard", "tim", "pemain", "dsp", "idcard", "pengesahan", "penghargaan", "admin"];
    sections.forEach((s) => {
        document.getElementById(`sec-${s}`)?.classList.toggle("hidden", s !== secName);
        const nav = document.getElementById(`nav-${s}`);
        if (!nav || s === "admin") return;
        nav.className = s === secName
            ? "nav-item w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-semibold bg-emerald-50 text-emerald-700"
            : "nav-item w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100";
    });

    if (secName === "admin") window.refreshAdminTeamsOverview?.(false, false);
    if (secName === "dsp") {
        window.renderDspSelectionLists?.();
        window.renderDspDocument?.();
    }
    if (secName === "idcard") window.renderIdCards?.();
    if (secName === "pengesahan") window.renderPengesahan?.();
    if (secName === "penghargaan") window.renderAwardsGrid?.();

    const sidebar = document.getElementById("sidebar");
    if (sidebar && !sidebar.classList.contains("-translate-x-full") && window.innerWidth < 768) {
        window.toggleMobileMenu?.();
    }
    if (window.lucide) window.lucide.createIcons();
};

window.handleImageUpload = function(inputEl, targetInputId, previewImgId) {
    const file = inputEl?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
            const maxDim = 900;
            let { width, height } = img;
            if (width > maxDim || height > maxDim) {
                const ratio = Math.min(maxDim / width, maxDim / height);
                width = Math.round(width * ratio);
                height = Math.round(height * ratio);
            }
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            canvas.getContext("2d").drawImage(img, 0, 0, width, height);
            const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
            const hidden = document.getElementById(targetInputId);
            const preview = document.getElementById(previewImgId);
            if (hidden) hidden.value = dataUrl;
            if (preview) preview.src = dataUrl;
        };
        img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
};

window.prepareNewTeamForm = function() {
    const form = document.getElementById("form-team");
    if (!form) return;
    form.reset();
    document.getElementById("team-id").value = "";
    document.getElementById("team-logo").value = "";
    document.getElementById("team-logo-preview").src = "https://placehold.co/80x80/f8fafc/64748b?text=LOGO";
    document.getElementById("editing-team-badge")?.classList.add("hidden");
    form.querySelectorAll("input:not([type='hidden']), select, button[type='submit']").forEach((el) => {
        el.disabled = false;
        el.classList.remove("opacity-50", "cursor-not-allowed");
    });
};

window.populateCompetitionSelects = function() {
    const sel = document.getElementById("team-category");
    if (!sel) return;
    const current = sel.value;
    sel.innerHTML = `<option value="">-- Pilih Kompetisi Resmi --</option>` +
        competitionsList.map((c) => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join("");
    if (current) sel.value = current;
};

window.populateTeamDropdowns = function() {
    const teams = appState.isVerifiedAdmin ? appState.adminAllTeamsCache : appState.userTeams;
    const opts = teams.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)} (${escapeHtml(t.category || "-")})</option>`).join("");

    ["player-team-id", "dsp-team-select", "pengesahan-team-select"].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        const prev = el.value;
        el.innerHTML = opts || `<option value="">Belum ada tim</option>`;
        if (prev && teams.some((t) => t.id === prev)) el.value = prev;
        else if (appState.activeTeamId) el.value = appState.activeTeamId;
    });

    ["filter-player-team", "idcard-team-select"].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        const prev = el.value;
        el.innerHTML = `<option value="ALL">Semua Tim Terdaftar</option>` + opts;
        if (prev) el.value = prev;
    });
};

window.renderUserTeamsGrid = function() {
    const grid = document.getElementById("user-teams-grid");
    const countEl = document.getElementById("user-teams-count");
    const teams = appState.isVerifiedAdmin ? appState.adminAllTeamsCache : appState.userTeams;
    if (countEl) countEl.textContent = String(teams.length);
    if (!grid) return;

    if (teams.length === 0) {
        grid.innerHTML = `<p class="text-xs text-slate-400 col-span-full">Belum ada tim terdaftar.</p>`;
        return;
    }

    grid.innerHTML = teams.map((t) => {
        const active = t.id === appState.activeTeamId;
        const verified = t.status === "verified";
        return `
            <div onclick="selectActiveTeam('${escapeHtml(t.id)}')" class="cursor-pointer p-4 rounded-2xl border ${active ? "border-emerald-500 bg-emerald-50/40" : "border-slate-200 bg-white"} flex items-center justify-between gap-3">
                <div class="flex items-center gap-3 min-w-0">
                    <img src="${t.logo || BRAND_LOGO_SVG}" class="w-10 h-10 object-contain rounded-lg shrink-0">
                    <div class="min-w-0">
                        <p class="text-sm font-bold text-slate-900 truncate">${escapeHtml(t.name)}</p>
                        <p class="text-[11px] text-slate-500 truncate">${escapeHtml(t.category || "-")} • ${escapeHtml(t.city || "-")}</p>
                    </div>
                </div>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${verified ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}">
                    ${verified ? "Verified" : "Pending"}
                </span>
            </div>
        `;
    }).join("");
};

window.updateDashboardUI = function() {
    const teams = appState.isVerifiedAdmin ? appState.adminAllTeamsCache : appState.userTeams;
    const active = teams.find((t) => t.id === appState.activeTeamId) || teams[0] || null;
    const players = active ? appState.playersList.filter((p) => p.teamId === active.id) : appState.playersList;
    const officials = active ? appState.officialsList.filter((o) => o.teamId === active.id) : appState.officialsList;

    document.getElementById("dash-team-name").textContent = active ? active.name : (appState.isVerifiedAdmin ? "Panel Super Admin" : "Dashboard Tim");
    document.getElementById("dash-team-category").textContent = active?.category || "FANTASISTA EVENT";
    document.getElementById("dash-team-city").textContent = active?.city || "Kelola tim, pemain, dan official";
    const dashLogo = document.getElementById("dash-team-logo");
    if (dashLogo) dashLogo.src = active?.logo || BRAND_LOGO_SVG;

    document.getElementById("stat-total-pemain").textContent = String(players.length);
    document.getElementById("stat-total-official").textContent = String(officials.length);
    document.getElementById("stat-gk").textContent = String(players.filter((p) => String(p.position || "").includes("GK") || String(p.position || "").includes("Kiper")).length);
    document.getElementById("stat-idcard").textContent = String(players.filter((p) => p.verified).length + officials.filter((o) => o.verified).length);
};

window.renderOfficials = function() {
    const tbody = document.getElementById("table-officials");
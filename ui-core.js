import { ADMIN_EMAIL, auth, db, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, doc, getDoc, setDoc, onSnapshot, publicCol, userCol, addDoc, generateAccountKey } from "./firebase-init.js";
import { subscribePublicBoards, syncPublicDirectoriesFromAdmin, saveStandingManual, deleteStandingManual, saveMatchManual, deleteMatchManual, saveHighlightPhoto, deleteHighlightPhoto, fetchAllTeamsAndPlayersAdmin, setAccountApprovalAdmin, verifyTeamAdmin } from "./admin-sync.js";
import { subscribeUserTeams, saveTeamProfile } from "./team-crud.js";
import { subscribeUserRoster, savePlayerRecord } from "./player-official-crud.js";

const LOGO_URL = "./icon-192.png";
document.querySelectorAll("img[data-brand-logo]").forEach(el => {
    el.src = LOGO_URL;
    el.onerror = () => { el.style.display = "none"; };
});

let authMode = "login";
let isGuestMode = false;
let currentUser = null;
let activeAccountKey = null;
let isAdmin = false;
let isAccountVerified = false;

let userTeams = [];
let allTeamsAdmin = [];
let playersList = [];
let officialsList = [];
let accountsList = [];
let awardsList = [];
let publicBoards = { standings: [], matches: [], highlights: [], publicTeams: [], publicPlayers: [] };
let unsubRoster = null;
let unsubAccounts = null;
let unsubAwards = null;

function esc(v) {
    return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function toast(msg, type = "info") {
    const box = document.getElementById("toast-container");
    const el = document.createElement("div");
    const cls = type === "error" ? "bg-red-600" : type === "success" ? "bg-emerald-600" : "bg-slate-800";
    el.className = `px-4 py-2.5 rounded-xl text-white text-xs font-semibold shadow-lg ${cls}`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 2800);
}

window.handleCompressedImageUpload = function(input, hiddenId, previewId, kind = "photo") {
    const file = input.files?.[0];
    if (!file || !file.type.startsWith("image/")) return toast("Pilih file gambar valid.", "error");
    const reader = new FileReader();
    reader.onload = () => {
        const img = new Image();
        img.onload = () => {
            const maxDim = kind === "doc" ? 520 : kind === "highlight" ? 640 : 220;
            let { width: w, height: h } = img;
            if (w > maxDim || h > maxDim) {
                const ratio = Math.min(maxDim / w, maxDim / h);
                w = Math.round(w * ratio);
                h = Math.round(h * ratio);
            }
            const canvas = document.createElement("canvas");
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext("2d");
            const isLogo = kind === "logo";
            if (!isLogo) { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h); }
            ctx.drawImage(img, 0, 0, w, h);

            let quality = kind === "doc" ? 0.55 : kind === "highlight" ? 0.62 : 0.68;
            const mime = isLogo ? "image/png" : "image/jpeg";
            let out = canvas.toDataURL(mime, quality);
            const targetLen = kind === "highlight" ? 130 * 1024 : kind === "doc" ? 95 * 1024 : 45 * 1024;
            while (!isLogo && out.length > targetLen && quality > 0.3) {
                quality -= 0.08;
                out = canvas.toDataURL(mime, quality);
            }
            document.getElementById(hiddenId).value = out;
            if (previewId) document.getElementById(previewId).src = out;
            toast(`Gambar dikompresi (~${Math.max(1, Math.round((out.length * 3) / 4 / 1024))} KB).`, "success");
        };
        img.src = reader.result;
    };
    reader.readAsDataURL(file);
};

window.switchAuthTab = (mode) => {
    authMode = mode;
    document.getElementById("auth-submit-btn").textContent = mode === "login" ? "Masuk ke Sistem" : "Daftarkan Akun Baru";
    document.getElementById("tab-login")?.classList.toggle("bg-white", mode === "login");
    document.getElementById("tab-login")?.classList.toggle("text-emerald-700", mode === "login");
    document.getElementById("tab-register")?.classList.toggle("bg-white", mode === "register");
    document.getElementById("tab-register")?.classList.toggle("text-emerald-700", mode === "register");
};

window.enterGuestMode = () => {
    isGuestMode = true;
    currentUser = null;
    isAdmin = false;
    isAccountVerified = false;
    applyRoleVisibility();
    document.getElementById("auth-view").classList.add("hidden");
    document.getElementById("app-view").classList.remove("hidden");
    navigate("klasemen");
};

window.exitGuestToAuth = () => {
    isGuestMode = false;
    document.getElementById("app-view").classList.add("hidden");
    document.getElementById("auth-view").classList.remove("hidden");
};

window.handleLogout = async () => {
    [unsubRoster, unsubAccounts, unsubAwards].forEach(u => u && u());
    unsubRoster = unsubAccounts = unsubAwards = null;
    await signOut(auth);
    exitGuestToAuth();
};

function applyRoleVisibility() {
    const canWriteRoster = !isGuestMode && (isAdmin || isAccountVerified);
    document.querySelectorAll("[data-auth-only]").forEach(el => el.classList.toggle("hidden", isGuestMode));
    document.querySelectorAll("[data-verified-only]").forEach(el => el.classList.toggle("hidden", !canWriteRoster));
    document.getElementById("nav-admin")?.classList.toggle("hidden", !isAdmin);
    document.getElementById("guest-readonly-banner")?.classList.toggle("hidden", canWriteRoster);
    document.getElementById("btn-logout-account")?.classList.toggle("hidden", isGuestMode);
    document.getElementById("btn-back-login")?.classList.toggle("hidden", !isGuestMode);

    document.getElementById("user-email-display").textContent = isGuestMode ? "tamu@publik" : (currentUser?.email || "-");
    document.getElementById("user-role-display").textContent = isAdmin ? "Super Admin" : isAccountVerified ? "Manajer Terverifikasi" : "Mode Tamu / Menunggu Verifikasi";
    document.getElementById("sidebar-mode-badge").textContent = isAdmin ? "Admin" : isAccountVerified ? "Terverifikasi" : "Tamu";
}

window.navigate = (sec) => {
    if (sec === "admin" && !isAdmin) return toast("Akses khusus Admin.", "error");
    if (["dsp", "idcard", "pengesahan", "penghargaan"].includes(sec) && isGuestMode) return toast("Login diperlukan.", "info");
    ["dashboard", "tim", "pemain", "klasemen", "highlight", "dsp", "idcard", "pengesahan", "penghargaan", "admin"].forEach(id => {
        document.getElementById(`sec-${id}`)?.classList.toggle("hidden", id !== sec);
    });
    renderAll();
    if (window.lucide) lucide.createIcons();
};

window.toggleMobileMenu = () => {
    document.getElementById("sidebar")?.classList.toggle("-translate-x-full");
    document.getElementById("sidebar-backdrop")?.classList.toggle("hidden");
};
document.getElementById("mobile-menu-btn")?.addEventListener("click", window.toggleMobileMenu);

document.getElementById("auth-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("auth-email").value.trim().toLowerCase();
    const pass = document.getElementById("auth-password").value;
    const accKey = generateAccountKey(email);
    const btn = document.getElementById("auth-submit-btn");
    if (btn) btn.disabled = true;

    try {
        if (authMode === "register") {
            const cred = await createUserWithEmailAndPassword(auth, email, pass);
            await setDoc(doc(db, "artifacts", "fantasista-event-prod", "public", "data", "accounts", accKey), {
                uid: cred.user.uid,
                email,
                role: "user",
                status: "pending",
                createdAt: new Date().toISOString()
            }, { merge: true });
            await signOut(auth);
            toast("Akun terdaftar. Mode tamu aktif sambil menunggu verifikasi admin.", "success");
            enterGuestMode();
            return;
        }
        await signInWithEmailAndPassword(auth, email, pass);
    } catch (err) {
        toast(err?.message || "Gagal autentikasi.", "error");
    } finally {
        if (btn) btn.disabled = false;
    }
});

subscribePublicBoards((boards) => { publicBoards = boards; renderAll(); });

onSnapshot(publicCol("competitions"), (snap) => {
    const sel = document.getElementById("team-category");
    if (!sel) return;
    const items = snap.docs.map(d => d.data());
    sel.innerHTML = `<option value="">-- Pilih Kompetisi --</option>` + items.map(c => `<option value="${esc(`${c.name} (${c.ageGroup})`)}">${esc(`${c.name} (${c.ageGroup})`)}</option>`).join("");
});

unsubAwards = onSnapshot(publicCol("awards"), (snap) => {
    awardsList = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    renderAwards();
});

onAuthStateChanged(auth, async (user) => {
    [unsubRoster, unsubAccounts].forEach(u => u && u());
    unsubRoster = unsubAccounts = null;

    if (!user) {
        currentUser = null;
        isAdmin = false;
        isAccountVerified = false;
        return;
    }

    isGuestMode = false;
    currentUser = user;
    const email = (user.email || "").toLowerCase();
    activeAccountKey = generateAccountKey(email);

    let accData = null;
    try {
        const accSnap = await getDoc(doc(db, "artifacts", "fantasista-event-prod", "public", "data", "accounts", activeAccountKey));
        accData = accSnap.exists() ? accSnap.data() : null;
    } catch (err) {
        console.warn("Gagal membaca profil akun:", err);
    }

    isAdmin = email === ADMIN_EMAIL || accData?.role === "admin";
    isAccountVerified = isAdmin || accData?.status === "approved";

    applyRoleVisibility();
    document.getElementById("auth-view").classList.add("hidden");
    document.getElementById("app-view").classList.remove("hidden");

    if (isAdmin) {
        unsubAccounts = onSnapshot(publicCol("accounts"), (snap) => {
            accountsList = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            renderAdminUsers();
        });
        await refreshAdminTeamsOverview(false);
        navigate("admin");
    } else {
        const u1 = subscribeUserTeams(activeAccountKey, (teams) => { userTeams = teams; renderAll(); });
        const u2 = subscribeUserRoster(activeAccountKey, (p) => { playersList = p; renderAll(); }, (o) => { officialsList = o; renderAll(); });
        unsubRoster = () => { u1(); u2(); };
        navigate(isAccountVerified ? "dashboard" : "klasemen");
    }
});

// CRUD Tim
document.getElementById("form-team")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeAccountKey || isGuestMode) return;
    const teamId = document.getElementById("team-id").value;
    await saveTeamProfile(activeAccountKey, currentUser.email, {
        name: document.getElementById("team-name").value.trim(),
        city: document.getElementById("team-city").value.trim(),
        category: document.getElementById("team-category").value,
        manager: document.getElementById("team-manager").value.trim(),
        managerWa: document.getElementById("team-manager-wa").value.trim(),
        logo: document.getElementById("team-logo").value || LOGO_URL,
        address: document.getElementById("team-address").value.trim()
    }, teamId);
    toast("Profil tim tersimpan.", "success");
});
window.prepareNewTeamForm = () => { document.getElementById("form-team").reset(); document.getElementById("team-id").value = ""; };

// CRUD Pemain
window.openPlayerModal = () => {
    const teams = isAdmin ? allTeamsAdmin : userTeams;
    document.getElementById("player-team-id").innerHTML = teams.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("");
    document.getElementById("player-modal").classList.remove("hidden");
};
window.closePlayerModal = () => document.getElementById("player-modal").classList.add("hidden");

document.getElementById("form-player")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const teamId = document.getElementById("player-team-id").value;
    const teams = isAdmin ? allTeamsAdmin : userTeams;
    const team = teams.find(t => t.id === teamId);
    const accKey = team?.ownerAccountKey || activeAccountKey;
    await savePlayerRecord(accKey, {
        teamId, teamName: team?.name || "",
        name: document.getElementById("player-name").value.trim(),
        number: document.getElementById("player-number").value.trim(),
        position: document.getElementById("player-position").value,
        dob: document.getElementById("player-dob").value,
        nik: document.getElementById("player-nik").value.trim(),
        photo: document.getElementById("player-photo").value,
        doc: document.getElementById("player-doc").value,
        akteKk: document.getElementById("player-akte-kk").value
    }, document.getElementById("player-id").value);
    toast("Pemain tersimpan.", "success");
    closePlayerModal();
    if (isAdmin) await refreshAdminTeamsOverview(false);
});

// CRUD Official
window.openOfficialModal = () => { document.getElementById("form-official").reset(); document.getElementById("official-modal").classList.remove("hidden"); };
window.closeOfficialModal = () => document.getElementById("official-modal").classList.add("hidden");

document.getElementById("form-official")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeAccountKey || isGuestMode) return;
    const team = (isAdmin ? allTeamsAdmin : userTeams)[0];
    await addDoc(userCol(activeAccountKey, "officials"), {
        teamId: team?.id || "", teamName: team?.name || "",
        name: document.getElementById("official-name").value.trim(),
        role: document.getElementById("official-role").value,
        license: document.getElementById("official-license").value.trim(),
        photo: document.getElementById("official-photo").value || "",
        verified: false, createdAt: new Date().toISOString()
    });
    toast("Official tersimpan.", "success");
    closeOfficialModal();
});

// Admin Klasemen, Jadwal, Highlight
document.getElementById("form-admin-standing")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await saveStandingManual({
        competition: document.getElementById("standing-comp").value.trim(),
        teamName: document.getElementById("standing-team").value.trim(),
        played: Number(document.getElementById("standing-played").value) || 0,
        won: Number(document.getElementById("standing-won").value) || 0,
        drawn: Number(document.getElementById("standing-drawn").value) || 0,
        lost: Number(document.getElementById("standing-lost").value) || 0,
        gd: Number(document.getElementById("standing-gd").value) || 0
    }, document.getElementById("standing-id").value);
    e.target.reset();
    toast("Klasemen diperbarui.", "success");
});

document.getElementById("form-admin-match")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await saveMatchManual({
        competition: document.getElementById("match-comp").value.trim(),
        homeTeam: document.getElementById("match-home").value.trim(),
        awayTeam: document.getElementById("match-away").value.trim(),
        datetime: document.getElementById("match-datetime").value.trim(),
        venue: document.getElementById("match-venue").value.trim(),
        score: document.getElementById("match-score").value.trim()
    }, document.getElementById("match-id").value);
    e.target.reset();
    toast("Jadwal diperbarui.", "success");
});

document.getElementById("form-admin-highlight")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const photo = document.getElementById("highlight-photo").value;
    if (!photo) return toast("Pilih foto highlight dulu.", "error");
    await saveHighlightPhoto({
        title: document.getElementById("highlight-title").value.trim(),
        competition: document.getElementById("highlight-comp").value.trim(),
        photo, uploadedBy: currentUser?.email || ADMIN_EMAIL
    });
    e.target.reset();
    toast("Highlight foto dipublikasikan.", "success");
});

window.refreshAdminTeamsOverview = async (showMsg = false) => {
    const res = await fetchAllTeamsAndPlayersAdmin(currentUser?.email, activeAccountKey);
    allTeamsAdmin = res.teams;
    playersList = res.players;
    officialsList = res.officials;
    await syncPublicDirectoriesFromAdmin(allTeamsAdmin, playersList);
    renderAll();
    if (showMsg) toast("Sinkronisasi direktori publik selesai.", "success");
};

function renderAdminUsers() {
    const pending = accountsList.filter(a => a.status !== "approved");
    const badge = document.getElementById("pending-badge");
    if (badge) {
        badge.textContent = pending.length;
        badge.classList.toggle("hidden", pending.length === 0);
    }
    document.getElementById("admin-pending-users-list").innerHTML = pending.map(a => `
        <div class="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between text-xs">
            <span class="font-bold">${esc(a.email)}</span>
            <button type="button" id="approve-${esc(a.id)}" class="px-3 py-1 bg-emerald-600 text-white rounded-lg font-bold">Izinkan</button>
        </div>
    `).join("") || `<p class="text-xs text-slate-400">Tidak ada akun pending.</p>`;
    pending.forEach(a => {
        const b = document.getElementById(`approve-${a.id}`);
        if (b) b.onclick = async () => { await setAccountApprovalAdmin(a.id, "approved"); toast("Akun diizinkan.", "success"); };
    });
}

let searchTimer = null;
window.debouncedRenderPlayers = () => { clearTimeout(searchTimer); searchTimer = setTimeout(renderPlayers, 200); };

window.renderPlayers = () => {
    const q = (document.getElementById("search-player")?.value || "").toLowerCase();
    const teamFilter = document.getElementById("filter-player-team")?.value || "ALL";
    const posFilter = document.getElementById("filter-position")?.value || "ALL";
    const source = (isAdmin || isAccountVerified) && playersList.length ? playersList : publicBoards.publicPlayers;

    const filtered = source.filter(p =>
        (!q || (p.name || "").toLowerCase().includes(q) || (p.teamName || "").toLowerCase().includes(q) || String(p.number || "").includes(q)) &&
        (teamFilter === "ALL" || p.teamId === teamFilter) &&
        (posFilter === "ALL" || p.position === posFilter)
    );

    document.getElementById("public-players-grid").innerHTML = filtered.map(p => `
        <div class="bg-white p-4 rounded-2xl border border-slate-100 flex items-center gap-3 shadow-2xs">
            <img src="${esc(p.photo || LOGO_URL)}" class="w-12 h-12 rounded-xl object-cover object-top border">
            <div class="overflow-hidden">
                <p class="font-bold text-slate-900 text-sm truncate">#${esc(p.number || "-")} ${esc(p.name)}</p>
                <p class="text-xs text-slate-500 truncate">${esc(p.teamName || "-")} • ${esc(p.position || "-")}</p>
            </div>
        </div>
    `).join("") || `<p class="text-xs text-slate-400">Belum ada pemain terdaftar.</p>`;
};

function renderIdCards() {
    const teams = isAdmin ? allTeamsAdmin : userTeams;
    const cards = [
        ...playersList.filter(p => isAdmin || p.verified).map(p => ({ person: p, type: "PEMAIN", team: teams.find(t => t.id === p.teamId) || teams[0] })),
        ...officialsList.filter(o => isAdmin || o.verified).map(o => ({ person: o, type: "OFFICIAL", team: teams.find(t => t.id === o.teamId) || teams[0] }))
    ];
    document.getElementById("idcard-print-container").innerHTML = cards.map(({ person, type, team }) => `
        <div style="width:72mm;height:110mm;background:#fff;border:2px solid #b45309;border-radius:11px;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;">
            <div style="padding:7px 10px;background:linear-gradient(135deg,#09090b 0%,#b45309 85%,#f59e0b 100%);color:#fde047;font-size:9px;font-weight:900;">FANTASISTA EVENT • ID CARD B2</div>
            <div style="padding:8px;text-align:center;">
                <img src="${esc(person.photo || LOGO_URL)}" style="width:24mm;height:28mm;object-fit:cover;object-position:top;border-radius:8px;border:2px solid #d97706;margin:0 auto 6px;">
                <div style="font-size:8px;font-weight:800;color:#059669;">${esc(type)}</div>
                <div style="font-size:11px;font-weight:900;color:#0f172a;">${esc(person.name)}</div>
                <div style="font-size:8px;color:#b45309;font-weight:700;">${esc(team?.name || "-")}</div>
                <div style="margin-top:6px;padding:3px;background:#18181b;color:#fde047;font-size:7.5px;border-radius:6px;">${esc(team?.category || "KOMPETISI")}</div>
            </div>
            <div style="padding:4px 10px;background:#09090b;color:#34d399;font-size:7.5px;font-weight:700;text-align:center;">${person.verified ? "TERVERIFIKASI" : "PENDING"}</div>
        </div>
    `).join("") || `<p class="text-xs text-slate-400">Belum ada ID Card terverifikasi.</p>`;
}

window.renderDspDocument = () => {
    const teamId = document.getElementById("dsp-team-select")?.value;
    const teams = isAdmin ? allTeamsAdmin : userTeams;
    const team = teams.find(t => t.id === teamId) || teams[0];
    const roster = playersList.filter(p => !team || p.teamId === team.id);
    document.getElementById("dsp-document").innerHTML = `
        <h2 class="text-base font-extrabold uppercase mb-2">DSP — ${esc(team?.name || "TIM")} (${esc(team?.category || "-")})</h2>
        <table class="w-full border-collapse border text-xs">
            <thead><tr class="bg-slate-100"><th class="border p-1.5">No</th><th class="border p-1.5">Pgg</th><th class="border p-1.5">Nama</th><th class="border p-1.5">Posisi</th></tr></thead>
            <tbody>${roster.map((p, i) => `<tr><td class="border p-1.5 text-center">${i + 1}</td><td class="border p-1.5 text-center">${esc(p.number || "-")}</td><td class="border p-1.5">${esc(p.name)}</td><td class="border p-1.5 text-center">${esc(p.position)}</td></tr>`).join("")}</tbody>
        </table>
    `;
};

window.renderPengesahan = () => {
    const teamId = document.getElementById("pengesahan-team-select")?.value;
    const teams = isAdmin ? allTeamsAdmin : userTeams;
    const team = teams.find(t => t.id === teamId) || teams[0];
    const roster = playersList.filter(p => !team || p.teamId === team.id);
    document.getElementById("pengesahan-document").innerHTML = `
        <h2 class="text-base font-extrabold uppercase mb-2">FORMULIR PENGESAHAN TIM — ${esc(team?.name || "TIM")}</h2>
        <table class="w-full border-collapse border text-xs">
            <thead><tr class="bg-slate-100"><th class="border p-1.5">No</th><th class="border p-1.5">Nama</th><th class="border p-1.5">Posisi</th><th class="border p-1.5">Status</th></tr></thead>
            <tbody>${roster.map((p, i) => `<tr style="${!p.verified ? "background:#fef2f2;color:#dc2626;" : ""}"><td class="border p-1.5 text-center">${i + 1}</td><td class="border p-1.5 font-bold">${esc(p.name)}</td><td class="border p-1.5 text-center">${esc(p.position)}</td><td class="border p-1.5 text-center">${p.verified ? "TERVERIFIKASI" : "BELUM VERIFIKASI"}</td></tr>`).join("")}</tbody>
        </table>
    `;
};

function renderAwards() {
    document.getElementById("awards-grouped-container").innerHTML = awardsList.map(a => `
        <div class="bg-white p-4 rounded-2xl border flex items-center justify-between text-xs">
            <div><p class="font-bold text-slate-900">${esc(a.title)}</p><p class="text-slate-500">${esc(a.teamName || "-")} • ${esc(a.description || "-")}</p></div>
            <a href="${esc(a.pdfData)}" download="${esc(a.fileName || "Penghargaan.pdf")}" class="px-3 py-1.5 bg-emerald-600 text-white rounded-lg font-bold">Unduh PDF</a>
        </div>
    `).join("") || `<p class="text-xs text-slate-400">Belum ada penghargaan PDF.</p>`;
}

function renderAll() {
    const teamsSource = isAdmin ? allTeamsAdmin : (userTeams.length ? userTeams : publicBoards.publicTeams);
    const playersSource = (isAdmin || isAccountVerified) && playersList.length ? playersList : publicBoards.publicPlayers;

    document.getElementById("stat-total-tim").textContent = teamsSource.length;
    document.getElementById("stat-total-pemain").textContent = playersSource.length;
    document.getElementById("stat-total-jadwal").textContent = publicBoards.matches.length;
    document.getElementById("stat-total-highlight").textContent = publicBoards.highlights.length;

    document.getElementById("user-teams-grid").innerHTML = teamsSource.map(t => `
        <div class="bg-white p-4 rounded-2xl border border-slate-100 flex items-center gap-3">
            <img src="${esc(t.logo || LOGO_URL)}" class="w-12 h-12 object-contain">
            <div><p class="font-bold text-sm text-slate-900">${esc(t.name)}</p><p class="text-xs text-slate-500">${esc(t.category || "-")} • ${esc(t.city || "-")}</p></div>
        </div>
    `).join("") || `<p class="text-xs text-slate-400">Belum ada tim terdaftar.</p>`;

    const teamOpts = teamsSource.map(t => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("");
    const filterTeamEl = document.getElementById("filter-player-team");
    if (filterTeamEl) filterTeamEl.innerHTML = `<option value="ALL">Semua Tim</option>` + teamOpts;
    const dspSel = document.getElementById("dsp-team-select");
    if (dspSel) dspSel.innerHTML = teamOpts;
    const pengSel = document.getElementById("pengesahan-team-select");
    if (pengSel) pengSel.innerHTML = teamOpts;

    document.getElementById("table-officials").innerHTML = officialsList.map(o => `
        <tr><td class="py-2 px-3 font-bold">${esc(o.name)}</td><td class="py-2 px-3">${esc(o.role)}</td><td class="py-2 px-3">${esc(o.license || "-")}</td><td class="py-2 px-3">${o.verified ? "SAH" : "PENDING"}</td><td class="py-2 px-3 text-right">-</td></tr>
    `).join("");

    renderPlayers();
    renderIdCards();
    window.renderDspDocument();
    window.renderPengesahan();

    document.getElementById("public-standings-body").innerHTML = publicBoards.standings.map((s, i) => `
        <tr><td class="py-2.5 px-4 font-bold">${i + 1}</td><td class="py-2.5 px-4 font-bold">${esc(s.teamName)}</td><td class="py-2.5 px-4 text-slate-500">${esc(s.competition)}</td><td class="py-2.5 px-4 text-center">${s.played || 0}</td><td class="py-2.5 px-4 text-center">${s.won || 0}</td><td class="py-2.5 px-4 text-center">${s.drawn || 0}</td><td class="py-2.5 px-4 text-center">${s.lost || 0}</td><td class="py-2.5 px-4 text-center">${s.gd || 0}</td><td class="py-2.5 px-4 text-center font-extrabold text-emerald-700">${s.points || 0}</td></tr>
    `).join("") || `<tr><td colspan="9" class="py-6 text-center text-slate-400">Belum ada klasemen.</td></tr>`;

    document.getElementById("public-matches-grid").innerHTML = publicBoards.matches.map(m => `
        <div class="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 text-xs">
            <p class="text-[10px] font-bold text-amber-700 uppercase">${esc(m.competition)}</p>
            <p class="font-extrabold text-slate-900 text-sm mt-0.5">${esc(m.homeTeam)} ${m.score ? `<strong>${esc(m.score)}</strong>` : "vs"} ${esc(m.awayTeam)}</p>
            <p class="text-slate-500 mt-1">${esc(m.datetime)} • ${esc(m.venue)}</p>
        </div>
    `).join("") || `<p class="text-xs text-slate-400">Belum ada jadwal.</p>`;

    document.getElementById("public-highlights-grid").innerHTML = publicBoards.highlights.map(h => `
        <div class="bg-white rounded-2xl border border-slate-100 overflow-hidden shadow-2xs">
            <img src="${esc(h.photo)}" class="w-full h-44 object-cover">
            <div class="p-3.5"><span class="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">${esc(h.competition)}</span><h3 class="font-bold text-slate-900 text-sm mt-1.5">${esc(h.title)}</h3></div>
        </div>
    `).join("") || `<p class="text-xs text-slate-400">Belum ada highlight foto.</p>`;

    if (isAdmin) {
        document.getElementById("admin-standings-list").innerHTML = publicBoards.standings.map(s => `<div class="flex justify-between bg-slate-50 px-3 py-2 rounded-lg"><span><strong>${esc(s.teamName)}</strong> (${esc(s.competition)}) — ${s.points || 0} pts</span><button type="button" id="del-st-${esc(s.id)}" class="text-red-600 font-bold">Hapus</button></div>`).join("");
        publicBoards.standings.forEach(s => { const b = document.getElementById(`del-st-${s.id}`); if (b) b.onclick = () => deleteStandingManual(s.id); });

        document.getElementById("admin-matches-list").innerHTML = publicBoards.matches.map(m => `<div class="flex justify-between bg-slate-50 px-3 py-2 rounded-lg"><span>${esc(m.homeTeam)} vs ${esc(m.awayTeam)} (${esc(m.datetime)})</span><button type="button" id="del-mt-${esc(m.id)}" class="text-red-600 font-bold">Hapus</button></div>`).join("");
        publicBoards.matches.forEach(m => { const b = document.getElementById(`del-mt-${m.id}`); if (b) b.onclick = () => deleteMatchManual(m.id); });

        document.getElementById("admin-highlights-list").innerHTML = publicBoards.highlights.map(h => `<div class="border rounded-xl p-2 bg-slate-50"><img src="${esc(h.photo)}" class="w-full h-24 object-cover rounded-lg mb-1.5"><div class="flex justify-between text-xs"><span class="font-bold truncate">${esc(h.title)}</span><button type="button" id="del-hl-${esc(h.id)}" class="text-red-600 font-bold">Hapus</button></div></div>`).join("");
        publicBoards.highlights.forEach(h => { const b = document.getElementById(`del-hl-${h.id}`); if (b) b.onclick = () => deleteHighlightPhoto(h.id); });

        document.getElementById("admin-teams-grouped-container").innerHTML = allTeamsAdmin.map(t => `<div class="p-3 border rounded-xl flex items-center justify-between text-xs"><div><strong>${esc(t.name)}</strong> • ${esc(t.category || "-")} • Status: ${esc(t.status || "pending")}</div><button type="button" id="ver-tm-${esc(t.ownerAccountKey)}-${esc(t.id)}" class="px-3 py-1 bg-emerald-600 text-white rounded-lg font-bold">Setujui Tim</button></div>`).join("");
        allTeamsAdmin.forEach(t => { const b = document.getElementById(`ver-tm-${t.ownerAccountKey}-${t.id}`); if (b) b.onclick = async () => { await verifyTeamAdmin(t.ownerAccountKey, t.id, "verified"); await refreshAdminTeamsOverview(false); toast("Tim disetujui.", "success"); }; });
    }
}

window.printSection = (id) => {
    const el = document.getElementById(id);
    const area = document.getElementById("print-area");
    area.innerHTML = el.outerHTML;
    area.classList.remove("hidden");
    window.print();
    area.classList.add("hidden");
    area.innerHTML = "";
};

window.saveColoredPdf = async (elementId, prefix) => {
    const el = document.getElementById(elementId);
    if (!el || typeof window.html2pdf === "undefined") return;
    await window.html2pdf().set({
        margin: [8, 8, 8, 8],
        filename: `${prefix}_${new Date().toISOString().slice(0, 10)}.pdf`,
        image: { type: "jpeg", quality: 0.95 },
        html2canvas: { scale: 2, backgroundColor: "#ffffff" },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" }
    }).from(el).save();
};

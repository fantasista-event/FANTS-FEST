import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
    getAuth,
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
    initializeFirestore,
    persistentLocalCache,
    persistentMultipleTabManager,
    getFirestore,
    doc,
    getDoc,
    collection,
    onSnapshot
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

export const ADMIN_EMAIL = "kapisahri@gmail.com";
export const appId = typeof __app_id !== "undefined" ? __app_id : "fantasista-event-prod";

const firebaseConfig = typeof __firebase_config !== "undefined"
    ? JSON.parse(__firebase_config)
    : {
        apiKey: "AIzaSyCGd_vMXV1YO2Abue8RNS75XK6eE4NwVwY",
        authDomain: "fantasista-event.firebaseapp.com",
        projectId: "fantasista-event",
        storageBucket: "fantasista-event.firebasestorage.app",
        messagingSenderId: "676109675519",
        appId: "1:676109675519:web:7c7ecadcbae76b87b595ca"
    };

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

let dbInstance;
try {
    dbInstance = initializeFirestore(app, {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    });
} catch {
    dbInstance = getFirestore(app);
}
export const db = dbInstance;

export const appState = {
    currentUser: null,
    activeAccountKey: null,
    isVerifiedAdmin: false,
    registeredAccounts: [],
    adminAllTeamsCache: [],
    playersList: [],
    officialsList: [],
    userTeams: [],
    activeTeamId: null
};

export function generateAccountKey(email) {
    return String(email || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "_");
}

let isCheckingSession = false;
let unsubAccounts = null;

export function initAuthGuard(callbacks = {}) {
    onAuthStateChanged(auth, async (user) => {
        if (isCheckingSession) return;
        isCheckingSession = true;

        const authView = document.getElementById("auth-view");
        const appView = document.getElementById("app-view");

        try {
            if (!user || !user.email) {
                if (typeof unsubAccounts === "function") unsubAccounts();
                unsubAccounts = null;
                appState.currentUser = null;
                appState.activeAccountKey = null;
                appState.isVerifiedAdmin = false;
                appView?.classList.add("hidden");
                authView?.classList.remove("hidden");
                return;
            }

            const email = user.email.trim().toLowerCase();
            const accKey = generateAccountKey(email);
            const accRef = doc(db, "artifacts", appId, "public", "data", "accounts", accKey);

            let accSnap = null;
            try {
                accSnap = await getDoc(accRef);
            } catch {
                await new Promise((r) => setTimeout(r, 400));
                accSnap = await getDoc(accRef);
            }

            const accData = accSnap?.exists() ? accSnap.data() : null;
            const isAdmin = email === ADMIN_EMAIL || (accData?.role === "admin" && accData?.status === "approved");

            if (!isAdmin && accData?.status !== "approved") {
                window.showToast?.("Akun Anda menunggu persetujuan Super Admin.", "warning");
                await signOut(auth);
                return;
            }

            appState.currentUser = user;
            appState.activeAccountKey = accKey;
            appState.isVerifiedAdmin = Boolean(isAdmin);

            authView?.classList.add("hidden");
            appView?.classList.remove("hidden");

            if (appState.isVerifiedAdmin) {
                if (typeof unsubAccounts === "function") unsubAccounts();
                unsubAccounts = onSnapshot(
                    collection(db, "artifacts", appId, "public", "data", "accounts"),
                    (snap) => {
                        appState.registeredAccounts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
                        callbacks.onAccountsUpdated?.(appState.registeredAccounts);
                    }
                );
                callbacks.onAdminReady?.();
            } else {
                callbacks.onManagerReady?.(accKey, user.uid);
            }
        } finally {
            isCheckingSession = false;
        }
    });
}
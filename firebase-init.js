import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, getFirestore, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, collection, getDocs, onSnapshot } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

export const ADMIN_EMAIL = "kapisahri@gmail.com";
export const APP_ID = typeof __app_id !== "undefined" ? __app_id : "fantasista-event-prod";

const defaultFirebaseConfig = {
    apiKey: "AIzaSyCGd_vMXV1YO2Abue8RNS75XK6eE4NwVwY",
    authDomain: "fantasista-event.firebaseapp.com",
    projectId: "fantasista-event",
    storageBucket: "fantasista-event.firebasestorage.app",
    messagingSenderId: "676109675519",
    appId: "1:676109675519:web:7c7ecadcbae76b87b595ca"
};

const firebaseConfig = typeof __firebase_config !== "undefined" ? JSON.parse(__firebase_config) : defaultFirebaseConfig;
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

export function generateAccountKey(email) {
    return String(email || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "_");
}

export const publicCol = (name) => collection(db, "artifacts", APP_ID, "public", "data", name);
export const userCol = (accKey, name) => collection(db, "artifacts", APP_ID, "users", accKey, name);
export const publicDoc = (name, id) => doc(db, "artifacts", APP_ID, "public", "data", name, id);
export const userDoc = (accKey, name, id) => doc(db, "artifacts", APP_ID, "users", accKey, name, id);
export { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc, getDocs, onSnapshot };

export { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, getDoc, setDoc, addDoc, updateDoc, deleteDoc, getDocs, onSnapshot };

import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, setPersistence, browserLocalPersistence } from "firebase/auth";
import { initializeFirestore, memoryLocalCache, persistentLocalCache, persistentMultipleTabManager } from "firebase/firestore";
import firebaseConfigJson from "../../firebase-applet-config.json";

// Helper to safely get environment variables in both Vite and Node environments
const getEnvVar = (key: string): string | undefined => {
  try {
    const meta = import.meta as any;
    if (typeof meta !== 'undefined' && meta.env && meta.env[key]) {
      return meta.env[key];
    }
  } catch {}
  try {
    if (typeof process !== 'undefined' && process.env && process.env[key]) {
      return process.env[key];
    }
  } catch {}
  return undefined;
};

export const firebaseConfig = {
  apiKey: getEnvVar("VITE_FIREBASE_API_KEY") || firebaseConfigJson.apiKey,
  authDomain: getEnvVar("VITE_FIREBASE_AUTH_DOMAIN") || firebaseConfigJson.authDomain,
  projectId: getEnvVar("VITE_FIREBASE_PROJECT_ID") || firebaseConfigJson.projectId,
  storageBucket: getEnvVar("VITE_FIREBASE_STORAGE_BUCKET") || firebaseConfigJson.storageBucket,
  messagingSenderId: getEnvVar("VITE_FIREBASE_MESSAGING_SENDER_ID") || firebaseConfigJson.messagingSenderId,
  appId: getEnvVar("VITE_FIREBASE_APP_ID") || firebaseConfigJson.appId
};

export const TARGET_DATABASE_ID = getEnvVar("VITE_FIREBASE_DATABASE_ID") || firebaseConfigJson.firestoreDatabaseId || "(default)";

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Each browser/device keeps its own persistent sign-in. Signing in on a
// second device does not sign out the first. Await this before any interactive
// login so the persistence setting cannot race authentication.
export const authPersistenceReady: Promise<boolean> = setPersistence(auth, browserLocalPersistence)
  .then(() => true)
  .catch((err) => {
    console.warn("This browser could not enable persistent Firebase sign-in:", err);
    return false;
  });

// The only way to bypass an unrecoverable oversized IndexedDB mutation
// without erasing the old cache is to initialize a NEW in-memory Firestore
// client on next reload. This switch is EXPLICIT, device-local and only
// exposed after an export of the affected user's data. Auth remains persistent.
// The original IndexedDB cache is not cleared or modified by this option.
export const SAFE_FIRESTORE_RECONNECT_KEY = 'hub_firestore_safe_reconnect_v1';
export const firestoreUsingSafeMemoryCache = (() => {
  try {
    return typeof window !== 'undefined' &&
      window.localStorage.getItem(SAFE_FIRESTORE_RECONNECT_KEY) === '1';
  } catch {
    return false;
  }
})();

export const db = initializeFirestore(app, {
  experimentalAutoDetectLongPolling: true,
  localCache: firestoreUsingSafeMemoryCache
    ? memoryLocalCache()
    : persistentLocalCache({ tabManager: persistentMultipleTabManager() })
}, TARGET_DATABASE_ID);



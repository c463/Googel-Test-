import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInAnonymously, signOut, type Auth } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  increment,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { AircraftId, FlightLogEntry, LeaderboardEntry } from '../game/types';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let app: FirebaseApp;
let db: Firestore;
let auth: Auth;

try {
  app = initializeApp(firebaseConfig);
  db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  auth = getAuth(app);
} catch (err) {
  console.error('Firebase initialization failed:', err);
  throw err;
}

export { app, db, auth };

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Mandatory startup connection probe
export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const ALLOWED_AIRCRAFT: AircraftId[] = [
  'cessna172',
  'extra330',
  'alpenjet',
  'beaver',
  'airliner',
  'helicopter',
];
const ALLOWED_GRADES = ['Perfekt', 'Sanft', 'Hart', 'Bruchlandung'] as const;

function sanitizeCallsign(raw: string): string {
  const clean = raw.trim().replace(/\s+/g, ' ').slice(0, 18);
  return clean.length > 0 ? clean : 'PILOT';
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const raw = `${prefix}-${Date.now().toString(36)}-${rand}`;
  return VALID_ID_RE.test(raw) ? raw.slice(0, 64) : `${prefix}-${Date.now()}`;
}

export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  await ensurePilotProfile(
    cred.user.uid,
    cred.user.email || '',
    cred.user.displayName || 'PILOT'
  );
  return cred.user;
}

export async function signOutPilot(): Promise<void> {
  await signOut(auth);
}

export async function ensureAnonymousAuth(): Promise<string> {
  if (auth.currentUser) return auth.currentUser.uid;
  try {
    const cred = await signInAnonymously(auth);
    return cred.user.uid;
  } catch {
    return `anon-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export interface PilotProfileData {
  uid: string;
  callsign: string;
  preferredAircraft: AircraftId;
  totalFlightSeconds: number;
  totalLandings: number;
  bestScore: number;
}

export async function ensurePilotProfile(
  uid: string,
  email: string,
  defaultName: string
): Promise<PilotProfileData> {
  const profilePath = `users/${uid}`;
  const privatePath = `users/${uid}/private/info`;
  const profileRef = doc(db, 'users', uid);

  try {
    const snap = await getDoc(profileRef);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid,
        callsign: String(data.callsign || sanitizeCallsign(defaultName)),
        preferredAircraft: ALLOWED_AIRCRAFT.includes(data.preferredAircraft)
          ? data.preferredAircraft
          : 'cessna172',
        totalFlightSeconds: Number(data.totalFlightSeconds || 0),
        totalLandings: Number(data.totalLandings || 0),
        bestScore: Number(data.bestScore || 0),
      };
    }

    const callsign = sanitizeCallsign(defaultName.split(' ')[0] || 'PILOT');
    await setDoc(profileRef, {
      uid,
      callsign,
      preferredAircraft: 'cessna172',
      totalFlightSeconds: 0,
      totalLandings: 0,
      bestScore: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (email) {
      try {
        await setDoc(doc(db, 'users', uid, 'private', 'info'), {
          uid,
          email: email.slice(0, 200),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, privatePath);
      }
    }

    return {
      uid,
      callsign,
      preferredAircraft: 'cessna172',
      totalFlightSeconds: 0,
      totalLandings: 0,
      bestScore: 0,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, profilePath);
  }
}

export async function updatePilotPreferences(
  uid: string,
  callsign: string,
  preferredAircraft: AircraftId
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      callsign: sanitizeCallsign(callsign),
      preferredAircraft: ALLOWED_AIRCRAFT.includes(preferredAircraft) ? preferredAircraft : 'cessna172',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveFlightResult(params: {
  uid: string;
  callsign: string;
  aircraft: AircraftId;
  origin?: string;
  durationSec: number;
  maxAltitudeM: number;
  maxSpeedKt: number;
  landingGrade: string;
  score: number;
}): Promise<FlightLogEntry> {
  const logId = makeDocId('log');
  const logPath = `flightLogs/${logId}`;
  const grade = (ALLOWED_GRADES as readonly string[]).includes(params.landingGrade)
    ? params.landingGrade
    : 'Sanft';
  const safeScore = Math.max(0, Math.min(100000, Math.round(params.score)));
  const safeDuration = Math.max(0, Math.min(86400, Number(params.durationSec.toFixed(1))));
  const safeAlt = Math.max(0, Math.min(20000, Number(params.maxAltitudeM.toFixed(1))));
  const safeSpeed = Math.max(0, Math.min(1500, Number(params.maxSpeedKt.toFixed(1))));
  const safeAircraft: AircraftId = ALLOWED_AIRCRAFT.includes(params.aircraft)
    ? params.aircraft
    : 'cessna172';
  const safeOrigin = (params.origin || 'LOWI').trim().toUpperCase().slice(0, 16) || 'LOWI';

  try {
    await setDoc(doc(db, 'flightLogs', logId), {
      id: logId,
      ownerId: params.uid,
      aircraft: safeAircraft,
      origin: safeOrigin,
      durationSec: safeDuration,
      maxAltitudeM: safeAlt,
      maxSpeedKt: safeSpeed,
      landingGrade: grade,
      score: safeScore,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, logPath);
  }

  // Update pilot stats & leaderboard if score > 0
  try {
    const profileRef = doc(db, 'users', params.uid);
    const snap = await getDoc(profileRef);
    const prevBest = snap.exists() ? Number(snap.data().bestScore || 0) : 0;
    await updateDoc(profileRef, {
      totalFlightSeconds: increment(safeDuration),
      totalLandings: increment(grade === 'Bruchlandung' ? 0 : 1),
      bestScore: Math.max(prevBest, safeScore),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${params.uid}`);
  }

  if (safeScore > 0) {
    const entryId = makeDocId('lb');
    try {
      await setDoc(doc(db, 'leaderboard', entryId), {
        id: entryId,
        ownerId: params.uid,
        callsign: sanitizeCallsign(params.callsign),
        aircraft: safeAircraft,
        landingGrade: grade,
        score: safeScore,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `leaderboard/${entryId}`);
    }
  }

  return {
    id: logId,
    ownerId: params.uid,
    aircraft: safeAircraft,
    origin: safeOrigin,
    durationSec: safeDuration,
    maxAltitudeM: safeAlt,
    maxSpeedKt: safeSpeed,
    landingGrade: grade,
    score: safeScore,
    createdAtIso: new Date().toISOString(),
  };
}

export async function loadMyFlightLogs(uid: string): Promise<FlightLogEntry[]> {
  const path = 'flightLogs';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => {
      const data = d.data();
      const ts = data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : undefined;
      return {
        id: String(data.id || d.id),
        ownerId: String(data.ownerId || uid),
        aircraft: data.aircraft as AircraftId,
        origin: String(data.origin || 'LOWI'),
        durationSec: Number(data.durationSec || 0),
        maxAltitudeM: Number(data.maxAltitudeM || 0),
        maxSpeedKt: Number(data.maxSpeedKt || 0),
        landingGrade: String(data.landingGrade || 'Sanft'),
        score: Number(data.score || 0),
        createdAtIso: ts,
      };
    });
    items.sort((a, b) => (b.createdAtIso || '').localeCompare(a.createdAtIso || ''));
    return items.slice(0, 25);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteMyFlightLog(logId: string): Promise<void> {
  const path = `flightLogs/${logId}`;
  try {
    await deleteDoc(doc(db, 'flightLogs', logId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function loadLeaderboard(): Promise<LeaderboardEntry[]> {
  const path = 'leaderboard';
  try {
    const q = query(
      collection(db, path),
      where('score', '>=', 0),
      orderBy('score', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: String(data.id || d.id),
        ownerId: String(data.ownerId || ''),
        callsign: String(data.callsign || 'PILOT'),
        aircraft: data.aircraft as AircraftId,
        landingGrade: String(data.landingGrade || 'Sanft'),
        score: Number(data.score || 0),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

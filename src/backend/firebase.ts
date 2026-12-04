import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { getAnalytics, isSupported } from 'firebase/analytics';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';

const firebaseConfig = {
  apiKey: process.env.REACT_APP_FIREBASE_API_KEY,
  authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID,
  storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.REACT_APP_FIREBASE_APP_ID,
  measurementId: process.env.REACT_APP_FIREBASE_MEASUREMENT_ID,
};

// // Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// Analytics can fail to initialize when offline or in unsupported environments.
// Guard the call so we don't throw a runtime error in development / offline usage.
if (
  typeof window !== 'undefined' &&
  typeof navigator !== 'undefined' &&
  navigator.onLine &&
  !!firebaseConfig.measurementId
) {
  isSupported()
    .then((supported) => {
      if (supported) getAnalytics(app);
    })
    .catch((error) => {
      console.warn('Firebase analytics could not be initialized:', error);
    });
}

const db = getFirestore(app);

// Opt-in for local testing: with REACT_APP_USE_EMULATOR=true, auth, Firestore and Cloud
// Functions go to the emulators from `firebase emulators:start` (ports in firebase.json)
// instead of production. The functions emulator logs emails instead of sending them.
if (process.env.REACT_APP_USE_EMULATOR === 'true') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectFunctionsEmulator(getFunctions(app), '127.0.0.1', 5001);
}

export { auth, db };

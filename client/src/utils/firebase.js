import { initializeApp } from "firebase/app"
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { firebaseConfig, isFirebaseConfigured } from "../config";

// Initialize Firebase only when it is configured (settings are validated in
// config.js). initializeApp/getAuth throw on a missing API key, which would
// otherwise blank the entire app on import instead of just disabling sign-in.
let auth = null;
let provider = null;

if (isFirebaseConfigured) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  provider = new GoogleAuthProvider();
}

export { auth, provider };

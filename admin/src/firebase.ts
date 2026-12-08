import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

// The same public web-app config the mobile app uses (Firebase project
// ant-travels). Safe to ship in a client — it identifies, it doesn't grant.
const firebaseApp = initializeApp({
  apiKey: "AIzaSyDC-_Lj2oSAZaAAWU2TTuhhQaC6bJ-fGBg",
  authDomain: "ant-travels.firebaseapp.com",
  projectId: "ant-travels",
  storageBucket: "ant-travels.firebasestorage.app",
  messagingSenderId: "725219085138",
  appId: "1:725219085138:web:7e41415fd0cc9ddffe088b",
});

export const firebaseAuth = getAuth(firebaseApp);

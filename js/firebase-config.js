import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

export const HOST_PIN = "1225";

const firebaseConfig = {
  apiKey: "AIzaSyCWZmB7FkAmhjVMUN4XHKfXapN74NNuAPc",
  authDomain: "christmasgames2026.firebaseapp.com",
  projectId: "christmasgames2026",
  storageBucket: "christmasgames2026.firebasestorage.app",
  messagingSenderId: "416678917432",
  appId: "1:416678917432:web:eeb62cb2fd16a460d9afcd"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);

require('dotenv').config();
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

let db = null;

try {
  const serviceAccount = {
    projectId: process.env.FIREBASE_PROJECT_ID,
    clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_PRIVATE_KEY ? process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n') : undefined
  };

  initializeApp({
    credential: cert(serviceAccount)
  });

  db = getFirestore();
  console.log("Conectado a Firebase Firestore exitosamente mediante variables de entorno.");
} catch (error) {
  console.warn("No se pudo inicializar Firebase.");
  console.error("Detalle:", error.message);
}

module.exports = { db };

// Login and plans run on the shared ShyBlack Firebase project. Both values are public
// (they ship inside every app); the server checks every request itself.
export const BILLING_URL = import.meta.env?.VITE_BILLING_URL
  || 'https://asia-south1-shyblack-trading-intelli-3ce5b.cloudfunctions.net/expenseBilling'
// "current_key" in google-services.json. While it is empty, login and payments stay off
// and the app works as before.
export const FIREBASE_API_KEY = import.meta.env?.VITE_FIREBASE_API_KEY || ''
export const ACCOUNTS_ON = !!FIREBASE_API_KEY

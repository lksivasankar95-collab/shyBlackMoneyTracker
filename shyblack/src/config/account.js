// Public values of the Supabase project (the publishable key is meant to ship in apps;
// tables are closed to it). While they are empty, login and payments stay off and the
// app works as before.
export const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL || ''
export const SUPABASE_KEY = import.meta.env?.VITE_SUPABASE_KEY || ''
export const ACCOUNTS_ON = !!(SUPABASE_URL && SUPABASE_KEY)

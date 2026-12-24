// =====================================================================
// KCMS settings - the only file you edit to connect the website.
// Values come from: Supabase dashboard -> Connect (or Settings -> API Keys)
//
// The publishable key (older name: anon key) is meant to be public: it can
// only do what the security rules in supabase/sql allow.
// NEVER put the secret key (sb_secret_..., older name: service_role) here.
// =====================================================================

export const SUPABASE_URL = "https://YOUR-PROJECT-ID.supabase.co";
export const SUPABASE_ANON_KEY = "YOUR-PUBLISHABLE-KEY";

// People log in with a username like "abel.t". Supabase needs an email
// address behind the scenes, so "abel.t" becomes "abel.t@kcms.school".
// No email is ever sent. Must match EMAIL_DOMAIN in scripts/.env and
// in the manage-accounts function settings.
export const EMAIL_DOMAIN = "kcms.school";

export const SCHOOL_NAME = "Kallamino Special High School";
export const APP_NAME = "KCMS";

// Phone notifications (optional). The PUBLIC VAPID key, made with
// "npx web-push generate-vapid-keys". Leave empty to turn the feature off.
// The private key goes only into Supabase secrets, never here.
export const VAPID_PUBLIC_KEY = "";

// Import first in a render test that needs the app to have a Supabase host (disk snapshots are
// stored per host). The host is read once, when the catalog modules load.
process.env.EXPO_PUBLIC_SUPABASE_URL = "https://project.supabase.co";

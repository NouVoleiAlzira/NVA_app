// Conexión con Supabase (Project Settings › API Keys).
// La clave pública es pública: la seguridad la ponen el login y las reglas RLS
// de la base de datos. NUNCA pongas aquí la clave secreta (sb_secret_…) ni la
// antigua «service_role».
//
// publishableKey: clave nueva «sb_publishable_…». Si está, se usa esta.
// anonKey: clave antigua (JWT «eyJ…»); Supabase la retira a principios de 2027.
//          Se queda de reserva hasta que todo funcione con la nueva.
window.NVA_SUPABASE = {
  url: "https://avsovxrohruariydaned.supabase.co",
  publishableKey: "sb_publishable_bbCgdFj3ENK5DGJSFrXnjQ_P_3ZTmF_",
  anonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImF2c292eHJvaHJ1YXJpeWRhbmVkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI4NjQ0NDUsImV4cCI6MjEwODQ0MDQ0NX0.bEsWHRN7-13bz8OaXOcMu_itOaKIguB5sKT6hQTwuiU"
};

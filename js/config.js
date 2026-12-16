/* Study Cafe: where multiplayer runs when the cafe is hosted outside Claude (Vercel etc.).
   Fill in your Supabase project's URL and its "anon public" key (Project Settings -> API).
   The anon key is meant to be public; it only allows what your project's settings allow. */
window.CAFE_CONFIG = {
  supabaseUrl: 'https://aghpykksffsejyppwvwf.supabase.co',
  supabaseAnonKey: 'sb_publishable_-1OZlK3GKkn9kCB0bPBK_w_krlADiUl',
  room: 'main',           // everyone with the same room name shares one cafe; '?room=name' in the URL overrides it
};

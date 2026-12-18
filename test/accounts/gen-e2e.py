#!/usr/bin/env python3
"""Write test/accounts/e2e.html from index.html: the real page, pointed at the local Supabase stand-in
(proxy.mjs: API on 127.0.0.1:54321, this repo served on :54322 with supabase-js at /vendor/supabase.js)."""
import os, re
here = os.path.dirname(os.path.abspath(__file__))
root = os.path.abspath(os.path.join(here, '..', '..'))
api = os.environ.get('API_URL', 'http://127.0.0.1:54321')
s = open(os.path.join(root, 'index.html')).read()
s = s.replace('href="css/', 'href="/css/').replace('src="js/', 'src="/js/')
cfg = ('<script>window.CAFE_CONFIG = { supabaseUrl: %r, supabaseAnonKey: "sb_publishable_localtest", room: "e2e" };</script>\n'
       '<script src="/vendor/supabase.js"></script>') % api
s, n = re.subn(r'<script src="/js/config\.js"></script>', lambda m: cfg, s)
assert n == 1, 'config.js script tag not found'
open(os.path.join(here, 'e2e.html'), 'w').write(s)
print('wrote test/accounts/e2e.html')

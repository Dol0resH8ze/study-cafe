#!/usr/bin/env python3
"""Regenerate test/main-real.html from index.html: ../ paths, no Supabase (config.js / net-supabase.js are dropped),
the mock room for #room tests, then the scenario drivers: main-drive.js and every test/drive-*.js (sorted)."""
import os, re, glob
root = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
s = open(os.path.join(root, 'index.html')).read()
s = re.sub(r'\s*<script src="js/(config|net-supabase)\.js"></script>', '', s)
s = s.replace('href="css/', 'href="../css/').replace('src="js/', 'src="../js/')
s = s.replace('<script src="../js/core.js"></script>', '<script src="stubs/mock-room.js"></script>\n<script src="../js/core.js"></script>', 1)
drivers = ['main-drive.js'] + sorted(os.path.basename(p) for p in glob.glob(os.path.join(root, 'test', 'drive-*.js')))
s = s.replace('</body>', ''.join('<script src="%s"></script>\n' % d for d in drivers) + '</body>')
open(os.path.join(root, 'test', 'main-real.html'), 'w').write(s)

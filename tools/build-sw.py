"""Write the list of files to cache into sw.js. Run after adding or removing files."""
import pathlib, re

root = pathlib.Path(__file__).resolve().parent.parent
patterns = ['index.html', 'docs.html', 'manifest.webmanifest', 'css/*.css', 'js/**/*.js', 'icons/*', 'docs/img/*']
files = sorted({p.relative_to(root).as_posix() for pat in patterns for p in root.glob(pat) if p.is_file()})
listing = ''.join(f"  '{f}',\n" for f in ['./', *files])
sw = root / 'sw.js'
text = re.sub(r'const FILES = \[\n.*?\n\];', lambda m: f'const FILES = [\n{listing}];', sw.read_text(encoding='utf-8'), flags=re.S)
sw.write_text(text, encoding='utf-8', newline='\n')
print(f'{len(files)} files listed in sw.js')

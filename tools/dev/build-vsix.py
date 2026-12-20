"""Builds vscode-extension/dist/heal-kit-<version>.vsix.

The package carries the extension and, under extension/kit/, the kit files themselves, so that one
file is all that has to be brought to a machine: the extension's "Kit dosyalarını güncelle" button
writes them into the test project.

    python tools/dev/build-vsix.py        (run from the kit folder, after make-manifest.mjs)

The package manifest and the readme are taken from the .vsix already in dist/, which is replaced.
"""
import glob
import json
import os
import re
import sys
import zipfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
EXT = os.path.join(ROOT, 'vscode-extension')
JAVA = ['support/Shell.java', 'hooks/FailureHooks.java', 'hooks/ServiceCalls.java']
JAVA_ROOT = os.path.join(ROOT, 'src', 'test', 'java', 'com', 'example', 'microui')
ROOT_FILES = ['KURULUM.md', 'README.md', 'ayarla.cmd', 'heal.env.example', '.vscode/mcp.json.example']


def kit_files():
    """(path inside extension/kit, file on disk) for everything the update button installs."""
    out = []
    for folder in ['tools', '.github']:
        for directory, _, names in os.walk(os.path.join(ROOT, folder)):
            for name in sorted(names):
                full = os.path.join(directory, name)
                out.append((os.path.relpath(full, ROOT).replace(os.sep, '/'), full))
    for name in ROOT_FILES:
        out.append((name, os.path.join(ROOT, name)))
    out.append(('heal.config.default.json', os.path.join(ROOT, 'heal.config.json')))
    for name in JAVA:
        out.append(('java/' + name, os.path.join(JAVA_ROOT, name)))
    return sorted(out)


def main():
    version = json.load(open(os.path.join(EXT, 'package.json'), encoding='utf-8'))['version']
    kit = re.search(r"KIT_VERSION = '([^']+)'", open(os.path.join(ROOT, 'tools', 'lib.mjs'), encoding='utf-8').read()).group(1)
    if kit != version:
        sys.exit(f'kit {kit} and extension {version} must carry the same version')
    old = glob.glob(os.path.join(EXT, 'dist', '*.vsix'))
    if len(old) != 1:
        sys.exit('dist/ must hold exactly one .vsix (the previous build) to take the package manifest from')
    base = zipfile.ZipFile(old[0])
    manifest = base.read('extension.vsixmanifest').decode('utf-8')
    manifest, count = re.subn(r'(<Identity [^>]*Version=")[^"]+(")', r'\g<1>' + version + r'\g<2>', manifest)
    assert count == 1
    description = json.load(open(os.path.join(EXT, 'package.json'), encoding='utf-8'))['description']
    manifest = re.sub(r'(<Description[^>]*>)[^<]*(</Description>)', lambda m: m.group(1) + description.replace('&', '&amp;').replace('<', '&lt;').replace("'", '&apos;') + m.group(2), manifest)
    readme = base.read('extension/readme.md')
    base.close()

    files = kit_files()
    extensions = {'.js', '.json', '.md', '.vsixmanifest'} | {os.path.splitext(name)[1].lower() for name, _ in files if os.path.splitext(name)[1]}
    known = {'.js': 'application/javascript', '.json': 'application/json', '.md': 'text/markdown', '.vsixmanifest': 'text/xml'}
    types = '<?xml version="1.0" encoding="utf-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' + ''.join(
        f'<Default Extension="{ext}" ContentType="{known.get(ext, "application/octet-stream")}"/>' for ext in sorted(extensions)) + '</Types>\n'

    os.remove(old[0])
    target = os.path.join(EXT, 'dist', f'heal-kit-{version}.vsix')
    with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as out:
        out.writestr('extension.vsixmanifest', manifest.encode('utf-8'))
        out.writestr('[Content_Types].xml', types.encode('utf-8'))
        out.writestr('extension/readme.md', readme)
        out.write(os.path.join(EXT, 'extension.js'), 'extension/extension.js')
        out.write(os.path.join(EXT, 'package.json'), 'extension/package.json')
        for name, full in files:
            out.write(full, 'extension/kit/' + name)
        out.writestr('extension/kit/kit.json', json.dumps({'version': kit, 'files': [name for name, _ in files]}, indent=1))
    print(f'{os.path.basename(target)}: {len(files)} kit files, {os.path.getsize(target) // 1024} KB')


main()

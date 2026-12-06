#!/usr/bin/env python3
"""R8 kept what Capacitor reads at run time (.github/workflows/android.yml, after the R8 check build).

Capacitor finds each plugin, its name and its permissions through the plugin's @CapacitorPlugin
annotation, and each method JavaScript can call through its @PluginMethod annotation, by
reflection. R8 can't see that use; without the right keep rules it renames or drops them and the
release build loses plugins or their permission checks (android/app/proguard-rules.pro). This
compares the R8 build's code with the debug build's (which R8 doesn't touch):
  - every plugin is there under its own name, with the same @CapacitorPlugin (name, permissions);
  - every @PluginMethod method is there with its annotation;
  - R8 wrote its mapping file, and its configuration has Sellio's rule for Capacitor's annotations.
Stops the build when any of these fails.

Usage: android-r8-check.py <dexdump> <debug.apk> <r8.apk> <mapping.txt> <configuration.txt>
"""
import os
import re
import subprocess
import sys
import tempfile
import zipfile

PLUGIN = 'Lcom/getcapacitor/annotation/CapacitorPlugin;'
METHOD = 'Lcom/getcapacitor/PluginMethod;'
# On a plugin itself, not inside another annotation (an annotation type's own defaults name it too).
ON_PLUGIN = 'VISIBILITY_RUNTIME ' + PLUGIN
ON_METHOD = 'VISIBILITY_RUNTIME ' + METHOD
ANNOTATION_TYPES = [PLUGIN, METHOD, 'Lcom/getcapacitor/annotation/Permission;']
RULE = '-keep @interface com.getcapacitor.**'


def dump(dexdump, apk):
    """{descriptor: {'plugin': annotation text or None, 'methods': {name}}} and all descriptors."""
    classes, descriptors = {}, set()
    with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(apk) as z:
        dexes = sorted(n for n in z.namelist() if re.fullmatch(r'classes\d*\.dex', n))
        if not dexes:
            sys.exit(f'::error::No classes.dex in {apk}')
        for name in dexes:
            path = z.extract(name, tmp)
            text = subprocess.run([dexdump, '-a', path], check=True, capture_output=True, text=True,
                                  errors='replace').stdout
            annotations, current, section, pending = {}, None, None, None
            for line in text.splitlines():
                m = re.match(r'^Class #(\d+) annotations:$', line)
                if m:
                    current, section = int(m.group(1)), None
                    annotations[current] = {'plugin': None, 'methods': set()}
                    continue
                m = re.match(r'^Class #(\d+)\s+-$', line)
                if m:
                    current, section, pending = None, None, int(m.group(1))
                    continue
                m = re.match(r"^  Class descriptor  : '(.+)'$", line)
                if m and pending is not None:
                    descriptor = m.group(1)
                    descriptors.add(descriptor)
                    if pending in annotations:
                        classes[descriptor] = annotations[pending]
                    pending = None
                    continue
                if current is None:
                    continue
                if line == 'Annotations on class':
                    section = ('class', None)
                elif line.startswith('Annotations on method #') and line.endswith(' parameters'):
                    section = None
                elif line.startswith('Annotations on method #'):
                    m = re.match(r"^Annotations on method #\d+ '(.+)'$", line)
                    section = ('method', m.group(1)) if m else None
                elif line.startswith('Annotations on '):
                    section = None
                elif section and line.strip().startswith('VISIBILITY_'):
                    kind, method = section
                    if kind == 'class' and line.strip().startswith(ON_PLUGIN):
                        annotations[current]['plugin'] = line.strip()
                    elif kind == 'method' and line.strip().startswith(ON_METHOD):
                        annotations[current]['methods'].add(method)
    return classes, descriptors


def main():
    dexdump, debug_apk, r8_apk, mapping, configuration = sys.argv[1:6]
    failures = []
    fail = failures.append

    if not os.path.exists(mapping) or os.path.getsize(mapping) == 0:
        fail('R8 wrote no mapping file: is minifyEnabled on for release?')
    if not os.path.exists(configuration):
        print('(R8 wrote no configuration.txt: its rules are checked through the code below)')
    elif RULE not in open(configuration, encoding='utf8', errors='replace').read():
        fail(f'R8\'s configuration lacks "{RULE}" (android/app/proguard-rules.pro)')

    debug, _ = dump(dexdump, debug_apk)
    r8, r8_descriptors = dump(dexdump, r8_apk)
    plugins = {d: c for d, c in debug.items() if c['plugin']}
    if len(plugins) < 5:
        fail(f'Only {len(plugins)} plugins found in the debug build: is dexdump\'s output as expected?')
    for annotation_type in ANNOTATION_TYPES:
        if annotation_type not in r8_descriptors:
            fail(f'R8 removed or renamed the annotation type {annotation_type}')
    methods = 0
    for descriptor, info in sorted(plugins.items()):
        kept = r8.get(descriptor)
        if not kept or not kept['plugin']:
            fail(f'{descriptor}: missing from the R8 build, renamed, or without its @CapacitorPlugin')
            continue
        if kept['plugin'] != info['plugin']:
            fail(f'{descriptor}: its @CapacitorPlugin changed\n    debug: {info["plugin"]}\n    R8:    {kept["plugin"]}')
        lost = sorted(info['methods'] - kept['methods'])
        if lost:
            fail(f'{descriptor}: @PluginMethod lost on {", ".join(lost)}')
        methods += len(info['methods'])
        name = re.search(r'name="([^"]*)"', info['plugin'])
        name = name.group(1) if name else descriptor[1:-1].rsplit('/', 1)[-1]  # unnamed: the class's own name
        print(f'  {name:22} {descriptor[1:-1].replace("/", ".")}: '
              f'{len(info["methods"])} methods' + (', with permissions' if 'Permission;' in info['plugin'] else ''))

    def dex_size(apk):
        with zipfile.ZipFile(apk) as z:
            return sum(i.file_size for i in z.infolist() if re.fullmatch(r'classes\d*\.dex', i.filename))
    print(f'Code (DEX): debug build {dex_size(debug_apk) / 1e6:.1f} MB, R8 build {dex_size(r8_apk) / 1e6:.1f} MB')

    if failures:
        for f in failures:
            print(f'::error title=R8 check::{f}')
        sys.exit(1)
    print(f'PASS R8 kept all {len(plugins)} plugins with their @CapacitorPlugin, and the @PluginMethod on all {methods} of their methods')


if __name__ == '__main__':
    main()

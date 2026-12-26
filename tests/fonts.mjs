import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';

// The fixtures depend on the width of text, and a server may have no monospace font at all.
const fonts = join(dirname(fileURLToPath(import.meta.resolve('dejavu-fonts-ttf/package.json'))),'ttf');
const directory = mkdtempSync(join(tmpdir(),'web-ui-checks-fonts-'));
const alias = (family,font) => `<match target="pattern"><test name="family"><string>${family}</string></test><edit name="family" mode="assign" binding="strong"><string>${font}</string></edit></match>`;
process.env.FONTCONFIG_FILE = join(directory,'fonts.conf');
writeFileSync(process.env.FONTCONFIG_FILE,`<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>${fonts}</dir><cachedir>${join(directory,'cache')}</cachedir><selectfont><rejectfont><pattern><patelt name="family"><string>DejaVu Math TeX Gyre</string></patelt></pattern></rejectfont></selectfont>${alias('monospace','DejaVu Sans Mono')}${alias('sans-serif','DejaVu Sans')}${alias('serif','DejaVu Serif')}</fontconfig>`);
process.on('exit',() => rmSync(directory,{recursive:true,force:true}));

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { Script } from 'node:vm';
import assert from 'node:assert/strict';
const read = f => readFileSync(f,'utf8');
const repo = JSON.parse(read('package.json')).distributionRepo;
assert(repo === "" || /^[\w.-]+\/[\w.-]+$/.test(repo));
const [mode, slug, match] = process.argv.slice(2);
assert(['new','sync','check','bump'].includes(mode));
const valid = /^[a-z0-9][a-z0-9-]*$/;
if (mode === 'new' || mode === 'bump') {
  assert(valid.test(slug || ''), 'Use lowercase letters, digits and hyphens.');
  const file = 'scripts/'+slug+'.user.js';
  if (mode === 'new') {
    assert(/^https?:\/\/[^\s/]+\/\S*$/.test(match || ''), 'Specify an HTTP or HTTPS @match pattern.');
    writeFileSync(file, [
      '// ==UserScript==','// @name         '+slug,'// @namespace    local.userscripts.'+slug,
      '// @version      1.0.0','// @match        '+match,'// @noframes','// @grant        none',
      '// ==/UserScript==',"(() => {","  'use strict';",'  // Add your code here.','})();',''
    ].join('\n'),{flag:'wx'});
  } else {
    const before = read(file);
    const after = before.replace(/^(\/\/ +@version +\d+\.\d+\.)(\d+) *$/m,(_,prefix,n)=>prefix+(Number(n)+1));
    assert.notEqual(before,after,'Use x.y.z for @version.');
    writeFileSync(file,after);
  }
}
function save(file,data) {
  if (mode === 'check') assert(read(file) === data, file+' is outdated. Run pnpm run sync.');
  else writeFileSync(file,data);
}
const rows = ['# Userscripts','','Install [Violentmonkey](https://violentmonkey.github.io/) and review the script before installing it.',repo ? 'Select **Install** to open the installer.' : 'Open the source file and paste its contents into the Violentmonkey editor.','','| Script | Version | Distribution |','|---|---|---|'];
const ids = new Set();
for (const entry of readdirSync('scripts').sort()) {
  if (!entry.endsWith('.user.js')) continue;
  assert(valid.test(entry.slice(0,-8)),entry);
  const file = 'scripts/'+entry;
  const url = 'https://raw.githubusercontent.com/'+repo+'/main/'+file;
  const src = read(file).replaceAll('\r\n','\n');
  const header = src.match(/^\/\/ ==UserScript==\n([\s\S]*?)^\/\/ ==\/UserScript==/m);
  assert(header && header.index === 0,file);
  const lines = header[1].trimEnd().split('\n').filter(l=>!/^\/\/\s+@(?:updateURL|downloadURL)\b/i.test(l));
  const get = key => {
    const values = lines.map(l=>l.match(/^\/\/\s+@(\S+)\s+(.+)$/)).filter(m=>m?.[1]===key);
    assert(values.length===1,file+' @'+key);
    return values[0][2].trim();
  };
  const name=get('name'), version=get('version'), id=get('namespace')+'\n'+name;
  assert(!ids.has(id),'Duplicate name and namespace.');
  ids.add(id);
  assert(/^\d+\.\d+\.\d+$/.test(version),file);
  assert(lines.some(l=>/^\/\/\s+@match\s+\S+/.test(l)),file);
  const out=['// ==UserScript==',...lines,...(repo ? ['// @updateURL    '+url,'// @downloadURL  '+url] : []),'// ==/UserScript=='].join('\n')+src.slice(header[0].length);
  new Script(out,{filename:file});
  save(file,out);
  rows.push('| ['+name.replaceAll('|','&#124;')+']('+file+') | '+version+' | '+(repo ? '[Install]('+url+')' : 'Local')+' |');
}
assert(ids.size>0);
rows.push('', '[Usage and development](GUIDE.md)');
save('README.md',rows.join('\n')+'\n');
console.log(ids.size+' scripts OK');

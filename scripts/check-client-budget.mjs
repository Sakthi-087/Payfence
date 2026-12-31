import {readdirSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';

const KiB=1024;
const budgets={entry:105*KiB,workspace:75*KiB,allJs:180*KiB,allCss:12*KiB};

// Count all client chunks rather than only the entrypoint: an expensive lazy
// dependency still affects dashboard users. Never inspect Worker files/secrets.
export function checkClientBudget(clientDir){
 const files=readdirSync(clientDir,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()&&/\.(js|css)$/.test(f.name)).map(f=>({name:f.name,bytes:gzipSync(readFileSync(join(f.parentPath,f.name))).length}));
 const entry=files.filter(f=>/^index-[\w-]+\.js$/.test(f.name));
 const workspace=files.filter(f=>/^Workspace-[\w-]+\.js$/.test(f.name));
 if(entry.length!==1||workspace.length!==1)throw Error('Expected one entry and one independently loaded dashboard chunk.');
 const sum=ext=>files.filter(f=>f.name.endsWith(ext)).reduce((n,f)=>n+f.bytes,0);
 const sizes={entry:entry[0].bytes,workspace:workspace[0].bytes,allJs:sum('.js'),allCss:sum('.css')};
 if(!sizes.allCss)throw Error('Expected built client CSS.');
 for(const [name,bytes] of Object.entries(sizes)){
  if(bytes>budgets[name])throw Error(name+' exceeds compressed client budget: '+bytes+' / '+budgets[name]+' bytes.');
 }
 return sizes;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const sizes=checkClientBudget(process.argv[2]||'dist/client');
  for(const [name,bytes] of Object.entries(sizes))console.log('PASS '+name+': '+(bytes/KiB).toFixed(2)+' / '+budgets[name]/KiB+' KiB gzip');
 }catch(error){console.error('Client size check failed:',error.message);process.exitCode=1;}
}

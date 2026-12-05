import {mkdir,readFile,writeFile,cp,stat,readdir} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join,resolve,dirname,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const project=fileURLToPath(new URL('../',import.meta.url));
const task=resolve(project,'../..'),destination=process.argv[2];
if(process.platform!=='win32'||process.arch!=='x64')throw Error('Build on Windows x64.');
if(!destination||!resolve(destination).startsWith(task+'\\'))throw Error('Use a new output folder inside the Z project task.');
const root=resolve(destination),app=join(root,'app');
if(existsSync(root))throw Error('Output exists; choose a new folder.');
await mkdir(app,{recursive:true});
for(const name of ['src','prisma/migrations','prisma/setup-roles.sql','docs/openapi.yaml','frontend/dist','packaging/portable.mjs']){await mkdir(dirname(join(app,name)),{recursive:true});await cp(join(project,name),join(app,name),{recursive:true,errorOnExist:true,force:false});}
for(const name of ['native-db.mjs','postgres-binaries.mjs','postgres-paths.mjs','postgres-backup.mjs','shutdown-backup.mjs']){
 let text=await readFile(join(project,'scripts',name),'utf8');
 // Adapt only the release copy: portable files stay under the extracted package.
 if(name==='native-db.mjs')text=text.replaceAll("resolve(projectRoot,'../..')","resolve(projectRoot)");
 if(name==='postgres-backup.mjs')text=text.replace("const storageRoot='Z:\\\\下载\\\\GPT';","const storageRoot=resolve(projectRoot,'..');").replace('Backup and restore files must remain under Z:\\\\下载\\\\GPT.','Backup and restore files must remain inside the portable package.');
 await mkdir(join(app,'scripts'),{recursive:true});await writeFile(join(app,'scripts',name),text);
}
await writeFile(join(app,'runtime-compat.json'),'{}\n');
await writeFile(join(app,'package.json'),JSON.stringify({name:'preorder-portable',version:'0.1.0',private:true,type:'module'},null,2));
const sourcePackage=JSON.parse(await readFile(join(project,'package.json'),'utf8'));
const visited=new Set(),components=[];
async function dependency(name,from){
 let current=from,source;
 while(true){const candidate=join(current,'node_modules',name);if(existsSync(join(candidate,'package.json'))){source=candidate;break;}const parent=dirname(current);if(parent===current)break;current=parent;}
 if(!source)throw Error('Missing bundled dependency: '+name);
 if(visited.has(source))return;visited.add(source);
 const rel=relative(project,source);if(rel.startsWith('..'))throw Error('Dependency is outside project: '+name);
 const pkg=JSON.parse(await readFile(join(source,'package.json'),'utf8'));
 const target=join(app,rel);await mkdir(dirname(target),{recursive:true});
 await cp(source,target,{recursive:true,filter:p=>!relative(source,p).split(/[\\/]/).includes('node_modules'),errorOnExist:true,force:false});
 components.push({name:pkg.name,version:pkg.version,license:pkg.license||'SEE PACKAGE LICENSE',path:rel.replaceAll('\\','/')});
 for(const child of Object.keys(pkg.dependencies||{}))await dependency(child,source);
 for(const child of Object.keys(pkg.optionalDependencies||{})){try{await dependency(child,source);}catch(e){if(!e.message.startsWith('Missing bundled dependency:'))throw e;}}
}
for(const name of [...Object.keys(sourcePackage.dependencies),'@embedded-postgres/windows-x64'])await dependency(name,project);
await mkdir(join(root,'runtime'));await cp(process.execPath,join(root,'runtime/node.exe'));
const nodeLicense=join(task,'cache/node-runtime-LICENSE.txt');
if(!existsSync(nodeLicense))throw Error('Fetch the exact Node runtime LICENSE before packaging.');
await cp(nodeLicense,join(root,'runtime/LICENSE.txt'));
await writeFile(join(root,'THIRD-PARTY.json'),JSON.stringify({node:process.version,components},null,2));
await cp(join(project,'LICENSE'),join(root,'LICENSE'));
await cp(join(project,'packaging/README-Windows.md'),join(root,'README.md'));
await writeFile(join(root,'Start.cmd'),'@echo off\r\nsetlocal\r\ncd /d "%~dp0"\r\nif not exist "temp" mkdir "temp"\r\nset "TEMP=%~dp0temp"\r\nset "TMP=%~dp0temp"\r\n"%~dp0runtime\\node.exe" "%~dp0app\\packaging\\portable.mjs"\r\necho.\r\necho The application has stopped. Review any error above before closing.\r\npause\r\n');
await writeFile(join(root,'Verify-backup.cmd'),'@echo off\r\nsetlocal\r\ncd /d "%~dp0"\r\nset "TEMP=%~dp0temp"\r\nset "TMP=%~dp0temp"\r\n"%~dp0runtime\\node.exe" "%~dp0app\\packaging\\portable.mjs" verify %*\r\npause\r\n');
const files=[];
async function scan(dir){for(const item of await readdir(dir,{withFileTypes:true})){const path=join(dir,item.name);if(item.isSymbolicLink())throw Error('Unexpected link '+path);if(item.isDirectory())await scan(path);else{const rel=relative(root,path).replaceAll('\\','/');if(/(^|\/)(local-data|backups|\.git|\.env|credentials\.json|.*\.key)(\/|$)/i.test(rel))throw Error('Private file in release: '+rel);files.push({path:rel,bytes:(await stat(path)).size,sha256:createHash('sha256').update(await readFile(path)).digest('hex')});}}}
await scan(root);await writeFile(join(root,'RELEASE-MANIFEST.json'),JSON.stringify({version:'0.1.0',platform:'win32-x64',files},null,2));
console.log(JSON.stringify({directory:root,files:files.length,bytes:files.reduce((n,f)=>n+f.bytes,0),dependencies:components.length}));

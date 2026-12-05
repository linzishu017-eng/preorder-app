import { mkdir,writeFile,readdir,stat,unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve,join } from 'node:path';

// Development-only delivery adapter. No email is sent; never serve this directory.
export function localResetOutbox(directory) {
  const root=resolve(directory);
  return async message=>{
    await mkdir(root,{recursive:true});
    for(const entry of await readdir(root,{withFileTypes:true})) {
      if(!entry.isFile()||!/^reset-[0-9a-f-]{36}\.json$/.test(entry.name))continue;
      const path=join(root,entry.name);
      try {if((await stat(path)).mtimeMs<Date.now()-30*60000)await unlink(path);}catch(e){if(e.code!=='ENOENT')throw e;}
    }
    await writeFile(join(root,`reset-${randomUUID()}.json`),JSON.stringify(message),{flag:'wx',mode:0o600});
  };
}

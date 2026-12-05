import net from 'node:net';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { startLocalApi } from './dev-local.mjs';
async function available(port){const probe=net.createServer();await new Promise((resolve,reject)=>{probe.once('error',()=>reject(new Error(`Port ${port} is busy. Stop the existing server or use npm run dev:web with your running local API.`)));probe.listen(port,'localhost',resolve);});await new Promise(r=>probe.close(r));}
await available(Number(process.env.PORT||3001));await available(5173);
const closeApi=await startLocalApi();let web;
try{web=await createServer({configFile:fileURLToPath(new URL('../frontend/vite.config.mjs',import.meta.url))});await web.listen();web.printUrls();}catch(e){await closeApi();throw e;}
let stopping=false;for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{if(stopping)return;stopping=true;await web.close();await closeApi();process.exit(0);});

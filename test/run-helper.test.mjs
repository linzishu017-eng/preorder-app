import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../scripts/native-db.mjs';

test('command completes when parent exits while service inherits its pipes',async()=>{
  const source=`const {spawn}=require('node:child_process');const child=spawn(process.execPath,['-e','setTimeout(()=>{},3000)'],{stdio:['ignore',process.stdout,process.stderr],windowsHide:true});child.unref();process.exit(0);`;
  const start=Date.now();
  await run(process.execPath,['-e',source]);
  assert.ok(Date.now()-start<2000,'Must not wait for the inherited service pipes to close.');
});

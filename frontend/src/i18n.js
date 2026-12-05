import {useSyncExternalStore} from 'react';
import en from './locales/en.json';
export const languages=[{code:'en',name:'English'},{code:'zh',name:'中文'},{code:'fr',name:'Français'},{code:'ja',name:'日本語'},{code:'ko',name:'한국어'},{code:'es',name:'Español'},{code:'pt',name:'Português'},{code:'ar',name:'العربية'}];
const loaders={zh:()=>import('./locales/zh.json'),fr:()=>import('./locales/fr.json'),ja:()=>import('./locales/ja.json'),ko:()=>import('./locales/ko.json'),es:()=>import('./locales/es.json'),pt:()=>import('./locales/pt.json'),ar:()=>import('./locales/ar.json')};
const catalogs={en},pending=new Map(),listeners=new Set(),storageKey='preorder-ui-language';
let language='en',sequence=0,status={loading:false,requested:'en',error:false};
const valid=code=>code==='en'||Object.hasOwn(loaders,code);
const subscribe=fn=>{listeners.add(fn);return()=>listeners.delete(fn);};
function notify(){for(const fn of listeners)fn();}
function stored(){try{return localStorage.getItem(storageKey);}catch{return null;}}
function documentLanguage(){if(typeof document!=='undefined'){document.documentElement.lang=getLanguage();document.documentElement.dir=language==='ar'?'rtl':'ltr';}}
async function load(code){
  if(catalogs[code])return;
  if(!pending.has(code))pending.set(code,loaders[code]().then(module=>{catalogs[code]=module.default;}).finally(()=>pending.delete(code)));
  await pending.get(code);
}
export function getLanguage(){return language==='zh'?'zh-CN':language;}
export async function setLanguage(next,persist=true){
  if(!valid(next))return false;
  const request=++sequence; let timer;
  status={loading:!catalogs[next],requested:next,error:false};notify();
  try{
    await Promise.race([load(next),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Language load timed out')),10000);})]);
    if(request!==sequence)return false;
    language=next;
    if(persist){try{localStorage.setItem(storageKey,next);}catch{}}
    documentLanguage();status={loading:false,requested:next,error:false};notify();return true;
  }catch{
    if(request===sequence){status={loading:false,requested:next,error:true};notify();}
    return false;
  }finally{clearTimeout(timer);}
}
export async function initializeLanguage(){const saved=stored();await setLanguage(valid(saved)?saved:'en',false);}
export function useLanguage(){return useSyncExternalStore(subscribe,()=>language,()=> 'en');}
export function useLanguageStatus(){return useSyncExternalStore(subscribe,()=>status,()=>status);}
export function tr(key,values={}){if(typeof key!=='string')return key;const translated=catalogs[language][key]??en[key]??key;return translated.replace(/\{(p\d+)\}/g,(all,name)=>Object.hasOwn(values,name)?String(values[name]):all);}
if(typeof window!=='undefined')window.addEventListener('storage',event=>{if(event.key===storageKey||event.key===null)void setLanguage(valid(event.newValue)?event.newValue:'en',false);});


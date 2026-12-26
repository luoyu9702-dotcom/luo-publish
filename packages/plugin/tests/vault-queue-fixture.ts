import {existsSync,readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {DraftQueue,type QueueItem} from "../src/queue-store";
import {startBridge as start,type BridgeOptions} from "../src/bridge-server";

export function disk(file:string) {
  return new DraftQueue({
    exists:async path=>existsSync(path),
    read:async path=>readFileSync(path,"utf8"),
    mkdir:async path=>{mkdirSync(path,{recursive:true});},
    write:async (path,data)=>{writeFileSync(path,data,"utf8");},
    process:async(path,update)=>{const data=update(readFileSync(path,"utf8"));writeFileSync(path,data,"utf8");return data;}
  },file.replace(/\\/g,"/"));
}
export const startBridge=(token:string,file?:string,options?:BridgeOptions)=>start(token,file?disk(file):undefined,options);
export const loadQueue=(file:string)=>disk(file).load();
export const saveQueue=(file:string,items:QueueItem[])=>disk(file).save(items);
export const enqueue=(file:string,item:QueueItem)=>disk(file).enqueue(item);
export const drain=(file:string)=>disk(file).drain();

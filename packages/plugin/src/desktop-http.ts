// Narrow contracts for the Node HTTP runtime shipped with Obsidian Desktop.
// Keep @types/node assignments checked at build time, including in the public monorepo.
import { createServer } from "node:http";
export interface LoopbackRequest {
  headers: Record<string, string | string[] | undefined>;
  method?: string;
  url?: string;
  on(event:"data", handler:(part:Uint8Array)=>void):void;
  on(event:"end", handler:()=>void):void;
  on(event:"error", handler:(reason:Error)=>void):void;
  destroy():void;
}
export interface LoopbackResponse {
  headersSent:boolean;
  writeHead(status:number,headers:Record<string,string|number>):void;
  end(text?:string):void;
}
export interface LoopbackAddress {address:string;port:number}
export interface LoopbackServer {
  address():LoopbackAddress|string|null;
  removeListener(event:"listening", handler:()=>void):void;
  removeListener(event:"error",handler:(error:Error)=>void):void;
  once(event:"listening", handler:()=>void):void;
  once(event:"error",handler:(error:Error)=>void):void;
  listen(port:number,host:"127.0.0.1"):void;
  close(done?:(err?:Error)=>void):void;
  closeAllConnections():void;
}
type Factory=(handler:(request:LoopbackRequest,response:LoopbackResponse)=>void)=>LoopbackServer;
const factory:unknown = createServer satisfies Factory;
function available(value:unknown):value is Factory {return typeof value==="function";}
export function openServer(handler:Parameters<Factory>[0]):LoopbackServer {
  if(!available(factory)) throw new Error("Desktop HTTP service unavailable");
  return factory(handler);
}

import {it,expect,vi,afterEach} from "vitest";
import { ensureDesktopEditor } from "../src/drivers/desktop-window";
afterEach(()=>vi.unstubAllGlobals());
it.each(["minimized","narrow","regular"])("selects a usable window for %s without touching other tabs",async kind=>{
 const create=vi.fn(async()=>({tabs:[{id:23}]}));
 vi.stubGlobal("chrome",{windows:{getLastFocused:async()=>({state:kind==="minimized"?"minimized":"normal",width:kind==="narrow"?640:1560}),create}});
 const url="https://x.com/compose/post";
 expect(await ensureDesktopEditor(url)).toBe(kind==="regular"?undefined:23);
 if(kind==="regular")expect(create).not.toHaveBeenCalled();
 else expect(create).toHaveBeenCalledWith({type:"normal",state:"maximized",focused:true,url});
});
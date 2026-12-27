import {it,expect} from "vitest";
import {wechatFields,parseSnapshot} from "../src/draft-tools";
import {validatePush,validateReport} from "../src/bridge-server";
const gate={expectedToken:"test",tokenHeader:"test"};
it("reads a separate local cover and summary",()=>{
 expect(wechatFields('---\nwechat_summary: 简介\nwechat_cover: media/cover.jpg\n---\n# 标题\n\n正文',"标题")).toEqual({summary:"简介",cover:"media/cover.jpg"});
 expect(wechatFields('# 标题\n\n**导语** [文字](https://a.cn)\n\n![图](a.png)',"标题").summary).toBe("导语 文字");
 expect(wechatFields("字".repeat(144),"题").summary.length).toBeLessThanOrEqual(120);
});
it("round trips local media without accepting publish flags",()=>{
 const data={slug:'demo',platform:'x',title:'abc',markdown:'text',images:[{mime:"image/png",name:"a.png",data:"YQ=="}]};
 expect(parseSnapshot(JSON.stringify({...data,autoPublish:true}),'demo','x')).toEqual(data);
 expect(()=>parseSnapshot(JSON.stringify(data),'demo','weibo')).toThrow();
});
it("only accepts a native receipt on successful fill, rejects mixing save and publish",()=>{
 const report={slug:"test",platform:"x",stage:"fill",ok:false,saved:true};
 expect(validateReport({...gate,body:report}).ok).toBe(false);
 expect(validateReport({...gate,body:{...report,ok:true}})).toMatchObject({report:{saved:true}});
 expect(validatePush({...gate,body:{platform:'x',markdown:'a',title:'',persist:true,autoPublish:true}}).ok).toBe(false);
});
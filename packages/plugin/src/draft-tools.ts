import { frontmatterValue, sanitizePublishBody } from "./publish-body";
import type { PushItem } from "./bridge-server";
import type { PushImage } from "./images";

export function wechatFields(source: string, title: string) {
  const body = sanitizePublishBody(source,title)
    .replace(/^\s*(?:~~~|```)[\s\S]*?^(?:~~~|```).*$/gm,"")
    .replace(/^#{1,6} .*$/gm,"").replace(/!\[[^\]]*\]\([^)]+\)/g,"")
    .replace(/\[([^\]]+)\]\([^)]+\)/g,"$1").replace(/https?:\/\/\S+/g,"")
    .replace(/[*_~>`]/g,"").replace(/\s+/g," ").trim();
  const raw = frontmatterValue(source,"wechat_summary").trim() || body || title;
  let summary=raw.slice(0,120).replace(/[\uD800-\uDBFF]$/,"");
  if (raw.length>120) {
    const last = Math.max(...["。","！","？"].map(p=>summary.lastIndexOf(p)));
    if(last>=32) summary=summary.slice(0,last+1);
  }
  return {summary,cover:frontmatterValue(source,"wechat_cover").trim().replace(/^\[\[|\]\]$/g,"")};
}

// A dedicated landscape cover. Never reuse the vertical illustration as a crop.
export function titleCover(doc:Document,title:string):PushImage {
  const canvas=doc.createElement("canvas");
  canvas.width=1410;
  canvas.height=600;
  const ctx=canvas.getContext("2d");
  if(!ctx) throw Error("无法生成封面，请在笔记属性中指定 wechat_cover");
  ctx.fillStyle="#063a3c";ctx.fillRect(0,0,1410,600);
  const polygon=(fill:string,points:number[][])=>{
    ctx.fillStyle=fill;ctx.beginPath();for(const point of points)ctx.lineTo(point[0]!,point[1]!);
    ctx.closePath();ctx.fill();
  };
  polygon("#146864",[[0,551],[1410,347],[1410,600],[0,600]]);
  polygon("#2c9682",[[0,568],[1410,467],[1410,600],[0,600]]);
  polygon("#f5c677",[[1167,90],[1000,345],[1167,316]]);
  polygon("#fff7df",[[1190,158],[1320,308],[1190,315]]);
  polygon("#fff7df",[[970,380],[1345,330],[1280,401],[1060,429]]);
  ctx.fillStyle="#96e7ce";ctx.font='bold 31px "Microsoft YaHei", sans-serif';
  ctx.fillText("稿舟   /   GAOZHOU",90,112);
  const lines:string[]=[];
  for(let size=92;size>=40;size-=4){
    ctx.font='bold '+size+'px "Microsoft YaHei", sans-serif';
    lines.length=0;
    let line="";
    for(const ch of title.trim()){
      if(ctx.measureText(line+ch).width>852 && line){lines.push(line);line="";}
      line+=ch;
    }
    if(line)lines.push(line);
    if(lines.length<=3||size===40)break;
  }
  ctx.fillStyle="#fffdf2";
  const gap=Math.min(112,320/Math.max(1,lines.length));
  lines.forEach((line,i)=>ctx.fillText(line,88,335+(i-(lines.length-1)/2)*gap,850));
  return {name:"gaozhou-cover.jpg",mime:"image/jpeg",data:canvas.toDataURL("image/jpeg",0.94).split(",")[1]!};
}

// Only accept the local draft and its original attachments. Do not deserialize actions.
export function parseSnapshot(text:string,slug:string,platform:"x"|"weibo"): PushItem {
  const record=JSON.parse(text) as Partial<PushItem>;
  if(record?.platform!==platform||record.slug!==slug||typeof record.markdown!=="string"||typeof record.title!=="string")
    throw Error("无法核对本地副本的来源");
  const result:PushItem={platform,slug,title:record.title,markdown:record.markdown};
  if(record.images!==undefined){
    if(!Array.isArray(record.images)||record.images.length>(platform==="x"?4:9))throw Error("本地副本图片数量异常");
    result.images=record.images.map(img=>{
      if(!img || typeof img.name!=="string"||typeof img.mime!=="string"||!/^image\/(png|jpeg|gif|webp|bmp)$/.test(img.mime)
        ||typeof img.data!=="string"||!img.data||img.data.length>6990510||!/^[a-zA-Z0-9+/]+=*$/.test(img.data))throw Error("本地副本图片无效");
      return {name:img.name,mime:img.mime,data:img.data};
    });
  }
  return result;
}

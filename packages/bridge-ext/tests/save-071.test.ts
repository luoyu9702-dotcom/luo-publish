import {it,expect,vi,afterEach} from 'vitest';
import {parseHTML} from 'linkedom';
import {fillStatusText,mergeLastFills} from '../src/last-fills';
import {finishDraft} from '../src/fillers/save-draft';
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers()});
it('distinguishes a receipt from a fill',()=>{
 const n=mergeLastFills({},[{ok:true,saved:true,platform:'x',stage:'fill'}],'now');
 expect(fillStatusText('X',n.x)).toBe('X：已保存');
});
it('does not touch an unrelated composer or send button',async()=>{
 const {document}=parseHTML('<body><div role="dialog"><button data-testid="app-bar-close">Close</button><div data-testid="tweetTextarea_0">other text</div><button>Post</button></div></body>');
 vi.stubGlobal('document',document);vi.stubGlobal('location',new URL("https://x.com/compose/post"));
 const clicked=vi.fn();document.addEventListener('click',clicked);
 const fn=Function("return ("+finishDraft.toString()+")")();
 const result=await fn({platform:'x',title:'',markdown:'test'});
 expect(result.ok).toBe(false);expect(clicked).not.toHaveBeenCalled();
});

it.each(["Save","Discard"])("only presses the exact X save action in a new prompt (%s)",async action=>{
 const {document,HTMLElement}=parseHTML('<html><body><div role="dialog"><button data-testid="app-bar-close">Close</button><div data-testid="tweetTextarea_0">draft text</div><button>Post</button></div></body></html>');
 vi.useFakeTimers();
 vi.stubGlobal("document",document);vi.stubGlobal("location",new URL("https://x.com/compose/post"));
 vi.stubGlobal("getComputedStyle",()=>({visibility:"visible"}));
 const rect=vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockReturnValue({width:50,height:10} as DOMRect);
 const observed:string[]=[];
 document.addEventListener("click",event=>{
   const text=(event.target as HTMLElement).innerText;
   observed.push(text);
   if(text==="Close")document.body.insertAdjacentHTML("beforeend",'<div role="alertdialog"><p>Save post?</p><button>'+action+'</button></div>');
   if(text==="Save")document.body.insertAdjacentHTML("beforeend",'<div role="alert">Your post was saved</div>');
 });
 try{
   const fn=Function("return ("+finishDraft.toString()+")")();
   const result=fn({platform:"x",title:"",markdown:"draft text"});
   await vi.runAllTimersAsync();
   expect((await result).ok).toBe(action==="Save");
   expect(observed).toEqual(action==="Save"?["Close","Save"]:["Close"]);
 }finally{rect.mockRestore()}
});
it("never edits an existing WeChat draft",async()=>{
 vi.stubGlobal("document",{URL:"https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit&type=10&isNew=1&appmsgid=1"});
 const fn=Function("return ("+finishDraft.toString()+")")();
 expect((await fn({platform:"wechat",title:"original",markdown:"test"})).reason).toContain("非新建");
});

it.each(["success","no receipt","nonempty","no hover","already covered","ambiguous menu","no picker","remounted input","css thumbnail","confirm crop","foreign confirm","partial crop","unsure crop","ambiguous confirm","no visible history","hidden receipt","separate crop","changed during crop","late body","cover replaced","figure resized","lost figure","digest changed","transient success","late receipt"])("verifies the separate WeChat cover picker and receipt: %s",async mode=>{
 const {document,HTMLElement,HTMLTextAreaElement,Event}=parseHTML('<html><body><div class="title-editor__input"><div class="ProseMirror">test</div></div><div id="ueditor_0"><div class="ProseMirror">hello</div></div><textarea id="js_description"></textarea><div id="js_cover_area"><div class="select-cover__btn js_cover_btn_area"></div><div class="js_cover_opr"><a class="js_imagedialog">从图片库选择</a></div><div class="js_cover_opr"><a class="js_imagedialog">从图片库选择</a></div><div class="js_cover_null_pop"><a class="js_imagedialog">从图片库选择</a></div></div><button id="save">保存为草稿</button><button id="never">发表</button></body></html>');
 Object.defineProperty(document,"URL",{configurable:true,value:"https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit&type=10&isNew=1"});
 vi.useFakeTimers();
 vi.stubGlobal("document",document);vi.stubGlobal("HTMLTextAreaElement",HTMLTextAreaElement);vi.stubGlobal("Event",Event);
 vi.stubGlobal("DataTransfer",class {files:File[]=[];items={add:(f:File)=>this.files.push(f)}});
 vi.stubGlobal("getComputedStyle",()=>({visibility:"visible",backgroundImage:"none"}));
 const rect=vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockReturnValue({width:100,height:60} as DOMRect);
 const upload=vi.fn(),saved=vi.fn(),sent=vi.fn(),wrongMenu=vi.fn();
 const valid=["success","no hover","remounted input","css thumbnail","confirm crop","no visible history","separate crop","late body","cover replaced","figure resized","late receipt"].includes(mode);
 const badCrop=["foreign confirm","partial crop","unsure crop","ambiguous confirm","changed during crop"].includes(mode);
 const attempted=valid||["no receipt","digest changed","lost figure","transient success"].includes(mode);
 const withFigure=["figure resized","lost figure"].includes(mode);
 if(withFigure){
   document.querySelector("#ueditor_0 .ProseMirror")!.insertAdjacentHTML("beforeend","<img id='fig'>");
   Object.defineProperties(document.querySelector("#fig")!,{complete:{value:true},naturalWidth:{value:1400}});
 }
 if(mode==="hidden receipt")document.body.insertAdjacentHTML("beforeend","<p>昨天手动保存</p>");
 const entry=document.querySelector(".js_cover_null_pop .js_imagedialog")!;
 document.querySelectorAll(".js_cover_opr a").forEach(el=>el.addEventListener("click",wrongMenu));
 if(mode==="no hover") {
   Object.defineProperty(entry,"innerText",{get:()=>""});
   vi.stubGlobal("getComputedStyle",(el:Element)=>({visibility:el===entry?"hidden":"visible",backgroundImage:"none"}));
 }
 if(mode==="already covered") {
   document.querySelector("#js_cover_area")!.insertAdjacentHTML("beforeend",'<div class="js_cover_preview_new"><img></div>');
   Object.defineProperties(document.querySelector("img")!,{complete:{value:true},naturalWidth:{value:1200}});
 }
 if(mode==="ambiguous menu")entry.parentElement!.appendChild(entry.cloneNode(true));
 if(mode==="no picker")entry.remove();
 const trigger=document.querySelector(".select-cover__btn")!;
 Object.assign(trigger,{scrollIntoView:vi.fn()});
 document.querySelector("#never")!.addEventListener("click",sent);
 document.querySelector("#save")!.addEventListener("click",()=>{
   saved();
   const editor=document.querySelector("#ueditor_0 .ProseMirror")!;
   const history=()=>document.body.insertAdjacentHTML("beforeend","<p>12-27 08:20 测试用户网页版 手动保存</p>");
   if(mode==="late body"){
     history();editor.textContent="";
     setTimeout(()=>{editor.textContent="hello"},1800);
   }else if(mode==="cover replaced"){
     history();
     const old=document.querySelector("#js_cover_area")!;
     old.innerHTML="";
     const newCover=old.cloneNode(true) as HTMLElement;
     old.replaceWith(newCover);
     setTimeout(()=>{
       newCover.innerHTML='<div class="js_cover_preview_new"><img></div>';
       Object.defineProperties(newCover.querySelector("img")!,{complete:{value:true},naturalWidth:{value:1080}});
     },1300);
   }else if(withFigure){
     history();editor.querySelector("img")!.remove();
     if(mode==="figure resized")setTimeout(()=>{
       editor.insertAdjacentHTML("beforeend","<img>");
       Object.defineProperties(editor.querySelector("img")!,{complete:{value:true},naturalWidth:{value:1080}});
     },1100);
   }else if(mode==="transient success"){
     history();setTimeout(()=>{editor.textContent="changed"},500);
   }else if(mode==="late receipt")setTimeout(history,19000);
   else if(mode==="digest changed"){history();document.querySelector("textarea")!.value="modified"}
   else if(mode==="no visible history")Object.defineProperty(document,"URL",{value:"https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit&type=10&appmsgid=708"});
   else if(valid)document.body.insertAdjacentHTML("beforeend","<p>12-27 08:10 测试用户网页版 手动保存</p>");
 });
 entry.addEventListener("click",()=>{
  document.body.insertAdjacentHTML("beforeend",'<div class="weui-desktop-dialog">选择图片<div class="weui-desktop-img-picker__list__area"><div class="js_upload_btn_container"><input type="file" accept="image/jpeg"></div></div></div>');
  let dlg=document.querySelector(".weui-desktop-dialog")!;
  const setReady=()=>{
   dlg.innerHTML="<button>下一步</button>";
   dlg.querySelector("button")!.addEventListener("click",()=>{
     if(mode==="separate crop"||mode==="changed during crop"){
       dlg.remove();
       document.body.insertAdjacentHTML("beforeend",'<div class="weui-desktop-dialog"></div>');
       dlg=document.querySelector(".weui-desktop-dialog")!;
       if(mode==="changed during crop")setTimeout(()=>{document.querySelector("#ueditor_0 .ProseMirror")!.textContent="changed"},550);
     }
     if(mode==="confirm crop"||mode==="separate crop"||badCrop){
       dlg.innerHTML=(mode==="foreign confirm"?"确定要继续？":"编辑封面")+"<p>2.35:1 (消息列表、看一看和账号主页)</p>"+(mode==="partial crop"?"":"<p>1:1 (转发卡片)</p>")+
         '<button class="weui-desktop-btn_default">上一步</button><button class="weui-desktop-btn_primary">确认</button>' +
         (mode==="ambiguous confirm" ? '<button class="weui-desktop-btn_primary">确认</button>' : '') +
         (mode==="unsure crop" ? '<div>发表文章</div>' : '');
       if(badCrop)dlg.querySelectorAll("button").forEach(el=>el.addEventListener("click",wrongMenu));
     } else dlg.innerHTML="<button>完成</button>";
     dlg.querySelector(".weui-desktop-btn_primary,button:only-child")!.addEventListener("click",()=>{
       dlg.remove();
       document.querySelector("#js_cover_area")!.insertAdjacentHTML("beforeend",'<div class="js_cover_preview_new"><img></div>');
       const img=document.querySelector("#js_cover_area img")!;
       Object.defineProperties(img,{complete:{value:true},naturalWidth:{value:1080}});
     });
   });
  };
  const onUpload=()=>{
    upload();
    if(mode!=="css thumbnail"){setReady();return}
    dlg.insertAdjacentHTML("beforeend",'<div class="weui-desktop-media-list-wrp"><ul><li><div style="background-image:url(https://a.invalid/cover)" class="weui-desktop-media__thumb"></div><span title="test.jpg">test.jpg</span></li></ul></div>');
    dlg.querySelector("li")!.addEventListener("click",setReady);
  };
  if(mode==="remounted input"){
    setTimeout(()=>{
      const input=dlg.querySelector("input")!;
      input.replaceWith(input.cloneNode(true));
      dlg.querySelector("input")!.addEventListener("change",onUpload);
    },200);
  }else dlg.querySelector("input")!.addEventListener("change",onUpload);
 });
 if(mode==="nonempty")document.querySelector("textarea")!.value="保留";
 try{
  const fn=Function("return ("+finishDraft.toString()+")")();
  const job=fn({platform:"wechat",title:"test",markdown:"hello",images:withFigure?[{}]:[],persist:true,cover:{mime:"image/jpeg",data:"YQ==",name:"test.jpg"},summary:"摘要"});
  await vi.runAllTimersAsync();
  const result=await job;
  expect(sent).not.toHaveBeenCalled();
  expect(wrongMenu).not.toHaveBeenCalled();
  expect(upload).toHaveBeenCalledTimes(attempted||badCrop||mode==="hidden receipt"?1:0);
  expect(saved).toHaveBeenCalledTimes(attempted||mode==="hidden receipt"?1:0);
  expect(document.querySelector("textarea")!.value).toBe(mode==="nonempty"?"保留":mode==="digest changed"?"modified":"摘要");
  expect(result.saved).toBe(valid?true:undefined);
  expect(result.ok).toBe(valid);
 }finally{rect.mockRestore()}
});

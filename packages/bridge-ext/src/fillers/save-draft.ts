import type { FillPayload, FillResult } from "./types";

// Executed in the editor's main frame, so helpers must stay inside this function.
// Save only a draft that still matches the just-filled payload. Never submit a form.
export async function finishDraft(data:FillPayload & {platform:string}): Promise<FillResult> {
  const wait = (ms:number) => new Promise(resolve=>self.setTimeout(resolve,ms));
  const clean = (s:string) => s.replace(/[\u200b\ufeff]/g,"").replace(/\s+/g," ").trim();
  const review = (reason:string):FillResult=>({ok:false,reason:reason+"，请核对当前草稿，勿重复分发"});
  const visible = (el:Element) => {
    const box=el.getBoundingClientRect();
    return !!box.width && !!box.height && !el.closest("[hidden],[aria-hidden=true]") && getComputedStyle(el).visibility!=="hidden";
  };
  const all=(root:ParentNode,selector:string)=>Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(visible);
  const button=(root:ParentNode,pattern:RegExp)=>{
    const matches=all(root,"button,[role=button],a.weui-desktop-btn").filter(el=>
      pattern.test(clean(el.innerText||"")) && !el.matches(":disabled,[aria-disabled=true],.weui-desktop-btn_disabled") &&
      !el.closest("form") && !/发表|发布|发送|删除|丢弃|discard|post now/i.test(el.innerText));
    return matches.length===1?matches[0]:undefined;
  };
  const poll=async (test:()=>boolean, rounds=40)=>{
    for(let i=0;i<rounds;i++){if(test())return true;await wait(250)}
    return test();
  };
  const expected=clean(data.title && !data.markdown.trimStart().startsWith(data.title)
    ? data.title+"\n\n"+data.markdown:data.markdown);
  const saved:FillResult={ok:true,saved:true};
  if(data.platform==="x"){
    if(!["x.com","twitter.com"].includes(location.hostname)||!location.pathname.startsWith("/compose/"))return review("X 不在独立撰写页");
    const box=document.querySelector<HTMLElement>('[role=dialog] [data-testid="tweetTextarea_0"]');
    const modal=box?.closest<HTMLElement>('[role=dialog]');
    const close=modal?.querySelector<HTMLElement>('button[data-testid="app-bar-close"]');
    if(!box||!modal||!close||!expected||clean(box.innerText)!==expected||!visible(close)||modal.querySelector('[data-testid="tweetTextarea_1"]'))return review("X 编辑区已变化");
    const same=()=>box.isConnected && clean(box.innerText)===expected &&
      Array.from(modal.querySelectorAll<HTMLImageElement>('[data-testid="attachments"] img')).filter(i=>i.complete && i.naturalWidth && i.getBoundingClientRect().width>=46).length===(data.images?.length??0);
    if(!same() || !await poll(()=>!modal.querySelector('[data-testid="attachments"] [role=progressbar]') || !data.images?.length,20) || !same())
      return review("X 图片或正文发生变化");
    const notices=()=>all(document,'[role=alert],[data-testid="toast"],[role=status]').map(el=>clean(el.innerText));
    const prior=notices();
    if(all(document,'[role=alertdialog],[data-testid="confirmationSheetDialog"]').length)return review("X 已有其他对话框");
    close.click();
    const dialog=()=>all(document,'[role=alertdialog],[data-testid="confirmationSheetDialog"],[role=dialog]').find(el=>
      /save (?:this |your )?(?:post|tweet|draft)|save (?:as|to) drafts?|保存.*(草稿|帖子|推文)|儲存.*(草稿|貼文)/i.test(clean(el.innerText)));
    if(!await poll(()=>!!dialog(),20))return review("X 未出现保存草稿确认框");
    const prompt=dialog();
    const confirm=prompt && button(prompt,/^(Save|Save draft|Save as draft|保存|保存草稿|存为草稿|儲存|儲存草稿)$/i);
    if(!confirm || (box.isConnected && box.innerText && clean(box.innerText)!==expected))return review("X 未识别唯一保存操作");
    confirm.click();
    if(await poll(()=>notices().some(s=>!prior.includes(s) && /(?:post|tweet|draft).{0,20}(?:was |has been )?saved|saved to drafts|已保存|已存入草稿|已儲存/i.test(s) && !/not saved|couldn|failed|失败|无法/i.test(s)),24))return saved;
    return review("X 已请求保存，未收到平台确认");
  }
  if(data.platform==="weibo"){
    if(location.hostname!=="weibo.com")return review("微博页面发生变化");
    const modal=document.querySelector<HTMLElement>(".woo-modal-main .wbpro-layer");
    const box=modal?.querySelector<HTMLTextAreaElement>("textarea");
    if(!modal||!box||clean(box.value)!==expected)return review("微博正文读回不一致");
    const save=button(modal,/^(存草稿|保存草稿|保存为草稿)$/);
    if(!save)return {ok:true}; // Native quick compose often has no save action. Keep it open.
    const ack=()=>all(document,"[role=alert],.woo-toast-main").some(el=>/已存入草稿|草稿保存成功|已保存到草稿箱/.test(el.innerText));
    if(ack())return {ok:true};
    save.click();
    return await poll(ack,24)?saved:review("微博未收到保存确认");
  }
  if(data.platform!=="wechat")return {ok:true};
  const url=new URL(document.URL);
  if(url.origin!=="https://mp.weixin.qq.com"||url.pathname!=="/cgi-bin/appmsg"||
     url.searchParams.get("action")!=="edit"||url.searchParams.get("isNew")!=="1"||
     url.searchParams.has("appmsgid")||url.searchParams.get("type")!=="10")return review("已跳过非新建公众号文章");
  const article=()=>document.querySelector<HTMLElement>("#ueditor_0 .ProseMirror,.mock-iframe-body .ProseMirror");
  const original=clean(article()?.innerText??"");
  const intact=()=>{
    const doc=article();
    return !!doc && !!original && clean(doc.innerText)===original &&
      clean(document.querySelector<HTMLElement>(".title-editor__input .ProseMirror")?.innerText??"")===clean(data.title) &&
      Array.from(doc.querySelectorAll("img")).filter(i=>i.complete && i.naturalWidth>32).length===(data.images?.length??0);
  };
  if(!intact())return review("公众号文章已切换");
  const digest=document.querySelector<HTMLTextAreaElement>("textarea#js_description");
  const summary=data.summary?.trim();
  if(summary){
    if(!digest || (digest.value.trim() && digest.value.trim()!==summary))return review("公众号摘要非空或输入框不可用");
    if(!digest.value.trim()){
      const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
      if (!descriptor?.set) return review("无法写入摘要");
      digest.focus();
      descriptor.set.call(digest, summary);
      digest.dispatchEvent(new Event("input",{bubbles:true}));
      digest.dispatchEvent(new Event("change",{bubbles:true}));
      digest.blur();
      await wait(350);
    }
    if(digest.value.trim()!==summary)return review("公众号摘要读回失败");
  }
  const cover=document.querySelector<HTMLElement>("#js_cover_area");
  const hasCover=()=>{
    // Saving can replace the entire cover panel, including its preview.
    const current=document.querySelector<HTMLElement>("#js_cover_area");
    return !!current && all(current,".js_cover_preview,.js_cover_preview_new,.js_cover_preview_square,.select-cover__preview,.js_cover_preview_primary").some(el=>{
      const img=el.querySelector("img");
      return (img?.complete && img.naturalWidth>32) || [el,...Array.from(el.querySelectorAll<HTMLElement>("[style]"))].some(node=>getComputedStyle(node).backgroundImage.includes("https://"));
    });
  };
  if(data.cover){
    if(!cover||!visible(cover)||hasCover()||!intact())return review("公众号封面已有内容或编辑区改变");
    const file=data.cover;
    if(!/^image\/(png|jpeg|webp)$/.test(file.mime))return review("不支持的封面格式");
    // Use only the picker opened from this new article's *empty* cover.
    // Never click an item that existed before this upload.
    const dialogs=()=>all(document,".weui-desktop-dialog,[role=dialog],.dialog");
    const trigger=cover.querySelector<HTMLElement>(".select-cover__btn.js_cover_btn_area");
    // The empty-cover menu is CSS :hover only. Its item has no innerText until a
    // real pointer enters. Match its static label inside the empty-cover slot,
    // never either of the two identical links for modifying existing covers.
    if(!trigger || !visible(trigger) || dialogs().length)return review("公众号封面入口被遮挡");
    trigger.scrollIntoView({block:"center"});
    const menu=()=>Array.from(cover.querySelectorAll<HTMLAnchorElement>(".js_cover_null_pop a.js_imagedialog"))
      .filter(a=>clean(a.textContent??"")==="从图片库选择" && !a.matches("[aria-disabled=true],.disabled"));
    if(!await poll(()=>menu().length===1,12))return review("未找到唯一的空封面图片库入口");
    const [choose]=menu();
    if(!choose || !intact() || hasCover() || !visible(trigger) || dialogs().length)return review("文章或封面已变化");
    choose.click();
    const picker=()=>dialogs().find(d=>d.innerText.includes("选择图片")&&d.querySelector(".weui-desktop-img-picker__list__area"));
    const input=()=>picker()?.querySelector<HTMLInputElement>('.js_upload_btn_container input[type="file"][accept*="image"]');
    if(!await poll(()=>!!input()&&!input()?.disabled,48))return review("未找到封面本地上传入口");
    const sheet=picker()!;
    const next=()=>button(sheet,/^下一步$/);
    const list=()=>sheet.querySelector<HTMLElement>(".weui-desktop-media-list-wrp");
    const rows=()=>Array.from(list()?.querySelectorAll<HTMLElement>("li,.weui-desktop-img-picker__item,.weui-desktop-media__item")??[]);
    const thumb=(row:HTMLElement)=>row.querySelector<HTMLElement>("img,.weui-desktop-media__thumb,[style*='background-image']");
    const key=(row:HTMLElement)=>{
      const el=thumb(row);
      return el?.getAttribute("src")||el?.style.backgroundImage||"";
    };
    await wait(750);
    // WebUploader can rebuild its native file input while the dialog is loading.
    const upload=input();
    if(!upload || upload.disabled || !sheet.contains(upload) || next() || !intact() || hasCover())
      return review("请核对图片库中的已有选择");
    const previous=rows();
    const before=new Set(previous.map(key));
    const existingNames=new Set(previous.map(row=>row.innerText.trim()));
    const transfer=new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(atob(file.data),c=>c.charCodeAt(0))],file.name,{type:file.mime}));
    upload.files=transfer.files;
    upload.dispatchEvent(new Event("change",{bubbles:true}));
    let selected=false;
    let advanced=false;
    let finished=false;
    let stable=0;
    // The live cropper is sometimes a new modal rather than a step inside the picker.
    // Never interpret a bare "确认" as a crop action outside the dual-format editor.
    const cropAction=(el:HTMLElement)=>{
      const text=clean(el.innerText||"");
      if(!advanced || !visible(el) || /发表|群发|发布|删除|丢弃|发送|授权/.test(text) ||
         el.querySelector('[aria-busy=true]') || button(el,/^下一步$/))return;
      const done=button(el,/^完成$/);
      if(done && (el===sheet || /裁剪|裁切|调整封面|编辑封面|设置封面/.test(text)))return done;
      if(!el.matches(".weui-desktop-dialog") || !text.startsWith("编辑封面") ||
         !/2\.35\s*[:：]\s*1/.test(text) || !/(?:^|\D)1\s*[:：]\s*1(?:\D|$)/.test(text) ||
         !button(el,/^上一步$/))return;
      const confirm=button(el,/^确认$/);
      if(confirm?.matches("button.weui-desktop-btn_primary"))return confirm;
    };
    for(let i=0;i<120;i++){
      await wait(350);
      if(!intact())return review("公众号上传封面时文章发生变化");
      const open=dialogs();
      if(!sheet.isConnected && open.length && !advanced)return review("封面选图页面发生变化");
      const crops=open.filter(el=>cropAction(el));
      const crop=crops.length===1?crops[0]:undefined;
      if(crop && !finished){
        await wait(800);
        if(!intact() || (summary && digest?.value.trim()!==summary))return review("封面裁剪时文章发生变化");
        const previews=Array.from(crop.querySelectorAll("img")).filter(img=>visible(img)&&img.getBoundingClientRect().width>60);
        if(previews.some(img=>!img.complete||!img.naturalWidth))continue;
        const done=crop.isConnected && dialogs().filter(el=>cropAction(el)).length===1 && cropAction(crop);
        if(done){finished=true;done.click()}
        continue;
      }
      if(!advanced && !finished && sheet.isConnected && visible(sheet)){
        const proceed=next();
        if(proceed && i>=2){
          advanced=true;
          proceed.click();
          continue;
        }
        // WebUploader usually auto-selects the single new image. If it doesn't,
        // select only a unique upload matching the supplied name, never a gallery index.
        if(!selected && i>=10 && !proceed){
          const stem=file.name.replace(/\.[^.]+$/,"");
          const fresh=rows().filter(row=>{
            const node=thumb(row);
            if(!node || !visible(node) || !key(row) || before.has(key(row)) || existingNames.has(row.innerText.trim()))return false;
            const labels=[node.title,node.getAttribute("alt"),row.innerText,row.title,
              ...Array.from(row.querySelectorAll("[title]"),e=>e.getAttribute("title"))];
            return !!stem && labels.some(s=>s?.trim()===file.name||s?.trim()===stem);
          });
          if(fresh.length===1 && !fresh[0]!.matches(".selected,.is-selected,[aria-selected=true]")){
            selected=true;
            thumb(fresh[0]!)?.click();
          }
        }
      }
      stable=hasCover()&&!open.length?stable+1:0;
      if(stable>=3)break;
    }
    if(stable<3)return review(finished?"公众号封面预览未确认":advanced?"公众号封面待确认裁剪":"请在图片库核对本次上传的封面");
  }
  if(!data.persist)return {ok:true};
  const valid=()=>intact()&&(!summary||document.querySelector<HTMLTextAreaElement>("#js_description")?.value.trim()===summary)&&(!data.cover||hasCover());
  if(!valid()||all(document,".weui-desktop-dialog,[role=dialog]").length)return review("公众号保存前图文未稳定");
  const save=button(document,/^保存为草稿$/);
  if(!save)return review("未找到可用的保存为草稿按钮");
  const history=()=>document.body.innerText.match(/.{0,24}手动保存/g)??[];
  const old=history().join("|");
  const receipt=()=>all(document,'[role=alert],.weui-desktop-toast,.weui-desktop-tips,.tips_global').some(el=>/已保存|保存成功|已存入草稿/.test(el.innerText));
  const hadReceipt=receipt();
  save.click();
  const gotDraftId=()=>{
    const page=new URL(document.URL);
    return page.origin===url.origin && page.pathname===url.pathname && page.searchParams.get("action")==="edit" &&
      /^[1-9]\d*$/.test(page.searchParams.get("appmsgid")??"");
  };
  // A receipt can arrive before the editor finishes remounting and replacing
  // the pasted file with the platform's resized copy. Never resubmit here.
  let acknowledged=false;
  let consistent=0;
  const ok=await poll(()=>{
    if(!acknowledged){
      const current=history();
      acknowledged=gotDraftId() || (current.length>0 && current.join("|")!==old) || (!hadReceipt && receipt());
    }
    if(!acknowledged)return false;
    const page=new URL(document.URL);
    const samePage=page.origin===url.origin && page.pathname===url.pathname && page.searchParams.get("action")==="edit";
    consistent=samePage && valid() ? consistent+1 : 0;
    return consistent>=7;
  },120);
  if(ok)return saved;
  if(!acknowledged)return review("公众号已请求保存，尚未收到新草稿编号或保存回执");
  if(summary && document.querySelector<HTMLTextAreaElement>("#js_description")?.value.trim()!==summary)
    return review("收到公众号保存回执，但摘要读回不一致");
  if(data.cover && !hasCover())return review("收到公众号保存回执，但封面未稳定显示");
  return review("收到公众号保存回执，但标题、正文或配图未稳定显示");
}

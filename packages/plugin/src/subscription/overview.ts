import {Modal,Setting,type App} from "obsidian";
import {brandLine} from "../brand";
import {tr} from "../i18n";
import {resolveAccessFromData} from "./client";

export class AccessOverview extends Modal {
  constructor(app:App,private readonly data:unknown){super(app)}
  onOpen(){
    const a=resolveAccessFromData(this.data);
    this.modalEl.addClass("gz-order-modal");
    brandLine(this.titleEl,tr("稿舟订单与授权","稿舟 · Orders and access"));
    const root=this.contentEl;
    const paid=a.source==="subscription";
    const plan=a.source==="trial"?tr("Pro 试用","Pro trial"):paid?"Pro":tr("免费版","Free");
    root.createEl("p",{cls:"gz-order-status",text:plan+" · "+(a.tier==="pro"?tr("10 个平台","10 platforms"):tr("6 个平台","6 platforms"))});
    root.createDiv({cls:"gz-group-title",text:tr("当前权益","Your access")});
    if(a.source==="trial")new Setting(root).setName(tr("剩余试用时间","Trial remaining")).setDesc(tr(a.remainingTrialDays+" 天，结束后不扣费。",a.remainingTrialDays+" days. No automatic charge."));
    if(a.source==="subscription"){
      new Setting(root).setName(tr("订阅编号","Subscription ID")).setDesc("…"+a.subId.slice(-8));
      new Setting(root).setName(tr("到期时间","Subscription ends")).setDesc(a.periodEnd?new Date(a.periodEnd).toLocaleString():tr("长期有效","Lifetime"));
      new Setting(root).setName(tr("离线票据有效期","Offline access until")).setDesc(new Date(a.ticketExp).toLocaleString());
    }
    new Setting(root).setName(tr("订单记录","Orders")).setDesc(paid?tr("请向签发授权的服务方查询账单与设备。","Contact your license provider for billing and device details."):tr("暂无订单。公测版未开放付费购买，试用不产生订单。","No orders. Checkout is disabled in the beta. Trials do not create orders."));
    root.createEl("p",{cls:"gz-hint",text:tr("笔记和已生成的草稿会留在你的笔记库中。","Notes and generated drafts stay in your vault.")});
    new Setting(root).addButton(b=>b.setButtonText(tr("返回订阅中心","Back to plan")).setCta().onClick(()=>this.close()));
  }
}

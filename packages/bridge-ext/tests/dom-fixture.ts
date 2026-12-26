// Model the browser global shared by worker scripts and injected page scripts.
Object.defineProperty(globalThis,"self",{value:globalThis,configurable:true});
import { DOMParser } from "linkedom";

Object.defineProperty(globalThis, "DOMParser", { value: DOMParser, configurable: true });

export function richEditor() {
  const doc = new DOMParser().parseFromString("<html><body></body></html>", "text/html");
  const editor = doc.createElement("div");
  return {
    tagName: "DIV",
    get innerHTML() { return editor.innerHTML; },
    replaceChildren(...nodes: Node[]) { editor.replaceChildren(...nodes); },
  };
}

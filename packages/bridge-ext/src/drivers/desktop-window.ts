/** A minimized Chrome window reports 0x0. Both sites then omit the desktop composer.
 * Open the requested editor in its own window without resizing any user window.
 */
export async function ensureDesktopEditor(url: string): Promise<number | undefined> {
  if (typeof chrome === "undefined" || !chrome.windows?.getLastFocused) return undefined;
  const current = await chrome.windows.getLastFocused({windowTypes:["normal"]});
  if (current.state !== "minimized" && (current.width == null || current.width >= 1100)) return undefined;
  const next = await chrome.windows.create({type:"normal",state:"maximized",focused:true,url});
  const id = next?.tabs?.[0]?.id;
  if (id == null) throw Error("无法打开桌面撰写窗口，请将 Chrome 恢复为正常大小再试");
  return id;
}

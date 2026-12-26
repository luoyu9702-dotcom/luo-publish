import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const brand = resolve(root,"brand");
const svg = readFileSync(resolve(brand,"gaozhou.svg"),"utf8");
const dir = resolve(root, "packages/bridge-ext/icons");
mkdirSync(dir,{recursive:true});
for(const width of [16,32,48,128,256,512,1024]) {
  const image = new Resvg(svg, {fitTo:{mode:"width",value:width}}).render().asPng();
  writeFileSync(resolve(brand, `gaozhou-${width}.png`),image);
  if ([16,48,128].includes(width)) writeFileSync(resolve(dir,`icon${width}.png`), image);
}

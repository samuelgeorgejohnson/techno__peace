import { defineConfig, type Plugin } from "vite";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";

function offlineShell(): Plugin {
  return {name:"technopeace-offline-shell",apply:"build",enforce:"post",
    generateBundle(_options,bundle) {
      const publicFiles=["/manifest.webmanifest","/assets/logo/technopeace-dove.svg","/recorder-worklet.js"];
      const assets=Object.keys(bundle).filter(name=>!name.endsWith(".map")).map(name=>"/"+name);
      const files=[...new Set(["/index.html",...assets,...publicFiles])].sort();
      const template=readFileSync(new URL("./service-worker.js",import.meta.url),"utf8");
      const hash=createHash("sha256").update(template).update(JSON.stringify(files));
      for(const file of publicFiles)hash.update(readFileSync(new URL("./public"+file,import.meta.url)));
      const cache="technopeace-shell-"+hash.digest("hex").slice(0,16);
      this.emitFile({type:"asset",fileName:"sw.js",source:template.replace("__CACHE_ID__",JSON.stringify(cache)).replace("__PRECACHE_LIST__",JSON.stringify(files))});
    }
  };
}
export default defineConfig({
  plugins: [react(), tsconfigPaths(),offlineShell()],
});

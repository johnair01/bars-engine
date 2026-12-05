async function main() {
 const path = await import('node:path');
 const { createRequire } = await import('node:module');
 const { pathToFileURL } = await import('node:url');
 const tsEntry = createRequire(__filename).resolve(path.resolve('node_modules/typescript'));
 const { default: ts } = await import(pathToFileURL(tsEntry).href);
 const root=process.cwd();
 const config=ts.readConfigFile('tsconfig.json',ts.sys.readFile);
 if(config.error) throw Error(ts.flattenDiagnosticMessageText(config.error.messageText,'\n'));
 const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,root);
 if(parsed.errors.length) throw Error(ts.formatDiagnosticsWithColorAndContext(parsed.errors,{getCanonicalFileName:x=>x,getCurrentDirectory:()=>root,getNewLine:()=> '\n'}));
 const mode=process.argv[2];
 const roots=mode==='root'?parsed.fileNames:mode==='core'?['src/lib/work/execution-access.ts','src/lib/work/execution-access.test.ts','src/app/api/work/execution/route.ts']:mode==='mcp'?['src/app/api/mcp/route.ts']:null;
 if(!roots) throw Error('unknown scope');
 const start=Date.now();
 const program=ts.createProgram(roots,{...parsed.options,incremental:false});
 const files=program.getSourceFiles();
 const counts={};
 for(const f of files){const rel=path.relative(root,f.fileName);const key=rel.startsWith('node_modules/')?'node_modules':rel.split('/').slice(0,2).join('/');counts[key]=(counts[key]||0)+1;}
 console.log(JSON.stringify({mode,roots:roots.length,closure:files.length,groups:counts,elapsedMs:Date.now()-start,rssBytes:process.memoryUsage().rss}));
 if(mode!=='root'){
  const diagnostics=ts.getPreEmitDiagnostics(program);
  console.log(ts.formatDiagnosticsWithColorAndContext(diagnostics,{getCanonicalFileName:x=>x,getCurrentDirectory:()=>root,getNewLine:()=> '\n'}));
  console.log(JSON.stringify({mode,errors:diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,elapsedMs:Date.now()-start,peakRssKiB:process.resourceUsage().maxRSS}));
  if(diagnostics.some(d=>d.category===ts.DiagnosticCategory.Error))process.exitCode=1;
 }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

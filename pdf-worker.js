let runtime;
async function init(){
 if(!runtime)runtime=(async()=>{importScripts('https://cdn.jsdelivr.net/pyodide/v0.27.7/full/pyodide.js');let p=await loadPyodide();await p.loadPackage('micropip');await p.runPythonAsync("import micropip\nawait micropip.install(['pypdf==5.4.0','reportlab==4.4.0'])");let r=await fetch('./pdf_engine.py');if(!r.ok)throw Error('PDF engine unavailable');await p.runPythonAsync(await r.text());return p})();
 return runtime;
}
self.onmessage=async e=>{try{let p=await init();p.globals.set('raw_input',e.data.bytes);p.globals.set('changes_input',JSON.stringify(e.data.changes));let result=await p.runPythonAsync("import json\nmodify_pdf(raw_input.to_py(), json.loads(changes_input))");let bytes=result.toJs();result.destroy();self.postMessage({bytes},[bytes.buffer]);}catch(err){self.postMessage({error:String(err.message||err)})}};

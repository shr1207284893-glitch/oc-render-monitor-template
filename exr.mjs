import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
const exec=promisify(execFile);
let busy=false;
export async function inspect(here,file,layer){
 if(busy)throw Object.assign(new Error('通道正在读取，请稍后重试'),{code:'BUSY'});
 busy=true;
 try{
  const args=[path.join(here,'inspect_exr.py'),file,...(layer===null?['list']:['image',layer])];
  const result=await exec(process.env.EXR_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),args,{windowsHide:true,timeout:45000,maxBuffer:32*1024*1024,encoding:'buffer'});
  return result.stdout;
 }finally{busy=false}
}


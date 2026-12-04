import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run=promisify(execFile);

export async function chooseDirectory() {
  const args=process.platform==='darwin'
    ? ['osascript',['-e','POSIX path of (choose folder with prompt "选择项目或代码目录")']]
    : process.platform==='win32'
      ? ['powershell.exe',['-NoProfile','-STA','-Command',"[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.FolderBrowserDialog; if($d.ShowDialog() -eq 'OK') { [Console]::Write($d.SelectedPath) }"]]
      : ['zenity',['--file-selection','--directory','--title=选择项目或代码目录']];
  try {return (await run(...args,{timeout:120000,windowsHide:true})).stdout.trim();}
  catch(e){
    if(e.stderr?.includes('(-128)') || (process.platform==='linux' && e.code===1)) return '';
    throw Error('系统目录选择器不可用，可输入完整目录路径');
  }
}

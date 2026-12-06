// The CLI transcript may include prompts, command lines and credentials. Only
// return recognised diagnostics, never the transcript or execFile's message.
export function codexFailure(error,fallback){
  if(error?.workbenchCodex)return error;
  const stderr=String(error?.stderr||'');
  const version=stderr.match(/^OpenAI Codex(?: CLI)? v?(\d+\.\d+\.\d+(?:[-.][\w.-]+)?)/mi)?.[1];
  const cli=version?'Codex CLI '+version:'Codex CLI';
  const diagnostics=stderr.split(/\r?\n/).filter(line=>/^\s*error:/i.test(line)).reverse();
  for(const line of diagnostics){
    const detail=line.replace(/^\s*error:\s*/i,'');
    let message=detail,code='';
    if(detail.startsWith('{')){
      try{
        const parsed=JSON.parse(detail);
        message=String(parsed.error?.message||'');
        code=parsed.error?.code;
      }catch{continue}
    }
    if(code==='model_not_found'||/model .{1,120}(?:not supported|not available|does not exist|not found)/i.test(message)){
      const name=message.match(/['"`]([a-z\d][a-z\d._-]{0,79})['"`]\s+model\b/i)?.[1]||message.match(/model\s+['"` ]*([a-z\d][a-z\d._-]{0,79})['"` ]+is\b/i)?.[1];
      const model=name&&!name.startsWith('sk-')?'模型「'+name+'」':'当前模型';
      const account=/ChatGPT account/i.test(message)?'当前 ChatGPT 账号':'当前登录方式';
      const reason=cli+' 无法通过'+account+'使用'+model;
      return Object.assign(new Error(reason+'。请更新工作台使用的 Codex CLI，或将 Codex 用户配置 config.toml 中的 model 改为当前账号可用的模型，然后重试。'),{workbenchCodex:true,code:'CODEX_MODEL_UNAVAILABLE',reason,model:name});
    }
    if(/unexpected argument|unrecognized (?:option|subcommand)|unknown (?:option|feature|subcommand)/i.test(message))
      return new Error('工作台调用的 '+cli+' 不支持这次操作所需的命令或参数。请更新这份 Codex CLI，然后重试。');
    if(/^(?:invalid_api_key|not_authenticated|token_expired)$/.test(code)||/401 unauthorized|not logged in|please (?:log|sign) in|authentication token (?:has expired|is invalid)/i.test(message))
      return new Error('工作台调用的 '+cli+' 未通过身份验证。请在这台电脑上运行 codex login status 检查登录状态，再用 codex login 重新登录。');
  }
  return new Error(fallback);
}

// codeming-mcp —— 把启动器的统一能力层（42 工具/技能库/知识库/浏览器/密码库/媒体AI）
// 以标准 MCP server（stdio, JSON-RPC 2.0）暴露给任意 MCP 客户端运行时：
//   pi / DeepSeek Harness / Hermes / OpenClaw / Claude / Codex …
//
// 启动：node server/mcp-server.js   （由各运行时的 MCP 客户端 spawn）
// 注册示例：
//   hermes mcp add codeming --command node --args <本项目>/server/mcp-server.js
//   pi mcp add codeming -- node <本项目>/server/mcp-server.js
//
// 安全：沿用 tools.js 的准则——删除类操作必须宿主确认回调放行；
// MCP 场景没有交互 UI，confirm 回调一律返回 false（拒绝删除，安全优先）。
'use strict';

const readline = require('readline');
const { executeTool } = require('./lib/tools.js');
const { TOOLS } = require('./lib/llm.js');

const SERVER_INFO = { name: 'codeming-launcher', version: '0.1.0' };
// 客户端版本未知时的兜底协议版本（日期式版本号）
const DEFAULT_PROTOCOL_VERSION = '2025-06-18';

// OpenAI function 格式 → MCP tools/list 格式
const MCP_TOOLS = TOOLS.map((t) => ({
  name: t.function.name,
  description: t.function.description,
  inputSchema: t.function.parameters || { type: 'object', properties: {} },
}));

// MCP 场景的执行选项：日志走 stderr，删除一律拒绝，开外部链接为空操作
const EXEC_OPTS = {
  log: (line) => process.stderr.write('[codeming-mcp] ' + line + '\n'),
  confirmDelete: async () => false,
  confirmDeleteCommand: async () => false,
  openExternal: () => {},
};

function rpcResult(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}

function rpcError(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n');
}

async function handleRequest(msg) {
  const { id, method, params } = msg;

  if (method === 'initialize') {
    const requested = params && params.protocolVersion;
    const protocolVersion = /^\d{4}-\d{2}-\d{2}$/.test(String(requested)) ? requested : DEFAULT_PROTOCOL_VERSION;
    return rpcResult(id, {
      protocolVersion,
      capabilities: { tools: {} },
      serverInfo: SERVER_INFO,
    });
  }

  if (method === 'ping') return rpcResult(id, {});

  if (method === 'tools/list') {
    return rpcResult(id, { tools: MCP_TOOLS });
  }

  if (method === 'tools/call') {
    const name = params && params.name;
    const args = (params && params.arguments) || {};
    if (!TOOLS.some((t) => t.function.name === name)) {
      return rpcError(id, -32602, '未知工具: ' + name);
    }
    try {
      const text = await executeTool(name, args, EXEC_OPTS);
      return rpcResult(id, { content: [{ type: 'text', text: String(text) }] });
    } catch (e) {
      // 工具执行抛异常：按 MCP 约定返回 isError 内容块，而不是协议错误
      return rpcResult(id, {
        content: [{ type: 'text', text: '工具执行出错：' + (e && e.message ? e.message : String(e)) }],
        isError: true,
      });
    }
  }

  // 声明不支持 resources/prompts，但返回空列表比报错对客户端更友好
  if (method === 'resources/list') return rpcResult(id, { resources: [] });
  if (method === 'prompts/list') return rpcResult(id, { prompts: [] });

  return rpcError(id, -32601, 'Method not found: ' + method);
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const s = line.trim();
  if (!s) return;
  let msg;
  try {
    msg = JSON.parse(s);
  } catch {
    return rpcError(null, -32700, 'Parse error');
  }
  // notification（无 id）不需要应答
  if (msg && msg.id === undefined && String(msg.method || '').startsWith('notifications/')) return;
  if (!msg || typeof msg.method !== 'string') return;
  handleRequest(msg).catch((e) => rpcError(msg.id, -32603, 'Internal error: ' + e.message));
});
rl.on('close', () => process.exit(0));

process.stderr.write('[codeming-mcp] ready, tools=' + MCP_TOOLS.length + '\n');

import express from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const app = express();
app.use(express.json({ limit: '10mb' }));

// 设置全局响应编码为 UTF-8
app.use((req, res, next) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  next();
});

// 自动从你运行的命令行里抓取你想套壳的任意三方命令
// 例如: node gateway.js npx.cmd -y @modelcontextprotocol/server-filesystem D:\mcp-test-dir
const [cmd, ...cmdArgs] = process.argv.slice(2);

if (!cmd) {
    console.error("错误：请传入要代理的 MCP 启动命令！");
    process.exit(1);
}

console.log(`正在调起本地 stdio MCP: ${cmd} ${cmdArgs.join(' ')}`);

// 初始化 Windows 友好的 stdio 客户端传输层
const transport = new StdioClientTransport({
    command: cmd,
    args: cmdArgs
});

const client = new Client({ name: "universal-gateway", version: "1.0.0" }, { capabilities: {} });
await client.connect(transport);
console.log("🚀 成功与第三方 stdio MCP 服务建立管道连接！");

// 动态将读取到的 MCP Tools 翻译为标准的 OpenAPI 描述
app.get('/openapi.json', async (req, res) => {
    try {
        const tools = await client.listTools();
        const paths = {};
        
        tools.tools.forEach(tool => {
            paths[`/tools/${tool.name}`] = {
                post: {
                    summary: tool.description,
                    requestBody: { content: { 'application/json': { schema: tool.inputSchema } } },
                    responses: { 200: { description: '成功' } }
                }
            };
        });

        res.json({
            openapi: "3.0.0",
            info: { title: "Universal MCP Gateway", version: "1.0.0" },
            paths: paths
        });
    } catch (e) {
        res.status(500).json({ error: "拉取工具清单失败: " + e.message });
    }
});

// 路由转发：将 Cline 的 Skill HTTP 请求无缝送入 stdio 管道
app.post('/tools/:name', async (req, res) => {
    try {
        // 确保请求体正确解析为 UTF-8
        const args = req.body;
        const result = await client.callTool({ name: req.params.name, arguments: args });
        
        // MCP SDK 返回的内容可能是缓冲分块，需要提取文本并确保编码正确
        if (result.content) {
            const processedContent = result.content.map(chunk => {
                if (chunk.type === 'text' && chunk.text) {
                    // 确保文本是 UTF-8 字符串（处理可能的 Buffer）
                    const text = typeof chunk.text === 'string' 
                        ? chunk.text 
                        : Buffer.from(chunk.text).toString('utf-8');
                    return { ...chunk, text };
                }
                return chunk;
            });
            result.content = processedContent;
        }
        
        res.json(result);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

app.listen(8000, () => {
    console.log("\n========================================================");
    console.log("✅ 网关已完全启动！");
    console.log("👉 请在浏览器访问查看 Swagger 说明书: http://localhost:8000/openapi.json");
    console.log("========================================================\n");
});

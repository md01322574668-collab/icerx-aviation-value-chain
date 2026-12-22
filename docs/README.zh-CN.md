# ICERX 航空价值链研究终端

[English](../README.md) · [在线免 Key 演示](https://md01322574668-collab.github.io/icerx-aviation-value-chain/) · [数据口径](../DATA.md) · [模型与部署](research-console.md) · [送审清单](reviewer-checklist.md) · [发版验收](release-readiness.md)

ICERX 是一个以证据为先的源码可见的民航研究工具。它能对比同一版公开目录里的国家级民航基础设施收录情况、浏览航空产业链环节，或使用自带的大模型提出有明确数据口径的问题。每个数字都应能说明来源、版本和统计边界。

![15 秒真实免 Key 操作：对比加澳、查看假设桑基图、回放报告并核对出处](assets/demo-v1.gif)

[查看静态截图](assets/coverage-v3.png)

[查看标明假设口径的桑基图实拍](assets/illustrative-sankey-v3.png)。录屏来自真实浏览器的免 Key 界面，不是模型生成或实时输出。

## 体验方式

| 模式 | 数据与能力 | 限制 |
| --- | --- | --- |
| 公开演示 / 本地免 Key | 16 国真实冻结版、关系图、证据检查、可复现回放与导出 | 不向模型发送请求，不展示实时数据 |
| 完整研究终端 | 自带模型、Pi Agent、受限技能、国家级聚合 API | 不提供具体机场实时运行状态和飞行决策信息 |
| 本地 MCP | 只读国家级工具，经标准输入输出接入支持 MCP 的客户端 | 不执行命令，也不能访问任意 URL 或文件 |
| 快照与命令行 | 比较实际归档的两个目录版本；保留缺失值 | 目录变化不等于实际设施或客流变化 |
| 商业情景 | 对用户明确给出的成本结构和油价假设做定量试算 | 假设不是观测，不代表 IATA 票价分账或个别企业利润 |

安装 Node.js 24 后，在仓库根目录运行：

```sh
npm --prefix web ci
npm --prefix web run build
npm --prefix web run preview
```

打开命令输出的本地地址。首次构建需下载依赖。Linux/macOS 也可执行
`./scripts/demo.sh`。公开 Pages 和本地冻结版都不需要密钥。覆盖度页面另有两张
可按需展开的历史数据表：NOAA 美国本土 48 州月均温（2020–2024）、
BTS 全国定期客运登机人次（2024–2025）。两者有来源及校验值，不代表机场实时天气、拥堵或延误。

## 启动完整研究环境

使用 Docker Compose 2.24+：

```sh
docker compose -f deploy/compose.yml up --build --wait
```

打开 `http://127.0.0.1:8080`。首次构建下载依赖，不承诺固定启动耗时。
容器默认仅向本机发布前端端口；模型和数据服务留在内部网络。
如需模型问答，先复制 `.env.example` 为 `.env`，复制
`agent/config/research.example.json` 为 `agent/config/research.local.json`。
JSON 里选择供应商、模型和风格，密钥只放在服务端环境。默认一个研究模型，
也可增加独立复核模型。兼容端点需要支持工具调用，建议先用已知可用的小问题验收。

不使用 Docker 时，开三个终端：

```sh
# 终端 1：数据服务
python -m venv .venv
. .venv/bin/activate
python -m pip install .
uvicorn icerx_data.api.app:app --host 127.0.0.1 --port 8000

# 终端 2：Node Agent（先配置模型或只测回放）
npm --prefix agent ci
npm --prefix agent start

# 终端 3：页面
npm --prefix web ci
npm --prefix web run dev
```

Windows 使用对应的 `.venv\Scripts\Activate.ps1`。浏览器只显示可核对的阶段和证据，
不展示模型内部推理。运行模型的进度与已验证之后的报告文本分开发送；
上游失败不会自动返回一份看似实时的回放报告。

## 数据、快照与命令行

```sh
aviation-value-chain --country AU --country CA --sort listed --json
curl 'http://127.0.0.1:8000/v1/countries.csv?country=AU&country=CA'
```

Python API 提供国别目录覆盖、定性产业链以及单独口径的 World Bank 年度承运人客运指标。
`GET /v1/value-chain` 的关系线不代表金额、客流或利润。`GET /v1/scenarios/economics`
的定量试算则必须读取假设标签。生产快照归档需明确设置
`ICERX_AVIATION_ARCHIVE`；Compose 会保存在命名卷里。快照哈希用于识别输入版本，
不是签名，也不是对原始数据真实性的担保。参考 [数据用途与限制](../DATA.md)。

旧的根目录 Python 导入仍可用，但会发出 `DeprecationWarning`，计划在 Python
包 2.0 移除；请改用 `icerx_data` 下的模块。命令行名称目前不变。

自托管后，在 **数据溯源 → 对比归档版本** 里选两个真实目录版本和一个国家，可导出
Markdown、JSON。只有捕获两份不同的存档才会出结果。基期为零或数据缺失时不计算相对
变化率。静态演示没有历史库；价值链示意和经济假设也不视为历史观测。

## MCP、测试与贡献

独立 MCP 包只依赖 Node。打包：`node agent/mcp/pack.mjs /absolute/destination`。
把生成的 tarball 放到客户端可访问的位置，可在 Cursor、Claude Desktop 等支持
stdio 的客户端配置（路径按实际位置修改）：

```json
{
  "mcpServers": {
    "icerx-aviation": {
      "command": "npx",
      "args": ["--yes", "--package=/absolute/destination/icerx-aviation-mcp-2.1.0.tgz", "aviation-mcp", "--offline"]
    }
  }
}
```

首次安装依赖可能联网，安装后 `--offline` 不联网、无需 Python 或模型。
它能查随附的国家汇总及 NOAA 冻结序列，不会替你生成历史归档。已自托管数据服务时
可去掉 `--offline`。此命令使用本地 tarball，不表示已经在 npm 注册表发布。
[独立包详情](../agent/mcp/README.md)。

四项研究技能分别是：**覆盖度**（国别目录统计及口径）、**快照溯源**（哈希、时间
及排除项）、**商业情景**（基于显式假设的成本试算）、**扰动影响**（限定在明确输入
的压力测试，不估算真实机场运行影响）。


运行 `npm --prefix agent ci` 后，本地 MCP 客户端可将 `node` 设为命令，
把 `agent/src/mcp-server.mjs` 的绝对路径作为参数，并启动数据服务。
MCP 本身不读取模型密钥。客户端如支持以下配置格式，把路径替换为你的仓库位置：

```json
{
  "mcpServers": {
    "icerx-aviation": {
      "command": "node",
      "args": ["/absolute/path/icerx-aviation-value-chain/agent/src/mcp-server.mjs"],
      "env": {"AVIATION_DATA_BASE_URL": "http://127.0.0.1:8000"}
    }
  }
}
```

可读取 `icerx://snapshots/latest` 的本地快照索引元数据和固定的 NOAA 区域历史气候资源。
也可比较同一版的加拿大与澳大利亚，或给出明确的收入及成本假设，
试算航油成本变化。输出的未分配余额不是航司实测利润。
[Agent 文档](../agent/README.md)列出工具及参数。

```sh
python -m pip install -e '.[test]'
python -m pytest -q
npm --prefix agent test
npm --prefix web test  # 包含 Chromium 端到端检查
npm --prefix web run build
```

[送审清单](reviewer-checklist.md)提供固定的加拿大／澳大利亚对比案例与本地模型复验步骤。
新增技能请说明可核对的来源、计量单位、数据边界和失败行为，详见
[贡献指南](../CONTRIBUTING.md)。访问 [维护路线图](maintainer-roadmap.md)
了解还未发布的增强内容。源码采用 [MITNC-1.0 许可证](../LICENSE)，上游数据遵循各自的使用条款。

## 许可证

本分支中项目版权人拥有的代码与文档，自 2026-12-22 起采用
[MIT + No Claude（MITNC-1.0）](../LICENSE)，SPDX 自定义标识为
`LicenseRef-MITNC-1.0`。这是源码可见协议，并非 OSI 认可的开源许可证。
此前按 MIT 发放的版本保留原有许可权利；历史标签、发行制品、第三方代码、
依赖许可证及上游数据条款保持不变。独立使用者使用工具的边界以协议第 2(c) 条为准。

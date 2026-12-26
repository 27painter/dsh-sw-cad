# dsh-sw-cad

[![跨 Agent：dsh · Codex · Antigravity](https://img.shields.io/static/v1?label=cross-agent&message=dsh%20%C2%B7%20Codex%20%C2%B7%20Antigravity&color=e05a3a&labelColor=1f2937&style=flat-square)](#安装)
[![npm 版本](https://img.shields.io/npm/v/dsh-sw-cad?style=flat-square&logo=npm&logoColor=white&label=npm&labelColor=1f2937&color=cb3837)](https://www.npmjs.com/package/dsh-sw-cad)
[![npm 下载量](https://img.shields.io/npm/dt/dsh-sw-cad?style=flat-square&logo=npm&logoColor=white&label=downloads&labelColor=1f2937&color=2ea043)](https://www.npmjs.com/package/dsh-sw-cad)
[![license](https://img.shields.io/static/v1?label=license&message=MIT&color=3b82f6&labelColor=1f2937&style=flat-square)](LICENSE)
[![awesome-dsh-plugin](https://img.shields.io/static/v1?label=awesome-dsh-plugin&message=listed&color=3b82f6&labelColor=1f2937&style=flat-square)](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)

[English](README.md) | 中文

> 别的 CAD MCP 把工具丢给 agent，**这个交给它一份能被验证的交付。**

一个 dsh / Codex / Antigravity 插件，让 agent 真的能用 **AutoCAD 和 SolidWorks**：在 ISO 图幅上画图、建模、导出 STEP，
然后**把结果读回来**，告诉你站不站得住。两个 MCP 服务器、两个技能，外加一条命令 `dsh-sw-cad deliver`
——它把「agent 说它做完了」变成一个有据可查的判定。图要交给别人核的时候，还有第二种模式：材料、配合、
表面处理必须取自取值表，而不是随便写。

```powershell
dsh-sw-cad deliver D:\work\part-001 --require drawing,pdf
# verdict: pass  (0 failure(s), 0 warning(s))  -> D:\work\part-001\delivery.json
```

## 里面有什么

| 部分 | 是什么 | 来自哪里 |
|---|---|---|
| `autocad` MCP 服务器 | 260 个工具（`full` 下启用 255 个）藏在检索入口后面，COM 或无头 ezdxf | 上游 [U-C4N/Autocad-MCP](https://github.com/U-C4N/Autocad-MCP)，PyPI 安装，版本钉死 |
| `solidworks` MCP 服务器 | 72 个工具藏在检索入口后面，COM | 上游 [wzyn20051216/solidworks-automation-skill](https://github.com/wzyn20051216/solidworks-automation-skill)，安装时克隆，commit 钉死 |
| `solidworks-automation` 技能 | 72 个 MCP 工具 / 97 个 Python 脚本：`sw_*.py` COM 封装、OCCT/FEA/DFM、GB/T 出图子技能 | 同上 |
| `autocad-mcp-pro` 技能 | 怎么驱动 AutoCAD MCP：图层纪律、ISO 7200 标题栏、真实标注实体、交付门禁 | **本仓库写的**——上游没有 AutoCAD 技能 |
| `dsh-sw-cad` CLI | install、doctor、where、serve、**deliver**、**mode** | **本仓库写的** |
| Codex 插件壳 | `.codex-plugin/plugin.json`、`.mcp.json`、两个按需技能、只读 `SessionStart` 预检 | **本仓库写的** |
| Antigravity 插件壳 | `.antigravity-plugin/plugin.json`、`mcp_config.json`、根 `hooks.json` 与 `scripts/antigravity-preflight.mjs`（复用 `skills/` 与 `assets/icon.png`） | **本仓库写的** |
| `deliver` 判定与取值表 | 离线核查 DXF/DWG/PDF/STEP/review 报告，以及半交付取值表（配合、材料牌号、热处理、表面处理、Ra 数系、未注公差）；本仓库不再持有副本 | 上游 [27painter/cad-deliver-mcp](https://github.com/27painter/cad-deliver-mcp)，PyPI 安装，版本钉死在 `1.2.0` |
| `patches/` | 一个上游 AutoCAD 缺陷的 2 处定点补丁，已向上游提 PR #16 | **本仓库写的** |

上游代码不 vendor。安装器去拉 PyPI 包、按钉死的 commit 克隆技能，所以代码归属仍在上游，你拿到的是它
当前的版本。

## 安装

五条路，选一条。

**1. 作为 Codex 插件**——从仓库自带的 marketplace 安装：

```powershell
codex plugin marketplace add 27painter/dsh-sw-cad --ref main
codex plugin add dsh-sw-cad@dsh-sw-cad
```

开一个新的 Codex 任务，并在 Codex 询问时信任 `SessionStart` hook。这个 hook 只跑只读、不阻塞的
`doctor --plugin --soft`，不安装任何东西。MCP 入口按需启动，第一次使用某一侧 CAD 时，包内的 `serve` 会安装钉死版本的上游；300 秒启动
超时就是留给这次安装的。

插件自带 manifest、MCP 声明、技能、hook 和图标。它从插件缓存目录运行
`node ./bin/dsh-sw-cad.mjs`，不要求全局安装 `dsh-sw-cad`。

Codex 插件无法在注册前探测本机装了哪个 CAD，所以两条 MCP 记录都会声明。只装一个 CAD 的机器要在
`~/.codex/config.toml` 里关掉另一侧：

```toml
[plugins."dsh-sw-cad@dsh-sw-cad".mcp_servers.autocad]
enabled = false
```

只装 AutoCAD 时，把 `autocad` 换成 `solidworks`。`codex-config.snippet.toml` 只服务非插件的
npm 全局安装；不要和插件同时添加。

**2. 作为 Google Antigravity 插件**——用 `agy` 从本地克隆或 GitHub 仓库安装：

```powershell
agy plugin validate ./
agy plugin install ./        # 或：agy plugin install 27painter/dsh-sw-cad
agy plugin list
```

Antigravity 在现有 Codex/dsh 配置旁使用独立的宿主文件（`skills/` 与 `assets/icon.png` 直接复用）：

- **清单**：`.antigravity-plugin/plugin.json`（封闭 schema，不能带 Codex 的 `interface` 块）。
- **MCP 配置**：`mcp_config.json`（**`.mcp.json` 在 Antigravity 侧无效，会被忽略**）。使用 `${PLUGIN_ROOT}`
  并设置 `timeoutSeconds: 600` 覆盖首次自动安装上游的耗时（不要写 `type`、`startup_timeout_sec` 或
  `tool_timeout_sec`）。
- **钩子**：插件根目录 `hooks.json`（`SessionStart` 使用扁平数组）执行 `node ./scripts/antigravity-preflight.mjs`
  （`timeout: 60`），环境正常时保持静默（输出 `{"injectSteps":[]}`），仅在缺件或版本不匹配时通过
  `{"injectSteps":[{"systemMessage":{"systemMessage":"…"}}]}` 上报，并始终 exit `0`（Antigravity 对非 0 退出按 fail-open 忽略）。
- **发现机制**：`.agents/plugins/marketplace.json` 仅供 Codex 使用，Antigravity 不读取；请用 `agy plugin install`
  或 `.agents/plugins/<folder>/` + `plugins.json`。由于本仓库是多宿主仓库（同时含 Codex/dsh 文件），校验请用非 strict 的
  `agy plugin validate ./`。Windows 上若 `agy plugin install ./` 因运行中的 Antigravity 占用或 `.git`/`node_modules`
  句柄而报 `rename ... Access is denied`，可先 `npm pack` 解压出干净目录再安装（或安装时短暂关闭 Antigravity）。

**3. 作为 dsh 插件**——一条命令装完。`package.json` 声明了 `dsh.bundle.patch`，dsh 会读 `cordis.patch.yml`，
里面只插一行：本包。首次加载时插件自己解析路径、缺什么装什么，然后用绝对路径注册两个 MCP 客户端。
装不成它会抛错并指出缺的是哪一项，而不是注册两条注定起不来的记录。

```bash
dsh plugin --profile web add dsh-sw-cad
```

**4. npm 全局**——结果一样，另外把 CLI 放进 PATH：

```bash
npm install -g dsh-sw-cad
dsh-sw-cad install
dsh-sw-cad doctor
```

**5. 从仓库装**——不需要 npm，也是唯一能用到 `bootstrap.ps1 -Check` 的方式。它会检查十项，只补缺的：

```powershell
git clone https://github.com/27painter/dsh-sw-cad.git
cd dsh-sw-cad
.\bootstrap.ps1 -Check     # 只报告，不改任何东西；缺东西退出码 1
.\bootstrap.ps1            # 缺什么装什么
```

> [!WARNING]
> 第 5 条也会写 `~/.dsh/cordis.patch.yml`。如果 dsh 插件也装了，那就是同一对服务器、同一个 `serverName`
> 被注册两次，dsh 会拒绝重复，会话起不来。两条路选一条；用插件的话，让那个文件保持 `[]`。

**前提**：Windows 10/11，装了 AutoCAD 和/或 SolidWorks，Python ≥ 3.11，以及 dsh、Codex 或 Antigravity。
Codex 插件、Antigravity 插件、dsh 插件和 npm 四条路还要 Node ≥ 20。Git 可选——git 被拦时安装器会退回 codeload zip。

`deliver` 的判定引擎由上游 [`cad-deliver-mcp`](https://github.com/27painter/cad-deliver-mcp)（PyPI，在
[`lib/upstream.json`](lib/upstream.json) 钉死为 `1.2.0`）提供。`bootstrap.ps1` 与 `dsh-sw-cad install`
会自动安装；在没有 CAD 的机器上单独使用 `deliver` 时，可执行 `pip install cad-deliver-mcp==1.2.0`
（会自动带出 `ezdxf` 与 `PyMuPDF`）。

两个上游项目自己的安装说明（手工装、或排查安装问题时看）原样留在
[`docs/upstream-install.md`](docs/upstream-install.md)。

**只装了一个 CAD 的机器**五条路都能用，差别只有注册方式。dsh 插件在注册前查 COM 注册表
（`lib/probe.py`，不会启动任何一个应用），只注册真正能工作的那一侧；`SW_CAD_DISABLE=autocad` 可以把
这个判断变成设置项。Codex 插件的两条记录是静态的，用上面的 `config.toml` 块关掉不用的那一侧。

**一个 CAD 都没装的机器**也不会让插件加载失败：一行日志说明「没有可驱动的应用」，一条 MCP 记录都不注册。
`deliver` 只读文件、从不启动 CAD，所以这条校验照样能用。判断顺序是先探测再安装，因此空机器上不会白装一遍上游。

### 在任意 MCP 客户端里用

不装 dsh、Codex 或 Antigravity 也能用。两个都是普通的 stdio MCP 服务器，任何认 `mcpServers` 映射的客户端都能拉起它们。
用 `npm install -g dsh-sw-cad` 装过的话：

```json
{
  "mcpServers": {
    "autocad": { "command": "dsh-sw-cad", "args": ["serve", "autocad"] },
    "solidworks": { "command": "dsh-sw-cad", "args": ["serve", "solidworks"] }
  }
}
```

没全局装的话，把 `"dsh-sw-cad"` 换成 `"node"`，并把 `bin/dsh-sw-cad.mjs` 的绝对路径放到 `args` 第一位。
其余路径全由 `serve` 自己解析，缺上游时首次调用会装，所以这一整块只有那一个路径跟机器有关。

只保留你真正装了 CAD 的那一条。`dsh-sw-cad deliver` 完全不需要客户端——它是事后对文件夹跑的一条命令。

> [!IMPORTANT]
> **先开 CAD，并且同用户启动。** COM 要跨一个被 Windows 按用户和完整性级别守护的进程边界。agent 以
> 管理员身份启动、CAD 以普通身份运行（或反过来），它什么也连不上，现象看起来只是「工具什么都没干」。
>
> 这条只适用于 COM。[`dsh-nx`](https://github.com/27painter/dsh-nx) 走的是 NXOpen，跑在 NX 进程内部，
> 那边开着窗口也挂不上去，所以那个插件自己起批处理会话，**不要**预先打开 NX。习惯不要照搬。

## 怎么用

把图描述出来就行，技能会自己加载。

```text
打开 AutoCAD，画一个轴承座：底板 120×80×10，立板高 60、厚 12，上方 φ40 通孔。
ISO A3 图幅，带标题栏和尺寸，存到 D:\AutoCad 并导出 PDF。
```

```text
在 SolidWorks 里建一个法兰：外径 100，厚 20，内孔 30，四个 M10 螺栓孔均布。
存成 SLDPRT 并导出 STEP。
```

四条踩出来的经验：

- **SolidWorks 的工具参数是嵌套的。** 载荷要放在 `params` 下面：
  `call_tool(name="solidworks_sketch_and_extrude", arguments={"params": {"shape": "rectangle", ...}})`
  AutoCAD 的是平铺的。报 pydantic 缺 `params` 字段就是这条的提示。
- **一次只提一个 CAD。** 两个都提到会把两个技能都加载，任务互相干扰。
- **复杂任务先要计划。** 两个技能都有规划步骤，先批计划比画错再撤便宜得多。
- **要预览。** AutoCAD 那条路收尾是 8 步验证器加截图，SolidWorks 那条导出四视图。有个实测到的前提：
  AutoCAD 的截图需要窗口可见——隐藏或最小化会返回空白图，这不代表图画错了，几何随时可以用 API 核。

## 和标准件插件怎么配合

`dsh-sw-cad` **不驱动**大国工匠这类闭源第三方标准件插件。标准件和通用件优先用外部来源生成并落盘，agent 负责非标件建模、装配配合与交付检查：

| 环节 | 谁来做 |
|---|---|
| 标准件 / 通用件（螺栓、螺母、垫圈、轴承、型材、法兰等） | 用户用大国工匠、SolidWorks Toolbox 或自建标准件库生成并落盘（`.sldprt` / `.sldasm`） |
| 非标件 | agent 用 `dsh-sw-cad` 的 SolidWorks 工具建模 |
| 装配 | agent 用 `solidworks_add_component` 把外部标准件插进装配体并加配合 |
| 收尾 | 导出 STEP / 工程图 / BOM → `dsh-sw-cad deliver` 判交付 |

**用法约定**：标准件优先用外部来源；用户只给了规格（如“M16 螺栓”）而本机没有现成件时，**先问用户有没有现成件或是否由外部工具生成，不要让 agent 从头画**。上游虽然自带标准直齿轮、压缩弹簧、近似链轮三个参数化脚本，但边界很窄，替代不了标准件库。

**为什么不做驱动**：

- 实测大国工匠自带的 `DggjMcp.exe`（20 个工具）只覆盖 BOM、自定义属性、批量处理以及带轮/弹簧设计计算，**不含**模型库标准件插入与齿轮/蜗轮蜗杆实体生成（其余 22 个插件仅支持 `open_plugin` 打开 GUI 窗口）；
- 插件强依赖客户端登录与联网，无网、无人值守或 CI 场景不可用；
- 离线 `deliver` 无法验证其生成几何，与「弃权不是通过」的交付立场冲突；
- 闭源商业插件与 SolidWorks 主版本绑定，且不能打包进 MIT 仓库。

**交付边界**：`dsh-sw-cad deliver` 对 `.sldprt` / `.sldasm`（包括外部插件生成的标准件）只查存在性、大小与文件签名（`model.header`），几何一律标 `model.unchecked`（warning，不是已验证的 pass，不代表标准件几何或国标身份已核验）。

**关于官方 `DggjMcp.exe`（可选）**：如果本机已经安装并登录了大国工匠，用户可以自行把 `DggjMcp.exe --mcp` 单独挂成第三方 MCP 服务器（20 个工具：BOM / 属性 / 批量 / 带轮计算 / 弹簧计算），与 `dsh-sw-cad` 并行使用；它**不提供**标准件插入和齿轮/蜗轮蜗杆实体生成，`dsh-sw-cad` **不注册、不打包、也不依赖**它。

## 交付检查

这一节是上游没有的部分。

两条路的收尾不一样。AutoCAD 侧调 `drawing_finalize`——8 步验证器，**失败抛错而不是返回**，模型没法在
图纸坏掉的情况下宣称完成。SolidWorks 侧要四个预览图加一份 review report；`deliver` 不再只是读那个 report
的 `status` 字段，它要求报告里有 `checks` 明细、声称生成了预览图就必须真有图片落在旁边——否则报告只是一句
话，不是证据。`deliver` 是两边共用的收尾：它不启动任何 CAD，只读落盘的文件，撑不住就返回非零。

```powershell
dsh-sw-cad deliver D:\work\part-001 --require drawing,pdf
dsh-sw-cad deliver D:\work\part-001 --out D:\work\delivery.json --json
```

| 类型 | 真正读了什么 |
|---|---|
| `.dxf` | ezdxf：`DIMENSION` 实体、图层表、`$INSUNITS`、图纸空间有没有东西、出图幅面对 ISO 216、有没有写明比例/SCALE、线宽层级、中文文字用的字体、互相压住的尺寸文字、标题栏线索，以及**被改写的标注文字与几何实测值是否一致**（标 120、实际 118 会判失败） |
| `.dwg` | 文件头认版本；找到转换器（`DSH_SW_CAD_DWG_CONVERTER` / `dwg2dxf` / ODA）就转成 DXF，**按 DXF 全套检查**，并标一条 `dwg.converted`；找不到转换器判 `unknown`，不判 pass |
| `.pdf` | PyMuPDF：页面尺寸对 ISO 216，以及文字层是不是真的 |
| `.step` | `FILE_SCHEMA` 解析成 AP203/214/242，数实体和 `CARTESIAN_POINT`，再用原始坐标算包围盒——能抓到"零件被缩放过"和"导出里没有几何"。AP203 会告警：它丢颜色和装配结构 |
| `.sldprt` / `.sldasm` | 只看存在、大小、文件签名。**不验几何**——那需要打开软件 |
| `*_review_report.json` | `evaluation.status == pass` 与空 `issues`，**加上**：非空的 `checks` 明细、`previews_created`/`previews_not_blank`/`expected_outputs_exist` 为真、声称生成了预览图时旁边必须真有图片。只有结论没有过程的报告不算通过 |

失败时是长这样，这正是它存在的理由：

```
drawing  empty.dxf  18470 B
  FAIL drawing.dimensions     0 DIMENSION entities in modelspace
  FAIL drawing.units          $INSUNITS=0 (unitless)
  FAIL drawing.sheets         no sheet has anything on it; nothing frames the drawing
step     old.step  1779 B
  warn step.pmi               AP203 drops colour and assembly structure; use AP214 or AP242
  FAIL step.entities          40 entities, 40 CARTESIAN_POINTs
report   part_review_report.json  101 B
  FAIL review.status          evaluation.status='fail'
verdict: fail  (5 failure(s), 1 warning(s))
```

**退出码有三种，不是两种**：`0` 站得住，`1` 站不住，`2` 判不了。`2` 出现在判定包或读文件能力缺失时——
没装 `cad-deliver-mcp`、没装 ezdxf 读不了 DXF、没装 PyMuPDF 读不了 PDF，或手头没有转换器读不了 DWG。
这种情况下 verdict 是 `unknown`，**不是 pass**（即使缺 `cad-deliver-mcp` 本身，`lib/deliver.py` 仍会写入
`delivery.json`，给出 `verdict: "unknown"`、`counts.blocked: 1`、`blocked[0].id: "cad_deliver.imported"`）：
跳过的检查不能算通过，否则调用方看到 `pass` 就真的不再看了。`delivery.json` 里 `counts.blocked` 和
`blocked[]` 写明是哪一项没跑成、为什么。

**空目录算失败**——什么都没产出的任务绝不该报成功。`delivery.json`
里每个文件带 SHA-256，所以「验的是这一版」是事实，不是靠文件名猜。

告警不改退出码，但一定带原因：AP203、原生零件没打开、整张图只有一种线宽。**缺 Python 依赖不在此列**——
它属于上面那类「判不了」，会让退出码变成 2。

**它不查、也不会假装查的**：**除 `half` 模式已核的取值是否在标准表内外**，它不查配合/材料/热处理/表面处理选得对不对、尺寸链闭不闭合、零件能不能加工。`pass` 的意思是文件经得起读，**不是图纸可以下厂**。

逐项规则和 JSON 结构见 [`docs/delivery.md`](docs/delivery.md)。AutoCAD 与 SolidWorks 两个插件技能均已写入同一套交付模式触发规则与 `.dsh-sw-cad-mode` 约定；上游 SolidWorks 技能文本本身不改。

### 两种模式

只有 `normal` 和 `half` 两档，**没有 `full` 档**。`normal`（默认）查文件本身。`half` 另外核对标准取值是否来自上游 `cad-deliver-mcp`（PyPI，pin `1.2.0`）随包分发的标准取值表（本仓库不再持有副本）：材料牌号（按 `材料` 字段抽取，防正文数字误命中）与至少一个 `Ra` 为**必填**（缺席失败）；配合（含 `H7/g6` 与 `φ40H7`）、热处理、表面处理、未注公差为**可选声明**（缺席告警不罚，出现必须在表内）。`normal` 与 `half` 只是上游规则档 `LEGACY_COMPAT` + `delivery_mode`（`normal` / `half`）的历史拼写。

```powershell
# 推荐：任务级绑定（写入交付目录，不影响其他任务）
Set-Content -Path D:\work\part-001\.dsh-sw-cad-mode -Value half

dsh-sw-cad mode half        # 设全局默认值（写入 ~/.dsh/sw-cad.json）
dsh-sw-cad mode             # 显示当前生效值、来源与设置时间
dsh-sw-cad deliver D:\work\part-001 --profile half   # 单次覆盖
```

优先级：`--profile` > 交付目录内 `.dsh-sw-cad-mode`（单行 `normal` 或 `half`，非法值直接报错不猜）> `~/.dsh/sw-cad.json` > `normal`。

模式是**按任务定一次**，不是按零件。提示词已给出材料/公差/表面要求时，AutoCAD 与 SolidWorks 技能都会推荐 `half`；只有明确说内部打样才留在 `normal`；两者都没说清时开工前问一次。

`delivery.json` 会写 `"profile"`、`"profile_source"`（`"flag"` / `"dir"` / `"config"` / `"default"`）和仍未检查的项。**半交付的 pass 不是全合规**（不核选型是否正确），报告里写明这一点，而不是让两者被混为一谈。

## 上下文成本

工具 schema 在第一次请求之前就要付钱。两个服务器都把目录藏在各自的 discovery 模式后面，客户端拿到的是
少数几个入口工具，而不是整本目录：

| 服务器 | 入口工具 | 常驻成本 | 后面的目录 |
|---|---:|---:|---|
| `autocad` | 6（`search_tools`、`describe_tool`、`call_tool` + `cad_batch`、`drawing_info`、`entity_list`） | 1,267 token | 260 个工具（启用 255 个），按关键词检索 |
| `solidworks` | 3（`sw_search_tools`、`sw_describe_tool`、`sw_call_tool`） | 474 token | 72 个工具（54 个 `solidworks_*`、16 个 `cadstudio_*`、2 个 `design_*`） |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/token-cost-dark.svg">
  <img alt="常驻上下文成本：AutoCAD 直连 79,553 token，SolidWorks 直连 26,062，两个一起 105,615，本插件 1,741" src="docs/token-cost-light.svg">
</picture>

直连两个服务器，第一次请求前要付 105,615 token；走这个插件是 1,741，砍掉 98.4%。两边量法一致：抓
`tools/list` 在网线上的字节，用 `cl100k_base` 数。

```
你用自然语言说话
   │
   ├─ dsh / Codex / Antigravity 按 SKILL.md 的 description 懒加载技能
   │      ├─ solidworks-automation → sw_*.py → COM → SolidWorks
   │      └─ autocad-mcp-pro       → search_tools / describe_tool / call_tool → MCP → AutoCAD
   │
   └─ MCP 服务器（cordis.patch.yml / Codex .mcp.json / Antigravity mcp_config.json）
          ├─ autocad    上游 discovery，6 个入口工具
          └─ solidworks 上游 discovery，3 个入口工具
```

## 哪些验证过，哪些没有

| CAD | 已验证 | 预期可用 | 依据 |
|---|---|---|---|
| AutoCAD | **2026**——每条 COM 路径都真机跑过；2027 API 兼容 | 2025 / 2024 / 2023 | COM 走的是长期稳定的 ActiveX API。上游带 `scripts\smoke_*_com.py` 可以自测；就算 COM 不行，ezdxf 后端完全不需要 AutoCAD。 |
| SolidWorks | **2026 SP4.1**（上游验收目标）、**2025 SP05** 真机跑过：零件→草图→矩形→拉伸→单实体→保存→STEP | 2024 / 2023 | 代码里有明确的 SW2024 修复（中文版按名选草图、`AddComponent4` 返回 `None`）。2025 那次跑出了中文草图名（`草图1`），说明那条修复路径被走到了。2023 没跑过。 |

更老的版本不会被拒绝——没有任何地方检查版本号。它们只是超出了跑过的范围，所以先用一个小任务试，看结果
再信整张图。

本包自己真跑过的：`system_status` 返回 `connected: true`、`backend: com`、运行中的版本号和活动文档；
`drawing_info` 返回实体数、范围、单位；`layer_list` 返回实时图层表；SolidWorks 侧返回 `status: ok` 并识别
到运行实例。两个 `serve` 目标都能通过本包自己的入口完成 JSON-RPC 握手——AutoCAD 自报
`AutoCAD MCP Pro 3.4.11`、2 个入口工具，SolidWorks 自报 `solidworks_mcp` 1.30.0、3 个——并且
`sw_call_tool` 用中文「健康检查」能打到运行中的 SolidWorks 2026。`dsh --dump-config` 两条记录都从本包加载。

Codex 插件壳已经从本仓库的本地 marketplace 装进隔离的 `CODEX_HOME` 实测：`codex plugin list` 和
`codex mcp list` 都把两条记录解析到插件缓存，`SessionStart` 用 `doctor --plugin` 完成，`npm run test:serve`
打开两个包内入口——AutoCAD 返回 2 个工具，SolidWorks 返回 3 个。

3.3.0 / 3.3.1 新增验证记录：
- **`deliver` 解耦与 `cad-deliver-mcp==1.0.1`**：在 Windows 干净 PyPI venv（非 editable 安装）中实测通过，`deliver`
  返回 `pass`，`test/deliver.test.mjs` 全部 12 用例通过，卸载 `cad-deliver-mcp` 后测试按预期报红（不跳过），`doctor`
  可校验 pin 版本，且 `npm run test:serve` 通过。
- **Antigravity 插件壳**：Windows 下实跑 `agy plugin validate ./` 0 error 通过（2 条预期多宿主告警来自 `.mcp.json` 与
  `hooks/hooks.json`，识别出 2 skills、1 hook、2 mcpServers），并已安装至 `~/.gemini/config/plugins/dsh-sw-cad`；
  `scripts/antigravity-preflight.mjs` 在环境健康时保持静默（`{ injectSteps: [] }`，`3.3.1`），仅在 `doctor`
  报告 `WARN` / `MISSING` 或执行失败时注入 `systemMessage` 且始终以 `0` 退出，`node test/antigravity-plugin.test.mjs`
  全部通过。

3.3.3 新增验证记录：
- **pin 升级（`cad-deliver-mcp==1.1.1`）**：判定器与取值表在同一个 wheel 里，所以一起走。`lib/upstream.json` 记
  `"version": "1.1.1"`、`"validated": "2026-12-13"`，`bootstrap.ps1` / `install.ps1` 的默认值同步，跳过 pin 查询的
  机器也不会装回旧版。
- **升级带来的判定变化**（上游行为，本机用已装的 `1.1.1` 实测）：不支持的扩展名现在记 blocked `file.kind` 并
  exit `2`（只有 `notes.txt` 的目录给出 `verdict: unknown` + `unknown is not a pass`）；打不开的 PDF 记 blocked
  `pdf.parsed`；`drawing.layers` 要求图层被 modelspace 实体占用（检查行显示 `4 layers (2 occupied)`，不再是
  "图层表非空"）；`fail` 仍压过 `unknown`，所以 16 字节的 `corrupt.pdf` 因尺寸下限 exit `1`，同时
  `counts.blocked=1`。
- **回归保护**：`test/pins-and-paths.test.mjs` 的 `doctor` pin 断言与两处 pin 变异用例改为从 `lib/upstream.json`
  推导，下次升级不会再因为写死的旧版本号而假红。

3.4.0 新增验证记录：
- **上游钉版升级**：`autocad-mcp-pro` `1.6.0` → **`1.9.0`**，`solidworks-automation-skill`
  `2750ac0892fa` → **`07704974cbff`**（v2.2.0，完整 commit zip SHA-256 `46ab69cf62fd…`），`cad-deliver-mcp`
  保持 `1.1.1` 不变。已在隔离临时 `BaseDir`（`test_sw_edge_select.py` 52 passed）与真实 `D:\cad-agents`
  （`doctor --plugin` 全绿、`apply_patches.py --check` 2 项 `[OK]` 无漂移、`npm run test:serve` 返回 `6 + 3`
  入口、`npm test` 5 套件全绿）双侧验证通过。
- **补丁与环境**：退役 `sw-edge-length-diameter`（上游 PR #69 已修）；修正 `acad-dimension-rotation` 锚点为
  `class ComBackend(ComCheckpoints, AutoCADBackend):`；在 `lib/index.js` 与 `bin/dsh-sw-cad.mjs` 两处加入
  `SW_AUTO_INSTALL_DEPENDENCIES: "off"`。
- **重测上下文成本（`cl100k_base`，原始 `tools/list` 行）**：AutoCAD 6 入口 **1,267** token（全量 256 列出 /
  260 总计 **79,553**）；SolidWorks 3 入口 **474**（全量 72 **26,062**）；合计 **1,741** vs **105,615**
  （砍掉 **98.4%**）。
- **说明**：本次自动化未执行 AutoCAD 2027 / SolidWorks 2026 真机 GUI 回归。

## 环境变量

| 变量名 | 作用 | 默认值 |
|---|---|---|
| `SW_CAD_BASE` | `venv-autocad`、`venv-solidworks`、`dsh-skills` 与 `pip_cache` 的根目录 | 依次取存在的 `D:\`、`E:\`、`F:\` + `\cad-agents`，否则 `~\cad-agents` |
| `SW_CAD_NO_AUTO_INSTALL` | 设为 `1` 时阻止 `serve` 与 `dsh` 插件加载自动安装缺失的上游组件 | 未设置 |
| `SW_CAD_ASSUME` | 逗号分隔要强制启用的 CAD 侧（`autocad,solidworks`），当 Windows COM 注册表探针（`lib/probe.py`）失灵或受限时的**唯一逃生口** | 未设置 |
| `SW_CAD_DISABLE` | 逗号分隔要在 `dsh` 插件中跳过注册的 CAD 侧（`autocad`、`solidworks`） | 未设置 |
| `DSH_SW_CAD_PYTHON` | 覆盖 `test/deliver.test.mjs` 与 `test/pins-and-paths.test.mjs` 使用的 Python 3 解释器 | 自动探测 |
| `DSH_SW_CAD_DWG_CONVERTER` | 外部 DWG 转 DXF 命令模板（使用 `{in}` / `{out}` 占位符），由上游 `cad-deliver-mcp` 直接读取 | 未设置（回退到 `dwg2dxf` / ODA） |
| `DSH_HOME` | 存放 `sw-cad.json`（安装状态与 `mode` 档位）以及 dsh profile/skills 的目录 | `~/.dsh` |
| `DSH_SW_CAD_HOST` | 覆盖 `dsh-sw-cad doctor` 显示的宿主标签（`codex`、`antigravity` 或 `dsh`）；同时兼容 `DSH_SW_CAD_CODEX_PLUGIN=1` | 由命令行参数或 `DSH_SW_CAD_CODEX_PLUGIN` 推断 |

## 出问题的时候

| 现象 | 通常是什么 |
|---|---|
| Windows 上 `agy plugin install ./` 报 `rename ... Access is denied` | 运行中的 Antigravity 目录监听或 `.git`/`node_modules` 句柄阻塞了临时目录重命名；先用 `npm pack` 解压出的干净目录安装，或安装时短暂关闭 Antigravity |
| 工具什么都不干，也不报错 | CAD 没开，或和 agent 不是同一个用户 / 完整性级别 |
| AutoCAD 工具卡住，然后提到对话框 | AutoCAD 里有弹窗——许可提示、保存提示、崩溃恢复窗 |
| 装了两条路之后 dsh 起不来 | 插件行和 `~/.dsh/cordis.patch.yml` 各注册了一次。留一个 |
| `dsh --dump-config` 里没有记录 | bundle patch 没被读到：看 `package.json` 有没有声明 `dsh.bundle.patch` |
| Codex 列不出技能 | 跑 `codex plugin list`，确认 `dsh-sw-cad` 已安装并启用，再开新任务；非插件手工安装才用 `~/.codex/skills\` 下的 junction |
| 只装一个 CAD 时 Codex 有一条 MCP 记录报错 | 在 `~/.codex/config.toml` 的 `[plugins."dsh-sw-cad@dsh-sw-cad".mcp_servers.<side>]` 下关掉缺的那一侧 |
| 第一次用 CAD 超时 | 上游可能还在安装。先跑 `doctor`，再重试；MCP 启动最多等 300 秒 |
| Codex 的 `SessionStart` hook 没跑 | 插件 hook 需要显式信任。在 Codex 里查看并信任，然后开新任务 |
| AutoCAD 截图是空白 | 窗口被隐藏或最小化了。几何仍然可以用 API 核 |
| `sw_call_tool` 说工具名不认识 | 它只认目录里的名字，先跑 `sw_search_tools` |
| `sw_search_tools` 搜不出东西 | 服务器在 `full` 模式，没有检索入口——检查 `SW_MCP_DISCOVERY` |
| 某个尺寸量出来是 0.0 | 上游 AutoCAD 补丁没打上：`python patches\apply_patches.py --check` |
| `deliver` 判你一张自认为没问题的图失败 | 看失败项的 id，每一项都写了它找什么、找到什么 |

## 验证安装

```powershell
dsh-sw-cad doctor                              # 只读，缺东西退出码 1
dsh-sw-cad where                               # 服务器会用到的每个路径
dsh --profile headless --dump-config           # dsh 看见两条记录
python patches\apply_patches.py --check        # 只读，补丁漂了退出码 1
npm run test:serve                             # JSON-RPC 握手，应为 6 + 3 个入口工具
npm test                                       # dsh 注册、Codex/Antigravity manifest 与交付检查用例
node ./scripts/antigravity-preflight.mjs       # 输出 Antigravity SessionStart 所需的 injectSteps JSON
agy plugin validate ./                         # 非 strict 校验 Antigravity 清单（已装 agy 时）
agy plugin list                                # Antigravity 看见 dsh-sw-cad
codex plugin list                              # Codex 看见 dsh-sw-cad@dsh-sw-cad
codex mcp list                                 # autocad 和 solidworks 两条记录
codex mcp get autocad                          # 解析后的命令、cwd、超时
codex mcp get solidworks
```

## 来源

| 部分 | 来源 | 许可证 |
|---|---|---|
| AutoCAD MCP 服务器 | [U-C4N/Autocad-MCP](https://github.com/U-C4N/Autocad-MCP)，PyPI 装，钉在 1.9.0 | MIT |
| SolidWorks 技能 + MCP 服务器 | [wzyn20051216/solidworks-automation-skill](https://github.com/wzyn20051216/solidworks-automation-skill)，按钉死的 commit 克隆 | MIT |
| `deliver` 判定与标准取值表 | [27painter/cad-deliver-mcp](https://github.com/27painter/cad-deliver-mcp)，PyPI 装，钉在 1.2.0 | MIT |
| AutoCAD 技能、CLI、安装器、`deliver` 壳、`patches/`、本 README | 本仓库 | MIT |

**"不碰上游"有一个刻意的例外**：`patches/` 装着一个上游 AutoCAD 缺陷的 2 处定点补丁（竖向线性标注量出来是
0.0、角度扫掠方向差异），已向上游提 PR #16；在合并之前，`install.ps1` 会把补丁打到已安装的副本上，
`apply_patches.py --check` 报告是否漂移。此前 SolidWorks 选边长度/直径补丁已在上游 PR #69（v2.2.0，
`07704974cbff`）修复并退役。详见 [`patches/README.md`](patches/README.md) 与
[`THIRD-PARTY-NOTICES.md`](THIRD-PARTY-NOTICES.md)。

## 版本

### 3.6.0

理清 `normal` / `half` 交付模式边界、加上任务级作用域，并将 `cad-deliver-mcp` 钉版升至 `1.2.0`：新增交付目录内 `.dsh-sw-cad-mode` 绑定（优先级 `--profile` > `.dsh-sw-cad-mode` > `~/.dsh/sw-cad.json` > `normal`，非法值直接报错）、`dsh-sw-cad mode` 输出值/来源/设置时间（保存 `profileSetAt`）、`delivery.json` 写入 `profile_source`（`flag`/`dir`/`config`/`default`）；上游 `1.2.0` 将材料检查改为字段抽取（防 `比例 1:45` 误命中、`材料：Q345` + `数量 20 件` 必报 `material_table`）、补齐热处理/表面处理/未注公差可选声明与 `φ40H7` 单公差检查、两档都写 `not_checked`；同步修正 `docs/delivery.md`、中英 README、双技能触发条件，并新增静态断言与 CLI / 取值用例（`deliver: 21 cases`）。

<details>
<summary>更早版本</summary>

- **3.5.0** — 新增与第三方标准件插件（如大国工匠）的共存分工说明与可选 `DggjMcp.exe --mcp` 边界（回应 issue #1）：标准件优先用外部来源，只给规格时先问用户、不要从头画，外部件经 `solidworks_add_component` 装配。同步更新 `skills/solidworks-automation/SKILL.md`（工作纪律第 5 条）、`docs/delivery.md`（明确 `.sldprt` / `.sldasm` 的 `model.unchecked` 对外部标准件同样适用），并在 `test/pins-and-paths.test.mjs` 新增文档与技能一致性断言。上游钉版不变（`cad-deliver-mcp` 维持 `1.1.1`）。
- **3.4.0** — 升级上游钉版：`autocad-mcp-pro` `1.6.0` → `1.9.0`（260 个工具目录 / 6 个 discovery 入口，常驻 1,267 token），`solidworks-automation-skill` `2750ac0892fa`（v2.0.0）→ `07704974cbff`（v2.2.0，72 个工具 / 3 个入口，常驻 474 token；合计 1,741 vs. 直连 105,615，节省 98.4%），`cad-deliver-mcp` 维持 `1.1.1`。退役上游 PR #69 已修的 `sw-edge-length-diameter` 补丁，更新 `acad-dimension-rotation` 在 `1.9.0` 下的锚点，并在 SolidWorks MCP 环境中固定 `SW_AUTO_INSTALL_DEPENDENCIES: "off"`。
- **3.3.4** — 适配 dsh 0.3：将 `@deepseek-ai/dsh-mcp-client` peer 区间放宽至 `>=0.2.0-rc.1 <0.4.0-0` 并补齐 `engines.dsh`，重写 `lib/mcp-client.mjs` 优先解析运行中宿主的副本（含 `app.asar` 内副本），不再裸 import。
- **3.3.3** — 将 `cad-deliver-mcp` 钉版从 `1.0.1` 升级至 `1.1.1`（不支持的文件类型与损坏 PDF 记为 `unknown`、要求 `drawing.layers` 存在实际占用图层、新增 GBK/UTF-8 乱码告警与全页 PDF 检查），并将 pin 断言改为从 `lib/upstream.json` 动态推导。
- **3.3.2** — 审计加固：清理 `THIRD-PARTY-NOTICES.md`，统一 `pythonForDeliver` 解释器选择以支持仅装 AutoCAD 的机器，在 `install.ps1`/`bootstrap.ps1` 补齐 `cad-deliver-mcp` 安装与 `.pin.json`/`zipSha256` 校验，增加 `workDir` 盘符回退、非 Codex 宿主与 `~/.codex` 隔离及 `DSH_SW_CAD_HOST` 标签。
- **3.3.1** — 让 Antigravity `SessionStart` 预检脚本（`scripts/antigravity-preflight.mjs`）在环境健康时保持静默（`{ injectSteps: [] }`），仅在 `WARN` / `MISSING` 或失败时注入 `systemMessage`。
- **3.3.0** — 从 PyPI 钉版 `cad-deliver-mcp==1.0.1`（移除仓库内冻结标准表副本），并新增 Antigravity 插件壳（`.antigravity-plugin/plugin.json`、`mcp_config.json`、根目录 `hooks.json`、`scripts/antigravity-preflight.mjs`）。
- **2.3.0** — 将 `lib/deliver.py` 委托给上游 PyPI 包 `cad-deliver-mcp`，同时保留缺包时写出 `unknown`（`exit 2`）`delivery.json` 的契约。
- **2.2.0** — 加固交付检查（标注文字与几何实测比对、外部 DWG 转换、review 报告证据核查、`unknown` 返回退出码 `2`），并将 SolidWorks 侧切换为直接使用上游 `SW_MCP_DISCOVERY=search`。
- **2.1.1** — 统一 AutoCAD 技能单一来源，使 `doctor` 感知 Codex 插件模式，允许无 CAD 机器保留 `deliver` 能力不报错，并补齐 `SECURITY.md`、512px 图标与固定 SHA 的 GitHub Actions。
- **2.1.0** — 新增 Codex 插件壳（`.codex-plugin/plugin.json`、`.mcp.json`、`hooks/hooks.json`、`.agents/plugins/marketplace.json`），支持按需技能与 `SessionStart` 预检。

</details>

## 许可证

MIT，Copyright (c) 2026 27painter —— 见 [LICENSE](LICENSE)。上游组件保留各自的 MIT 许可证，本仓库不
重新分发它们。

已收录于 [M8ven Trust Index](https://m8ven.ai/mcp/27painter-dsh-sw-cad-72nbze) 与
[awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)。

[![M8ven Score](https://m8ven.ai/badge/mcp/27painter-dsh-sw-cad-72nbze?v=cf1d61753707805eaa75dbd27f05c229)](https://m8ven.ai/mcp/27painter-dsh-sw-cad-72nbze?s=readme)

# 交付检查

`dsh-sw-cad deliver` 是两条 CAD 路线共用的收尾。它不启动任何 CAD，只读已经落盘的文件，所以同一份交付
跑两次结论一致，也可以放进 CI。

## 依赖

- **判定实现**：由上游 PyPI 包 [`cad-deliver-mcp`](https://github.com/27painter/cad-deliver-mcp)（在
  [`lib/upstream.json`](../lib/upstream.json) 钉死为 `1.2.0`）提供；本仓库 `lib/deliver.py` 只保留 CLI 壳与报告契约，
  不再持有判定代码或标准取值表副本。
- **安装**：`bootstrap.ps1` / `install.ps1` / `dsh-sw-cad install` 会自动把 `cad-deliver-mcp==1.2.0` 装进 `deliver` 使用的 Python
  环境（优先 `venv-solidworks`，其次 `venv-autocad`，再其次 PATH 上的 `python`）。若在没有 CAD 的机器上单独使用
  `deliver`，执行 `pip install cad-deliver-mcp==1.2.0`（会一并安装 `ezdxf` 与 `PyMuPDF`）。
- **缺包行为**：未安装 `cad-deliver-mcp` 时仍写 `delivery.json`（`verdict: "unknown"`、`counts.blocked: 1`、
  `blocked[0].id: "cad_deliver.imported"`）并以 **exit 2** 退出，绝不退化成 `pass`。
- **模式映射**：`normal` / `half` 只是上游规则档 `LEGACY_COMPAT` + `delivery_mode`（`normal` / `half`）的历史拼写。
- **对外接口**：环境变量 `DSH_SW_CAD_DWG_CONVERTER` 由上游 `cad-deliver-mcp` 直接读取，属于对外接口，**改名需上游配合同步**。

## 为什么要它

| 路线 | 收尾现在是什么 | 问题 |
|---|---|---|
| AutoCAD | `drawing_finalize`（8 步验证器，失败抛错）+ `drawing_critique` | 已经够硬，但只覆盖 AutoCAD 自己那套 |
| SolidWorks | 技能要求"导出四视图预览并目视复核" | 是**要求**，模型可以跳过，直接回一句"已完成" |

`deliver` 把判断从"模型说它看了"挪到"文件经不经得起读"：review report 的 `status` 不是 `pass`、
DXF 里没有 `DIMENSION` 实体、PDF 没有文字层、STEP 是 AP203——每一条都会让它返回非零。

## 用法

```powershell
dsh-sw-cad deliver D:\work\part-001                      # 检查目录下所有可识别文件
dsh-sw-cad deliver D:\work\part-001 --require drawing,pdf
dsh-sw-cad deliver D:\work\part-001 --out D:\work\delivery.json --json
```

`--require` 声明这次必须有的交付物类型：`drawing`、`pdf`、`step`、`model`、`report`。

## 判定规则

- **错误（exit 1）**：文件缺失、DXF 无尺寸实体、`$INSUNITS=0`、图纸空间空、PDF 非 ISO A 幅面或没有文字层、
  STEP 头部认不出、STEP 包围盒退化（所有点在同一位置）、有图纸却没写比例、review report 不是 pass、
  `--require` 的类型缺席、**目录里什么都没有**。
- **判不了（exit 2，verdict `unknown`）**：判定包或读文件能力缺失——未安装 `cad-deliver-mcp`、没装 ezdxf（DXF
  读不了）、没装 PyMuPDF（PDF 读不了）、手头没有转换器（DWG 读不了）；**目录里只有不支持的扩展名**（上游 1.0.2
  起记 `file.kind`，`severity: blocked`，`kind: "other"`）。**这种情形绝不报 pass**：即使缺
  `cad-deliver-mcp`，仍会写出 `delivery.json`（`verdict: "unknown"`、`blocked[0].id: "cad_deliver.imported"`）；
  跳过的检查不能算通过，否则调用方看到 `pass` 就真的不再看了。`delivery.json` 的 `counts.blocked` 与
  `blocked[]` 写明哪一项没跑成、为什么。
- **优先级**：`fail` 压过 `unknown`。一个既低于尺寸下限、又打不开的 PDF（如 16 字节的 `corrupt.pdf`）会因
  `file.size` 报错而 exit 1，同时把 `pdf.parsed` 记成 blocked，`counts.blocked=1`——两个信号都在报告里，
  退出码取更坏的那个。
- **告警（不影响 exit）**：AP203、原生零件只验存在性、没有标题栏线索、图纸幅面不是 ISO A、
  线宽只有一种、中文文字没有配 CJK 字体、尺寸文字互相压住、图层名被 GBK 误解码（`dxf.encoding`，上游 1.1.0 起）。
- 告警一律带原因，写进 `delivery.json`，不会静默放过。

### 图纸检查逐项

| id | 读什么 | 级别 |
|---|---|---|
| `drawing.dimensions` | modelspace 里 `DIMENSION` 实体数 > 0 | 错误 |
| `drawing.entities` | modelspace 实体数 > 0 | 错误 |
| `drawing.layers` | 至少一个图层被 modelspace 实体占用（上游 1.1.0 起；"图层表非空"已不算通过） | 错误 |
| `drawing.units` | `$INSUNITS` 是 mm/cm/m/inch；`0`（无单位）算错误 | 错误 |
| `drawing.sheets` | 至少一个图纸空间布局里**有实体**（只有 Layout1 不算，默认就有） | 错误 |
| `drawing.sheet` | 出图幅面对 ISO 216（A4–A0，±2mm） | 告警 |
| `drawing.scale` | 图纸上写明「比例 1:2」或 `SCALE 1:2`；`dimlfac` 只作为附注，不算数 | 有图纸时错误 |
| `drawing.titleblock` | 图纸空间有 INSERT 块，或含「比例/材料/图名/SCALE」的文字 | 告警 |
| `drawing.lineweights` | 图层里至少有 2 种显式线宽（粗实线/细实线） | 告警 |
| `drawing.fonts` | 出现中文时，用到的文字样式必须指向仿宋/宋体/黑体/雅黑这类字体 | 告警 |
| `drawing.dim_overlap` | 尺寸文字中点两两距离 < 2mm 的配对数为 0 | 告警 |
| `drawing.dim_values` | 被显式改写的标注文字，是否与几何实测值一致（容差 0.2%）。标 120、实际 118 会在这里被抓住 | 错误 |

`drawing.dim_values` 只看**被改写过**的文字：空字符串和 `<>` 都让程序自己打印实测值，不存在不一致。
样式带 `dimlfac≠1` 的标注会跳过比对并写进 detail——那时分不清是文字错还是因子错，`drawing.scale` 会单独报因子。

### DWG 输入

DWG 需要转换器才能读。`deliver` 按这个顺序找一个：环境变量 `DSH_SW_CAD_DWG_CONVERTER`（命令模板，用
`{in}` / `{out}` 占位）→ LibreDWG 的 `dwg2dxf` → ODA File Converter 的安装路径。找到就转成临时 DXF，**然后
按 DXF 完整检查**，并在结果里标一条 `dwg.converted` 告警说明用了哪个转换器。

一个都找不到时，`drawing.entities` 记为 `blocked`，verdict 是 `unknown`（exit 2）——**不是 pass**。

### 报告检查逐项

`*_review_report.json` 是模型自己写的，所以 `evaluation.status` 本身只是声明。这些检查要它拿出证据：

| id | 读什么 | 级别 |
|---|---|---|
| `review.status` | `evaluation.status` 是 `pass` | 错误 |
| `review.issues` | `evaluation.issues` 为空 | 错误 |
| `review.checks` | 报告里有非空的 `checks` 明细块——只有结论没有过程的报告不算 | 错误 |
| `review.previews` | `previews_created`、`previews_not_blank` 若存在，都为真 | 错误 |
| `review.outputs` | `expected_outputs_exist` 若存在，为真 | 错误 |
| `review.previews_on_disk` | 声称生成了预览图时，报告旁边必须真有图片（bmp/png/jpg） | 错误 |
| `review.manual` | `manual_review_required=true`：文件读得过，但没人验收过几何 | 告警 |
| `review.score` | `evaluation.score` 有值就记录 | 告警 |

### STEP 检查逐项

| id | 读什么 | 级别 |
|---|---|---|
| `step.schema` | `FILE_SCHEMA` 认得出 AP203/214/242（schema 名不是 AP 号：`AUTOMOTIVE_DESIGN`=AP214、`CONFIG_CONTROL_DESIGN`=AP203） | 错误 |
| `step.pmi` | AP203 丢颜色与装配结构 | 告警 |
| `step.entities` | 实体数 > 100 | 错误 |
| `step.bbox` | 用 `CARTESIAN_POINT` 原始坐标算包围盒，全零视为无几何。**近似值**，不是 B-Rep 校验 | 错误 |

## 交付模式

只有 `normal` 和 `half` 两档，**没有 `full` 档**（`half` 的对立面是 `normal`）。`normal` / `half` 只是上游
`cad-deliver-mcp`（PyPI，pin `1.2.0`）里 `LEGACY_COMPAT` 规则档与 `delivery_mode`（`normal` / `half`）的历史拼写。

一句话定义：**半交付（`half`）= 图面本身站得住，且图上标注的标准取值在标准表里有出处、可独立核对**；
它不承诺"可下厂"，也不核值选得对不对。

| 模式 | 查什么 | 什么时候用 |
|---|---|---|
| `normal`（默认） | 文件本身站不站得住：尺寸实体、单位、图幅、比例、字体、线宽、文字层、STEP schema 与包围盒 | 明确说内部打样、方案验证、内部结构稿 |
| `half`（半交付） | 上面全部，**再加**：图上标准取值必须取自上游 `cad-deliver-mcp`（PyPI，pin `1.2.0`）随包分发的标准取值表（本仓库不再持有副本） | 已给材料/公差/表面要求，或要交给别人看、要能核查取值的图 |

```powershell
# 推荐：任务级绑定，在交付目录写入 .dsh-sw-cad-mode（单行 normal 或 half），不影响其他目录
Set-Content -Path D:\work\part-001\.dsh-sw-cad-mode -Value half

dsh-sw-cad mode half        # 设置全局默认值（写入 ~/.dsh/sw-cad.json，并记录 profileSetAt）
dsh-sw-cad mode             # 显示当前生效值、来源与设置时间，例如：half (source: config, set 2026-12-26T05:30:00Z)
dsh-sw-cad mode normal      # 切回全局默认
dsh-sw-cad deliver D:\work\part-001 --profile half    # 单次覆盖，不改配置
```

优先级：命令行 `--profile` > 交付目录内 `.dsh-sw-cad-mode`（只认单行 `normal` 或 `half`，非法值直接报错不猜）> `~/.dsh/sw-cad.json` 全局默认值 > `normal`。

**为什么要有两档**：公差和材料是设计决策，不是格式。普通模式下硬卡这些会让内部打样变得很啰嗦；半交付模式下不卡，交出去的图就只是“看起来专业”。任务级 `.dsh-sw-cad-mode` 既避免批量出图逐张打断，也避免上一批的 `half` 串到下一批内部打样。

**半交付模式新增的检查（统一缺省规则：必填缺席 = 错误；可选声明缺席不罚，出现则必须在表内）**：

| id | 必填 / 可选声明 | 读什么 | 缺席时 | 级别 |
|---|---|---|---|---|
| `standards.material` | **必填** | 优先按 `材料` / `MATERIAL` 字段抽取（兼容 `45钢` → `45` 归一化与标签 ±20 字符窗口兜底），短牌号不再凭正文数字误命中（如 `比例 1:45`） | fail | 错误 |
| `standards.material_table` | — | `材料` 字段值不在标准表内时单独报错，不被正文其它数字掩盖（如 `材料：Q345` + `数量 20 件`） | — | 错误 |
| `standards.roughness` | **必填** | 至少一个 `Ra`，且每个 `Ra` 值在优先数系里（0.4/0.8/1.6/3.2/6.3/12.5/25…） | fail | 错误 |
| `standards.fit` | **可选声明** | 配合代号（`H7/g6`、`k6/H7`）与带直径符号的单公差（`φ40H7`，避免 `M10` 误报）都在表内 | ok（附 warning） | 错误（出现时） |
| `standards.heat_treatment` | **可选声明** | `热处理` / `HEAT TREATMENT` 字段值 ∈ `standards.json` 表内（如 `淬火+回火`） | ok（附 warning） | 错误（出现时） |
| `standards.surface_treatment` | **可选声明** | `表面处理` / `SURFACE TREATMENT` 字段值 ∈ `standards.json` 表内（如 `发黑`、`镀锌`） | ok（附 warning） | 错误（出现时） |
| `standards.general_tolerance` | **可选声明** | `GB/T 1804-m` 或 `未注公差：m` 等级 ∈ `{m, f, c, v}` | ok（附 warning） | 错误（出现时） |

`delivery.json` 会记录 `"profile"`、`"profile_source"`（`"flag"` / `"dir"` / `"config"` / `"default"`）和 `"not_checked"`（**两档都写**：`normal` 明确列出审签、尺寸链闭合、零件可加工性以及 `half` 模式才核对的标准取值；`half` 额外注明**配合/材料/热处理/表面处理选型是否正确不查**）。半交付的 `pass` 不是全合规，这份记录是为了让它不会被误当成全合规。

## 它不查什么

**除 `half` 模式已核的取值是否在标准表内外**，它不查：配合/材料/热处理/表面处理**选得对不对**、尺寸链是否闭合、形位公差数值是否合理、零件能不能加工。`half` 只核取值有无出处，不替人做设计决策；**这些仍然需要人看**，`delivery.json` 的 `pass` 不等于可以下厂。

STEP 的包围盒只是"零件有没有被缩放/旋转、导出里有没有几何"的粗筛。真正的几何校验要把 STEP 解析成
B-Rep 再和原生模型比对体积、面数、拓扑，那需要 OCCT（约 200 MB），本仓库没有为此引入依赖。

对原生 `.sldprt` / `.sldasm` 文件，离线 `deliver` 只核存在性、大小和文件签名（`model.header`），
不解析几何，并固定给出 `model.unchecked` 告警（warning，不是已验证的 pass）。由大国工匠、
SolidWorks Toolbox 等外部插件或标准件库生成的标准件同样适用——**`pass` 不代表标准件是标准件，
也不代表其几何或国标规格已通过核验**。

## 产物

`delivery.json`：

```json
{
  "verdict": "pass",
  "required": ["drawing", "pdf"],
  "missing": [],
  "counts": { "files": 2, "checked": 2, "failures": 0, "warnings": 0 },
  "files": [
    { "path": "...", "kind": "drawing", "bytes": 74385, "sha256": "…",
      "checks": [{ "id": "drawing.dimensions", "ok": true, "detail": "3 DIMENSION entities in modelspace" }] }
  ]
}
```

每个文件带 SHA-256，是为了让"交付的是这一版"可核对，而不是靠文件名和日期猜。

## 接进流程

- AutoCAD 路线：技能已内置交付模式触发规则与第 6 步门禁命令（`skills/autocad-mcp-pro/SKILL.md`）。
- SolidWorks 路线：本仓库包装的入口技能（`skills/solidworks-automation/SKILL.md`）已同步同一套交付模式触发规则与 `.dsh-sw-cad-mode` 约定；上游技能文本本身不改。要让自动化脚本也走门禁，在任务指令里加一句
  "结束前跑 `dsh-sw-cad deliver <输出目录>`，verdict 不是 pass 就返工"，或者放进脚本最后一步。

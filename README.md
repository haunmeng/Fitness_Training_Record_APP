# Fitness Training Record APP

<p align="center">
  <img src="./docs/images/hero-banner.jpg" alt="Fitness Training Record APP Hero Banner" width="100%" />
</p>

<p align="center">
  <strong>Android 手机 + vivo WATCH（BlueOS）双端本地健身训练记录与无线协同同步应用</strong>
</p>

<p align="center">
  离线可用 · 本地优先 · 多维度动作追踪 · 训练模板 · 日历热力统计 · BlueXlink 手机手表双端协同
</p>

---

## 核心特性

### 手机端（Android / Web）
- **多维度训练项目库**：支持 `weight_reps`（负重 × 次数，区分常规负重与辅助配重）、`reps_only`（纯次数）、`duration`（计时秒数）、`cardio`（有氧时长 + 距离），支持内置/自定义标签筛选与批量管理。
- **高效训练记录**：支持热身组 / 正式组 / 力竭组标记（热身组不计入 PR 刷新）、组间休息倒计时提醒（含后台定时通知）与动作趋势图表。
- **训练模板与复盘日历**：支持将常用组合保存为训练模板一键开练；首页月度打卡日历实时统计本周出勤、当月训练次数与总容量（kg），并附带体重/体脂等身体指标记录。
- **数据自主与主题定制**：基于 Dexie / IndexedDB 本地持久化，支持 JSON 文件备份/文本导入导出，提供多套主题与自定义主题色切换。

### 手表端（BlueOS 圆屏独立应用）
- **大字号圆屏交互**：专为 `466×466` 圆形表盘定制高对比暗色界面，支持上下顺滑滚动浏览、训练全程屏幕常亮与完成组短震反馈。
- **顺手记组体验**：支持切换 `±1kg / ±2.5kg / ±5kg` 步进档位，自动记忆本场及历史最近一次正式组重量与次数；支持训练中查看每组明细、撤回误触组与空训练防误存保护。
- **脱手机独立训练 & 一键同步**：可在腕上单独完成训练并查看当日多次训练汇总与删除管理；连接手机后通过 vivo BlueXlink 进行分片可靠传输。

---

## 界面展示

### 手机端实际运行界面

<table>
  <tr>
    <td align="center" width="33%">
      <img src="./docs/images/phone-home.png" alt="手机端首页与训练打卡日历" width="240" />
      <br />
      <strong>首页仪表盘与月度打卡日历</strong>
      <br />
      <sub>今日训练进度、体重入口与月度容量统计</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/images/phone-exercises.png" alt="训练项目库与多维度动作管理" width="240" />
      <br />
      <strong>训练项目库与多维分类</strong>
      <br />
      <sub>支持负重/纯次数/计时/有氧维度与标签筛选</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/images/phone-workout.png" alt="训练中组数记录与休息计时" width="240" />
      <br />
      <strong>组数记录与休息倒计时</strong>
      <br />
      <sub>上次成绩快填、正式/热身/力竭组标记与 PR 提示</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="./docs/images/phone-history.png" alt="训练历史明细与组合复练" width="240" />
      <br />
      <strong>训练历史与一键复练</strong>
      <br />
      <sub>展开每组负荷明细，支持按动作组合再练一次</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/images/phone-stats.png" alt="动作进步曲线、部位均衡与体重记录" width="240" />
      <br />
      <strong>动作进步趋势与身体记录</strong>
      <br />
      <sub>最大重量 / 估算 1RM / 单次容量趋势与部位均衡</sub>
    </td>
    <td align="center" width="33%">
      <img src="./docs/images/phone-sync.png" alt="个性化配色、JSON备份与手表同步" width="240" />
      <br />
      <strong>主题配色、备份与手表同步</strong>
      <br />
      <sub>多套配色/自定义主题、JSON 导入导出与 BlueXlink 同步</sub>
    </td>
  </tr>
</table>

### 手表端（BlueOS `466px` 圆屏布局预览）

<p align="center">
  <img src="./docs/images/watch-ui-showcase.svg" alt="手表端三屏 UI 预览" width="100%" />
</p>

---

## 双端同步设计

手机端作为**训练项目库、自定义标签与模板的唯一权威主库**，避免手表端旧数据或测试项目反向污染手机；**训练会话（Sessions）与组记录（Sets）**则在双端自动按规范化名称与时间窗口进行双向增量合并与 PR 刷新：

```mermaid
flowchart LR
  Phone["Android 手机端（Dexie 本地库）"]
  Watch["BlueOS 手表端（local files + storage）"]

  Phone -- "镜像下发：训练项目 / 标签 / 模板 + 训练记录" --> Watch
  Watch -- "增量回传：有效项目的训练会话 / 组数 / 新 PR" --> Phone
```

---

## 目录结构

```text
Fitness_Training_Record_APP/
├── src/                        # 手机端 React + TypeScript 源码
│   ├── components/             # 日历打卡、趋势图表、身体指标、组数记录等组件
│   ├── contexts/               # 训练态与主题上下文
│   ├── db/                     # Dexie / IndexedDB 数据定义
│   ├── hooks/                  # 训练、历史、模板、数据导入导出与手表同步 Hook
│   ├── pages/                  # 首页、项目、训练、历史、设置五大页面
│   └── services/               # BlueXlink 协议封包/分片、原生桥接与返回键控制
├── android/                    # Capacitor Android 工程
│   └── app/src/
│       ├── vivoSdk/            # 接入 vivo device-rpc.aar 时的真机手表通信实现
│       └── noVivoSdk/          # 未接入 SDK 时的纯手机版兼容空实现
├── watch/                      # BlueOS 智能手表端独立工程（.ux 页面）
│   └── src/
│       ├── helper/             # 手表本地双写缓存、格式化与 BlueXlink 分片传输
│       └── pages/              # WorkoutHome / WorkoutSession / WorkoutSummary / Exercises
└── docs/images/                # README 展示配图
```

---

## 技术栈

| 模块 | 技术选型 |
| --- | --- |
| 手机端前端 | React 19、TypeScript、Vite 8、Tailwind CSS v4、Lucide Icons |
| 手机端数据与容器 | Dexie（IndexedDB）、Capacitor 8 Android（Filesystem / Share） |
| 手表端应用 | vivo BlueOS（`.ux` 页面组件、`@blueos.storage.*`、`@blueos.bluexlink.connectionManager`） |
| 双端通信 | vivo BlueXlink（支持大载荷分片重组与请求探测） |

---

## 快速开始与构建

### 1. 手机端 Web 开发与预览

```bash
npm install
npm run dev
```

生产构建与代码检查：

```bash
npm run lint
npm run build
```

### 2. 构建 Android APK

前置条件：Node.js、Java 17、Android SDK。

```bash
npm install
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```

构建完成后调试包位于 `android/app/build/outputs/apk/debug/app-debug.apk`。

> **关于 vivo BlueXlink 手表通信 SDK**：
> [android/app/build.gradle](./android/app/build.gradle) 会自动检测 `android/app/libs/device-rpc.aar` 是否存在——放入该 `.aar` 时自动启用 `vivoSdk` 源码集与手表蓝牙通信；未放入时自动使用 `noVivoSdk` 源码集，仍可独立编译和使用全部手机端训练功能。

### 3. 手表端开发与检查（`watch/`）

手表端需使用 **vivo BlueOS Studio** 打开 [watch/](./watch) 目录进行模拟器预览与 `.rpk` 签名打包，CLI 侧可运行静态检查：

```bash
cd watch
pnpm install
pnpm lint
cd ..
npx tsc -p watch/tsconfig.json --noEmit
```

---

## 数据与隐私

所有训练记录、模板与身体指标均默认保存在用户手机及手表本地存储中，不依赖云端服务器。使用 JSON 导出备份时，请妥善保管本地文件。

## License

本项目采用 MIT License，详见 [LICENSE](./LICENSE)。

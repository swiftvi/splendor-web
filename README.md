# 璀璨宝石 - Splendor 3D (Web)

基于 **React 19 + TypeScript + Three.js (React Three Fiber) + Tailwind CSS + Zustand + WebSocket** 构建的文艺复兴 3D 桌面版《璀璨宝石》（Splendor）。

## 核心特性

- **完整官方规则引擎 (`src/game-core/`)**：
  - 90 张完整官方发展卡（三级分布与宝石成本严格对齐 Space Cowboys 官方规则）+ 10 张贵族板块。
  - 支持拿取 3 枚异色 / 2 枚同色（牌库余量 >= 4）、预留卡牌与万能黄金、牌面盲抽预留私密性（明牌预留公开、牌堆顶盲预留仅本人可见）、永久宝石红利自动减免、10 筹码上限弃置、多贵族拜访择一、自定义目标胜利分数（10 / 15 / 20 / 25 分）、终局补齐同轮、少卡胜出平局判定及全场僵局终结。
  - 采用硬件 CSPRNG 128-bit 种子驱动的 `xoshiro128**` 与无偏 Fisher-Yates 洗牌算法。
- **多种对局模式与实时联机 (`server/` & `src/transport/`)**：
  - 支持 **2-4 人本地人机对弈**、**2-4 人同机多人轮换**（自定义昵称与一键随机昵称），以及 **在线房间联机**（WebSocket 权威状态同步、自定义目标分、玩家实时 RTT 延迟显示）。
  - 内置轻量化 **服务器中转 WebSocket 联机语音**（全员直连 `/ws` 二进制 IMA-ADPCM 转发，无 P2P NAT 穿透失败；支持独立静音与调节每位玩家音量、硬件回声消除与防啸叫保护）。
- **文艺复兴 3D 桌面与高频性能优化 (`src/scene/`)**：
  - 按需渲染调度（静置 GPU 渲染 0 次/秒）、实例化筹码、AVIF 高压缩卡面与古董胡桃木 PBR 贴图、真实折射刻面宝石高光与自定义阴影贴图。
  - 自托管本地 `Cinzel` 可变字体 + 跨平台中文字体栈（无外部字体阻塞）、真实录音陶瓷筹码与金属硬币音效（空闲懒加载）。
- **独立生产服务 (`server/index.ts`)**：
  - 单进程同时提供静态资源托管与 `/ws` 联机信令服务，内置 Brotli / Gzip 内存预压缩缓存、`ETag / 304` 协商缓存与 `206 Range` 音频流支持。

## 快速开始

### 1. 安装依赖

```bash
pnpm install
```

### 2. 开发模式运行

```bash
pnpm dev
```

默认监听 `http://localhost:5173`（已自动挂载 `/ws` 联机 WebSocket 服务）。

### 3. 生产构建与独立部署

```bash
pnpm build
pnpm start:server
```

支持通过环境变量配置监听端口与地址：`PORT=5173 HOST=0.0.0.0 pnpm start:server`。

### 4. 运行单元测试

```bash
pnpm test
```
